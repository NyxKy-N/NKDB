"""Reproduce the existing optics lifetime test and retain only safe heap counts."""
import argparse
from collections import defaultdict
import json
from pathlib import Path

from playwright.sync_api import sync_playwright
from route_c_optics_lifetime import run, SELECTORS


# Never persist JS string values, function names, URLs, object IDs, or edge names.
CLASSES = frozenset("""
Array ArrayBuffer Object Set Map WeakMap WeakSet Promise Date RegExp
EventTarget MessagePort Worker MessageChannel AbortSignal AbortController
Window Document HTMLDocument HTMLBodyElement HTMLCanvasElement
OffscreenCanvas SVGElement SVGFilterElement ImageBitmap
ImageBitmapRenderingContext CSSAnimation CSSTransition Animation
KeyframeEffect AnimationTimeline DocumentTimeline ResizeObserver
IntersectionObserver MutationObserver HTMLDivElement HTMLElement
CanvasRenderingContext2D CSSStyleDeclaration Event PointerEvent MouseEvent
Uint8Array Uint8ClampedArray Float32Array Float64Array Int32Array
NodeList IDBDatabase IDBTransaction WeakRef FinalizationRegistry
PerformanceObserver PerformanceResourceTiming PerformanceNavigationTiming
""".split())
INTERNAL = frozenset((
    'system / Context', 'system / NativeContext', 'system / Map',
    'system / ScopeInfo', 'system / FeedbackVector', 'system / BytecodeArray',
    'system / SharedFunctionInfo', '(object properties)', '(object elements)',
    '(Global handles)', '(Strong roots)', '(Stack roots)', '(Handle scope)',
))


def census(session):
    chunks = []
    def consume(row):
        chunks.append(row['chunk'])
    session.on('HeapProfiler.addHeapSnapshotChunk', consume)
    try:
        session.send('HeapProfiler.takeHeapSnapshot', dict(reportProgress=False))
        snapshot = json.loads(''.join(chunks))
    finally:
        session.remove_listener('HeapProfiler.addHeapSnapshotChunk', consume)
        chunks.clear()
    meta = snapshot['snapshot']['meta']
    keys, nodes = meta['node_fields'], snapshot['nodes']
    types = meta['node_types'][keys.index('type')]
    totals = defaultdict(lambda: [0, 0])
    groups = defaultdict(lambda: [0, 0])
    root_edges = {}
    type_at, name_at, size_at, edges_at = map(keys.index, ('type', 'name', 'self_size', 'edge_count'))
    for i in range(0, len(nodes), len(keys)):
        category = types[nodes[i+type_at]]
        size = nodes[i+size_at]
        totals[category][0] += 1
        totals[category][1] += size
        if category not in ('object', 'native', 'code', 'hidden', 'array', 'synthetic'):
            continue
        name = snapshot['strings'][nodes[i+name_at]]
        if category == 'synthetic' and name in INTERNAL:
            root_edges[name] = nodes[i+edges_at]
        if name in CLASSES or name in INTERNAL:
            group = groups[category + '/' + name]
            group[0] += 1
            group[1] += size
    return dict(byType=totals, known=groups, rootEdges=root_edges)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('out', type=Path)
    parser.add_argument('--port', type=int, default=4518)
    parser.add_argument('--route', choices=SELECTORS, default='er')
    options = parser.parse_args()
    options.out.parent.mkdir(parents=True, exist_ok=True)
    with options.out.open('x', encoding='utf8') as stream:
        def emit(row):
            print(json.dumps(row), file=stream, flush=True)
        try:
            with sync_playwright() as pw, pw.chromium.launch(channel='chrome') as browser:
                emit(dict(browser=browser.version, route=options.route, rounds=[5,20,20,20]))
                def log(row):
                    if row.get('stage') != 'idle':
                        return
                    context = browser.contexts[0]
                    session = context.new_cdp_session(context.pages[0])
                    try:
                        emit(dict(group=row['group'], original=row['sample'],
                                  counts=census(session),
                                  afterSnapshot=session.send('Runtime.getHeapUsage')))
                    finally:
                        session.detach()
                run(browser, options, log)
                emit(dict(completed=True))
        except Exception as exc:
            emit(dict(failure=type(exc).__name__))
            raise SystemExit(1) from None


if __name__ == '__main__':
    main()
