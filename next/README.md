# NKDB 4.0 preview

Run npm ci in next, then npm run dev for the standard preview or npm run dev:exam for Exam. Development servers serve snapshots. Rebuild after source edits. Use npm run tauri -- dev for the native shell. Use npm run tauri -- dev --config src-tauri/tauri.exam.conf.json for the isolated Exam shell.

## Architecture

stage.mjs copies the existing shell, applies the shared Exam transformation when requested, and loads one Vue runtime on editor and workspace routes. The home route remains unchanged. projects.ts renders cards and tabs. panels.ts owns outlines, checks, validation output and collaborative navigation. Existing editor actions, project formats, history and sync protocols remain in the compatibility layer. Rebuild tools/collab with npm run build in that directory after editing session.js or snapshot.ts.

For diagrams with at least 400 attribute stems, edges.ts draws the visible stem segments with OffscreenCanvas in a dedicated Worker. The SVG stays available for export, unsupported browsers, and frames awaiting a new bitmap. The other shapes remain interactive SVG and HTML.

## Desktop backups

After an IndexedDB checkpoint succeeds the Tauri preview writes a separate UTF-8 deepDB/2 snapshot to projects-v4 under the app local data directory. Standard and Exam use different app identifiers. Each project has one latest backup, replaced via a temporary file. The file is unencrypted and independent of browser storage and trash. It includes the current database but excludes version history. Use Local backups on Projects to open a separate copy. An existing Electron or browser profile is not automatically migrated. Import an export of the old project to test it.

## Checks

From the repository root set TEST_URL to the served preview with a trailing slash. Run python next/test_large.py for raster output, zoom, resize, Vue and SVG fallback. Run python next/bench_large.py for synchronous insertion timing. The benchmark excludes asynchronous raster work. Run python next/test_bridge.py for a simulated native bridge and cargo test --lib in next/src-tauri for filesystem checks. Run tools/studio and tools/collab integration suites against the corresponding builds with local test services.
