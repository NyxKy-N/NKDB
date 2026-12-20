/* NKDB · Alt Shift-style homepage (home-alt.js)
   Static markup + scroll/pointer driven interactions. Mounted by app.js on #/ . */
(function () {
  'use strict';

  var TOOLS = [
    {
      key: 'er', route: '#/tools/er', name: 'designER',
      tag: 'RELATIONAL MODEL', year: 'FULL',
      meta: 'ENTITIES · ATTRIBUTES · GENERALISATION',
      desc: 'Draw the concept, then let the checks refactor it into a logical schema.',
      badge: 'ER'
    },
    {
      key: 'tr', route: '#/tools/translater', name: 'translatER',
      tag: 'SCHEMA TRANSLATION', year: 'ONE-CLICK',
      meta: 'ER → TABLES · PK / FK · VALIDATION',
      desc: 'Type the translation by hand or convert the whole ER model in one click.',
      badge: 'TR'
    },
    {
      key: 'noer', route: '#/tools/noer', name: 'noER',
      tag: 'DOCUMENT MODEL', year: 'SCHEMA',
      meta: 'COLLECTIONS · NESTING · REFERENCES',
      desc: 'Describe a document database with collections, fields and references.',
      badge: 'NO'
    },
    {
      key: 'ra', route: '#/tools/ra', name: 'designQT',
      tag: 'RELATIONAL ALGEBRA', year: 'BASIC',
      meta: 'σ π ρ ⋈ × ∪ ∩ − γ ÷',
      desc: 'Build an expression tree, infer output fields and export the expression.',
      badge: 'RA'
    }
  ];

  var CAPS = [
    ['ER MODELING', 'CANVAS', 'Entities, attributes, relationships and generalisations on an infinite canvas.'],
    ['AUTO CHECKS', 'VALIDATION', 'Every problem explains why it matters and jumps to the element.'],
    ['LOGICAL SCHEMA', 'REFACTOR', 'Weak entities, ISA and multi-valued attributes become clean tables.'],
    ['DOCUMENT MODELS', 'NOER', 'Collections, nested objects, arrays and references with JSON export.'],
    ['RELATIONAL ALGEBRA', 'DESIGNQT', 'σ π ρ ⋈ × ∪ ∩ − γ ÷ in a visual expression tree.'],
    ['ONE-CLICK TRANSLATION', 'TRANSLATER', 'Turn the finished ER model into relational schema text and SQL DDL.'],
    ['THREE LANGUAGES', 'I18N', 'Chinese, English and Italiano — switch without losing the model.'],
    ['ONE-PAGE TOOLS', 'OFFLINE', 'Four tools in one static page — no build step, no upload.']
  ];

  var TECHS = ['SQL DDL', 'MODEL JSON', 'NOER JSON', 'RA JSON', 'PLAIN TEXT'];

  var SHOTS = {
    er: 'assets/img/shots/designer.png',
    tr: 'assets/img/shots/translater.png',
    noer: 'assets/img/shots/noer.png',
    ra: 'assets/img/shots/designqt.png'
  };

  var REEL = [
    { k: 'er', label: 'ENTITY', html: '<div class="ah-mini er"><span class="ahm-tag">ENTITY</span><b>Student( sid, sname, dept )</b><span class="ahm-row"><i class="ahm-pk">PK</i> sid</span><span class="ahm-row"><i class="ahm-b">U</i> sname</span></div>' },
    { k: 'tr', label: 'SCHEMA', html: '<div class="ah-mini tr"><span class="ahm-tag">RELATIONAL SCHEMA</span><b>STUDENT (sid(PK), sname, dept)</b><b>COURSE (cid(PK), title)</b><b>ENROLLS (sid(PK), cid(PK), grade)</b></div>' },
    { k: 'noer', label: 'COLLECTION', html: '<div class="ah-mini no"><span class="ahm-tag">COLLECTION · users</span><span class="ahm-row">id · objectId</span><span class="ahm-row">email · string</span><span class="ahm-row">profile · object</span></div>' },
    { k: 'ra', label: 'ALGEBRA', html: '<div class="ah-mini ra"><span class="ahm-tag">RELATIONAL ALGEBRA</span><b>π sname, dept (σ score &gt; 90 (Student ⋈ Enrolls))</b><span class="ahm-row">output: sname, dept</span></div>' }
  ];

  var LANG_CHIPS =
    '<div class="dd-lang" role="group" aria-label="Language · 语言 · Lingua">' +
      '<button type="button" data-set-lang="en">EN</button>' +
      '<button type="button" data-set-lang="zh">中</button>' +
      '<button type="button" data-set-lang="it">IT</button>' +
    '</div>';

  var mq = function (items, cls) {
    var line = items.map(function (t, i) {
      return '<span>' + t + '</span><i class="ah-star" aria-hidden="true">✳</i>';
    }).join('');
    return '<div class="ah-mq ' + cls + '"><div class="ah-mq-in">' + line + line + '</div></div>';
  };

  function html() {
    var slides = TOOLS.map(function (t, i) {
      return '' +
        '<a class="ah-slide" href="' + t.route + '" data-tool="' + t.key + '" data-idx="' + i + '">' +
          '<div class="ah-slide-copy">' +
            '<span class="ah-slide-idx">0' + (i + 1) + '</span>' +
            '<h3 class="ah-slide-name" data-i18n-skip>' + t.name + '</h3>' +
            '<div class="ah-slide-meta"><span>' + t.tag + '</span><span>' + t.year + '</span></div>' +
            '<p class="ah-slide-desc">' + t.desc + '</p>' +
            '<span class="ah-slide-open">OPEN <i>↗</i></span>' +
          '</div>' +
          '<div class="ah-slide-visual"><div class="ah-slide-window">' +
            '<div class="ah-winbar"><i></i><i></i><i></i><span>' + t.name + ' · preview</span></div>' +
            '<div class="ah-winbody"><img class="ah-shot" src="' + SHOTS[t.key] + '" alt="" loading="lazy" width="1200" height="760"></div>' +
          '</div></div>' +
        '</a>';
    }).join('');

    var caps = CAPS.map(function (r, i) {
      var mark = String.fromCharCode(97 + i) + '.';
      return '<div class="ah-cap ah-reveal">' +
        '<span class="ah-cap-a">' + r[0] + '</span>' +
        '<span class="ah-cap-b">' + r[1] + '</span>' +
        '<span class="ah-cap-c">(' + mark + ')</span>' +
        '<span class="ah-cap-d">' + r[2] + '</span>' +
      '</div>';
    }).join('');

    var tech = TECHS.map(function (t) { return '<span>' + t + '</span><i>✳</i>'; }).join('');

    var words = [
      ['ER', 'DRAW IT', '#/tools/er'],
      ['SCHEMAS', 'REFACTOR IT', '#/tools/er'],
      ['DOCUMENTS', 'MODEL IT', '#/tools/noer'],
      ['ALGEBRA', 'QUERY IT', '#/tools/ra']
    ].map(function (w) {
      return '<a class="ah-service" href="' + w[2] + '"><span class="ah-service-word">' + w[0] + '</span><span class="ah-service-sub">' + w[1] + '</span></a>';
    }).join('');

    var keys = ['N', 'K', 'D', 'B'].map(function (c, i) {
      return '<span class="ah-key" data-k="' + i + '"><span>' + c + '</span></span>';
    }).join('');

    return '' +
    '<div class="althome" id="althome">' +
      '<nav class="ah-nav">' +
        '<div class="ah-nav-left">' +
          '<a class="ah-pill" href="#/tools/er"><span>Open designER</span><i class="ah-arrow">↗</i></a>' +
        '</div>' +
        '<a class="ah-mark" href="#/" aria-label="NKDB home"><span>DB</span></a>' +
        '<div class="ah-nav-right">' +
          '<div class="ah-menu-wrap">' +
            '<a class="ah-menu-link" href="#/about"><span>About</span><i>↗</i></a>' +
            LANG_CHIPS +
            '<button type="button" class="ah-pill ah-menu" data-ahmenu-toggle aria-expanded="false" aria-haspopup="true"><span>Menu</span><i class="ah-dots"><b></b><b></b></i></button>' +
          '</div>' +
        '</div>' +
      '</nav>' +

      '<section class="ah-hero" data-sec="hero">' +
        '<div class="ah-hero-sticky">' +
          '<div class="ah-hero-bg"></div><div class="ah-grain" aria-hidden="true"></div>' +
          '<div class="ah-hero-orbit" aria-hidden="true"><i></i><i></i><i></i></div>' +
          '<h1 class="ah-word" data-i18n-skip>NK<span class="ah-word-dot">.</span><span class="ah-word-db">DB</span></h1>' +
          '<div class="ah-hero-meta">' +
            '<span class="ah-tiny">RELATIONAL · DOCUMENT · ALGEBRA</span>' +
            '<span class="ah-tiny">EST. 2026 — IN THE BROWSER</span>' +
          '</div>' +
          '<div class="ah-reel" aria-hidden="true">' +
            REEL.map(function (r, i) {
              return '<figure class="ah-frame' + (i === 0 ? ' on' : '') + '" data-frame="' + i + '">' + r.html + '</figure>';
            }).join('') +
            '<div class="ah-reel-label"><span id="ahReelLabel">' + REEL[0].label + '</span><i>0</i></div>' +
          '</div>' +
          '<a class="ah-prod" href="#/tools/er" aria-label="designER live canvas">' +
            '<figure class="ah-prod-frame">' +
              '<img class="ah-prod-shot" src="assets/img/shots/designer.png" alt="" width="1200" height="760">' +
              '<figcaption class="ah-prod-cap"><span>LIVE CANVAS</span><span>CHECK · INSPECT · EXPORT</span></figcaption>' +
            '</figure>' +
            '<span class="ah-prod-note"><b>WHY IT MATTERS</b>A failed check explains the rule and jumps to the element.</span>' +
          '</a>' +
          '<div class="ah-tagline">' +
            '<strong>Design the database before the code.</strong>' +
            '<em>Four tools, made for students.</em>' +
            '<span class="ah-proof">FREE · NO ACCOUNT · OFFLINE</span>' +
          '</div>' +
          '<div class="ah-dock" role="list" aria-label="Tools">' +
            TOOLS.map(function (t, i) {
              return '<a class="ah-dock-link" role="listitem" href="' + t.route + '"><i>0' + (i + 1) + '</i><b>' + t.name + '</b><span>↗</span></a>';
            }).join('') +
          '</div>' +
          '<div class="ah-scroll"><span>SCROLL</span><i></i></div>' +
        '</div>' +
      '</section>' +

      '<section class="ah-marquee" data-sec="marquee">' +
        '<div class="ah-info">' +
          '<span>IN THE BROWSER</span>' +
          '<span class="ah-clock" id="ahClock">00:00:00</span>' +
          '<span>NO INSTALL — NO UPLOAD</span>' +
        '</div>' +
        mq(['SKETCH IT.', 'CHECK IT.', 'SHIP IT.'], 'ah-mq-1') +
        mq(['ER.', 'SCHEMAS.', 'DOCUMENTS.', 'ALGEBRA.'], 'ah-mq-2') +
        '<span class="ah-sec-label">( THE WORKFLOW )</span>' +
      '</section>' +

      '<section class="ah-works" id="works" data-sec="works">' +
        '<div class="ah-works-sticky">' +
          '<div class="ah-slides">' + slides + '</div>' +
          '<div class="ah-work-foot"><span id="ahWorkIdx">01</span><i>/</i><span>04</span><b class="ah-work-bar"><i id="ahWorkBar"></i>' +
            TOOLS.map(function (tool,i) {
              return '<button type="button" data-jump="' + i + '" aria-label="' + tool.name + '" title="' + tool.name + '"></button>';
            }).join('') + '</b></div>' +
        '</div>' +
      '</section>' +

      '<section class="ah-statement" data-sec="statement">' +
        '<div class="ah-statement-sticky">' +
          '<div class="ah-halftone" aria-hidden="true">' +
            '<span data-line="0"><i class="ah-hw">MODELS</i> <i class="ah-hw">DRIFT.</i></span>' +
            '<span data-line="1"><i class="ah-hw">SCHEMAS</i> <i class="ah-hw">ALIGN.</i></span>' +
            '<span data-line="2"><i class="ah-hw">NKDB</i> <i class="ah-hw">MAKES</i></span>' +
            '<span data-line="3"><i class="ah-hw">THEM</i> <i class="ah-hw">TALK.</i></span>' +
          '</div>' +
          '<div class="ah-objs" aria-hidden="true">' +
            '<div class="ah-obj ah-obj-1"><span>ENTITY</span><b>Student( sid, sname, dept )</b><i>PK · sid</i></div>' +
            '<div class="ah-obj ah-obj-2"><span>SCHEMA</span><b>STUDENT (sid(PK), sname, dept)</b><i>5 tables · 3 FKs</i></div>' +
            '<div class="ah-obj ah-obj-3"><span>ALGEBRA</span><b>π sname (σ dept = CS (Student))</b><i>output: sname</i></div>' +
          '</div>' +
        '</div>' +
      '</section>' +

      '<section class="ah-capssec">' +
        '<div class="ah-caps">' +
          '<span class="ah-sec-label">( CAPABILITIES )</span>' +
          caps +
        '</div>' +
      '</section>' +

      '<section class="ah-clients" data-sec="clients">' +
        '<span class="ah-sec-label">( EXPORTS TO )</span>' +
        '<div class="ah-tech"><div class="ah-tech-in">' + tech + tech + '</div></div>' +
      '</section>' +

      '<section class="ah-services" data-sec="services">' +
        '<div class="ah-services-sticky">' +
          '<span class="ah-sec-label">( TOOLS )</span>' +
          '<div class="ah-service-words">' + words + '</div>' +
        '</div>' +
      '</section>' +

      '<footer class="ah-footer" data-sec="footer">' +
        '<div class="ah-cross" aria-hidden="true"></div>' +
        '<div class="ah-coords">X : <span id="ahX">000</span> Y : <span id="ahY">000</span></div>' +
        '<div class="ah-hello">' +
          '<a class="ah-hello-mail" data-i18n-skip href="https://github.com/NyxKy-N/deepDB/issues" target="_blank" rel="noopener">HELLO@<br>GITHUB</a>' +
          '<em class="ah-hello-sub">Report a bug or ask on <a href="https://github.com/NyxKy-N/deepDB/issues" target="_blank" rel="noopener" data-i18n-skip>GitHub Issues ↗</a></em>' +
        '</div>' +
        '<div class="ah-keys" aria-hidden="true">' + keys + '</div>' +
        '<div class="ah-fcols">' +
          '<div><h4>OUR LINKS</h4><a href="#/">HOME</a><a href="#/tools/er">DESIGNER</a><a href="#/tools/translater">TRANSLATER</a><a href="#/tools/noer">NOER</a><a href="#/tools/ra">DESIGNQT</a></div>' +
          '<div><h4>MORE</h4><a href="#/about">ABOUT</a><a href="https://github.com/NyxKy-N/deepDB" target="_blank" rel="noopener">GITHUB</a><a href="README.md" target="_blank" rel="noopener">README</a></div>' +
          '<div><h4>CONTACT</h4><a href="https://github.com/NyxKy-N/deepDB" target="_blank" rel="noopener">GITHUB / NYXKY-N</a><a href="#/" data-alt-settings>SETTINGS</a><a href="https://www.deepseek.com" target="_blank" rel="noopener">HELPER · DEEPSEEK</a></div>' +
        '</div>' +
        '<div class="ah-copy"><span>© 2026 NKDB®</span><span class="ah-copy-r">MODELS DESIGNED DIFFERENTLY</span></div>' +
      '</footer>' +
    '</div>';
  }

  var STOPS = [
    [248,248,253], [224,218,249], [211,209,250], [201,188,243], [186,168,237]
  ];
  function mix(a, b, t) {
    return 'rgb(' + Math.round(a[0] + (b[0] - a[0]) * t) + ',' + Math.round(a[1] + (b[1] - a[1]) * t) + ',' + Math.round(a[2] + (b[2] - a[2]) * t) + ')';
  }
  function grad(stops, p) {
    var n = stops.length - 1;
    var x = Math.max(0, Math.min(n - 0.0001, p * n));
    var i = Math.floor(x);
    var t = x - i;
    var c1 = mix(stops[i], stops[i + 1], t);
    var j = Math.min(n, i + 1);
    var k = Math.min(n, j + 1);
    var c2 = mix(stops[j], stops[k], t);
    return 'linear-gradient(178deg,' + c1 + ' 0%,' + c2 + ' 100%)';
  }

  var introduced=false;
  function mount(root) {

    var motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    var disableTravel = false;
    try {
      var pref = JSON.parse(localStorage.getItem('nkdb.motion.v1') || '{}');
      disableTravel = ['off','reduced'].includes(pref.mode) || (pref.disabled || []).includes('parallax') ||
        ['saving','compatibility'].includes(localStorage.getItem('nkdb.performance.v1'));
    } catch (e) {}
    function still() { return disableTravel || motion.matches || document.documentElement.dataset.motion === 'off'; }
    var compact = window.matchMedia('(max-width: 860px), (pointer: coarse)');
    var narrow=window.matchMedia('(max-width:860px)');
    var lastHeight = 0, lastCompact;
    var lastService = -1, pointerFrame = 0, lastProgress = -1;
    var lastFrame = -1, lastSlide = -1, lastHero, lastStatement;
    var product = root.querySelector('.ah-prod');
    var raf = 0;
    var clockTimer = 0;
    var io = null;


    var hero = root.querySelector('.ah-hero');
    var heroBg = root.querySelector('.ah-hero-bg');
    var lastBand=-1;
    var wash=document.createElement('div');
    wash.className='ah-wash';
    heroBg.append(wash);
    var word = root.querySelector('.ah-word');
    // Keep the original text shaping after the staggered entrance.
    var wordMarkup = word.innerHTML;
    var introTimer;
    function finishIntro(){
      clearTimeout(introTimer);
      if(word.querySelector('.ah-glyph'))word.innerHTML=wordMarkup;
    }
    var firstVisit=!introduced;
    introduced=true;
    if(firstVisit && !still() && window.scrollY<2) {
      word.innerHTML='<span class="ah-glyph">N</span><span class="ah-glyph">K</span><span class="ah-glyph ah-word-dot">.</span><span class="ah-word-db"><span class="ah-glyph">D</span><span class="ah-glyph">B</span></span>';
      introTimer=setTimeout(finishIntro,860);
    }
    var frames = Array.prototype.slice.call(root.querySelectorAll('.ah-frame'));
    var reelLabel = root.querySelector('#ahReelLabel');
    var works = root.querySelector('.ah-works');
    var slides = Array.prototype.slice.call(root.querySelectorAll('.ah-slide'));
    var workIdxEl = root.querySelector('#ahWorkIdx');
    var workBar = root.querySelector('#ahWorkBar');
    var statement = root.querySelector('.ah-statement');
    var lines = Array.prototype.slice.call(root.querySelectorAll('.ah-halftone span'));
    var hwords = Array.prototype.slice.call(root.querySelectorAll('.ah-hw'));
    var objs = Array.prototype.slice.call(root.querySelectorAll('.ah-obj'));
    var services = root.querySelector('.ah-services');
    var serviceEls = Array.prototype.slice.call(root.querySelectorAll('.ah-service'));
    var footer = root.querySelector('.ah-footer');
    var xEl = root.querySelector('#ahX');
    var yEl = root.querySelector('#ahY');
    var clockEl = root.querySelector('#ahClock');
    var keys = Array.prototype.slice.call(root.querySelectorAll('.ah-key'));
    var reel = root.querySelector('.ah-reel');
    var copyEl = root.querySelector('.ah-copy');
    var mark = root.querySelector('.ah-mark');
    var navLeft = root.querySelector('.ah-nav-left');
    var navRight = root.querySelector('.ah-nav-right');
    var away = [mark, navLeft, navRight];
    var lastY = null, markIdle = 0;

    function clamp(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }

    var jumps = Array.from(workBar.parentNode.querySelectorAll('button'));
    var visuals = slides.map(function (el) { return el.querySelector('.ah-slide-visual'); });
    var shotFrames = slides.map(function (el) { return el.querySelector('.ah-slide-window'); });
    function jump(i) {
      var rect = works.getBoundingClientRect();
      var travel = rect.height - works.firstElementChild.offsetHeight;
      window.scrollTo({top: window.scrollY + rect.top + travel * (i + 0.45) / slides.length,
        behavior: still() ? 'instant' : 'smooth'});
    }
    jumps.forEach(function (button, i) {
      button.onclick = function () { jump(i); };
      button.onkeydown = function (e) {
        var next = {ArrowLeft:i-1, ArrowRight:i+1, Home:0, End:slides.length-1}[e.key];
        if (!Number.isInteger(next)) return;
        e.preventDefault();
        next = (next + slides.length) % slides.length;
        jumps[next].focus({preventScroll:true});
        jump(next);
      };
    });
    function magnet(el, limit) {
      if (!el) return;
      var rect, frameId, x, y;
      function reset() {
        cancelAnimationFrame(frameId);
        frameId = 0; rect = null; el.style.translate = '';
      }
      el.onpointermove = function (e) {
        if (still() || compact.matches || e.pointerType !== 'mouse') return;
        x = e.clientX; y = e.clientY;
        if (!frameId) frameId = requestAnimationFrame(function () {
          frameId = 0;
          rect = rect || el.getBoundingClientRect();
          var tx = clamp((x-rect.left)/rect.width)-0.5;
          var ty = clamp((y-rect.top)/rect.height)-0.5;
          el.style.translate = (tx*limit)+'px '+(ty*limit*.65)+'px';
        });
      };
      el.onpointerleave = el.onpointercancel = reset;
      return reset;
    }
    var magnets = Array.from(root.querySelectorAll('.ah-slide-open, .ah-nav-left .ah-pill')).map(function(el){
      return magnet(el,el.classList.contains('ah-pill') ? 9 : 14);
    });

    function frame(p) {
      var n = frames.length;
      var idx = Math.min(n - 1, Math.floor(p * n + 0.15));
      if (idx === lastFrame) return;
      lastFrame = idx;
      for (var i = 0; i < n; i++) frames[i].classList.toggle('on', i === idx);
      if (reelLabel) reelLabel.textContent = REEL[idx].label;
    }

    function paint() {
      raf = 0;
      // Read geometry together, before updating any styles.
      var y = Math.max(0, window.scrollY);
      var vh = hero.firstElementChild.offsetHeight || window.innerHeight;
      var hp = clamp(y / Math.max(1, hero.offsetHeight - vh));
      var wr = works.getBoundingClientRect();
      var wp = clamp(-wr.top / Math.max(1, wr.height - works.firstElementChild.offsetHeight));
      var sr = statement.getBoundingClientRect();
      var sp = clamp(-sr.top / Math.max(1, sr.height - vh));
      var svr = services.getBoundingClientRect();
      var reduced = still();
      var travel = reduced ? 0 : hp;
      var small = compact.matches;
      if (vh!==lastHeight || small!==lastCompact) {
        lastHeight=vh;
        lastCompact=small;
        lastHero=undefined;
        lastProgress=-1;
        magnets.forEach(function(reset){reset();});
      }
      if (travel !== lastHero) {
        lastHero = travel;
        if (heroBg) {
          var shade=travel*.9*(STOPS.length-1);
          var band=Math.floor(shade);
          if(band!==lastBand){
            lastBand=band;
            heroBg.style.background=grad(STOPS,band/(STOPS.length-1));
            wash.style.background=grad(STOPS,(band+1)/(STOPS.length-1));
          }
          wash.style.opacity=String(shade-band);
          heroBg.style.transform = travel ? 'translate3d(0,'+(-travel*(small?1.5:3))+'%,0) scale('+(1+travel*.07)+')' : '';
        }
        if (word) {
          word.style.transform = 'translate3d(0,' + (-travel * Math.min(vh * (small ? 0.033 : 0.075), 72)) + 'px,0)';
          word.style.opacity = String(1 - travel * 0.18);
        }
        if (product) product.style.translate = '0 ' + (travel * Math.min(vh * (small ? 0.016 : 0.04), 36)) + 'px';
        if (product) product.firstElementChild.style.transform = travel && !small ?
          'perspective(1300px) rotateY('+(-9*Math.sin(travel*Math.PI))+'deg) rotateX('+(4*Math.sin(travel*Math.PI))+'deg)' : '';
        if (reel) frame(travel);
      }
      /* the three floating controls shrink away while scrolling, pop back when it stops */
      if (!reduced && lastY !== null && lastY !== y) {
        away.forEach(function (el) { if (el && !el.contains(document.activeElement)) el.classList.add('off'); });
        clearTimeout(markIdle);
        markIdle = setTimeout(function () {
          away.forEach(function (el) { if (el) el.classList.remove('off'); });
        }, 420);
      }
      lastY = y;

      var wi = Math.min(slides.length-1, Math.floor(wp * slides.length + 0.0001));
      if (wi !== lastSlide) {
        jumps.forEach(function(btn,i) { btn.setAttribute('aria-current',String(i===wi)); });
        if (lastSlide>=0 && !reduced && shotFrames[wi].animate) {
          var backward = wi<lastSlide;
          shotFrames[wi].getAnimations().forEach(function(a){if(a.id==='nkdb-reveal')a.cancel();});
          shotFrames[wi].animate([
            {clipPath:backward?'inset(0 0 0 88% round 14px)':'inset(0 88% 0 0 round 14px)'},
            {clipPath:'inset(0 0 0 0 round 14px)'}
          ],{id:'nkdb-reveal',duration:small?340:540,easing:'cubic-bezier(.22,.7,.25,1)'});
        }
        if(!reduced && lastSlide>=0 && slides[wi].animate){
          var offset = [[0,14],[16,0],[0,-12],[-16,0]][wi];
          slides[wi].querySelectorAll('.ah-slide-name,.ah-slide-meta,.ah-slide-desc,.ah-slide-open').forEach(function(el,i){
            el.getAnimations().forEach(function(a){if(a.id==='nkdb-tool-copy')a.cancel();});
            el.animate([{opacity:0,translate:offset[0]+'px '+offset[1]+'px'},{opacity:1,translate:'0px 0px'}],
              {id:'nkdb-tool-copy',delay:i*38,duration:small?260:380,easing:'cubic-bezier(.2,.8,.2,1)',fill:'backwards'});
          });
        }
        lastSlide = wi;
        slides.forEach(function (slide, i) {
          slide.inert = i !== wi;
          slide.classList.toggle('on', i === wi);
          slide.classList.toggle('past', i < wi);
          slide.style.setProperty('--d', String(i - wi));
        });
        if (workIdxEl) workIdxEl.textContent = '0' + (wi + 1);
      }
      var entry = clamp(1 - wr.top / vh);
      var progress = wp + entry;
      if (progress!==lastProgress) {
        lastProgress=progress;
        workBar.style.transform='scaleX('+(0.25 + wp * 0.75)+')';
        var local = clamp(wp*slides.length-wi);
        var tilt = (1-entry) + Math.max(0, .35-local)*2;
        visuals[wi].style.transform = reduced ? '' : 'perspective(1400px) rotateY('+(-tilt*(small?2:6))+
          'deg) rotateX('+(tilt*3)+'deg) translate3d(0,'+((.5-local)*(small?10:28))+'px,0)';
      }

      if (reduced) sp = 1;
      if (sp !== lastStatement) {
        lastStatement = sp;
        lines.forEach(function (ln, i) {
          var t = clamp((sp - i * 0.09) * 2.6);
          ln.style.setProperty('--ha', String(0.35 + t * 0.65));
        });
        hwords.forEach(function (w, i) {
          var step = 0.78 / Math.max(1, hwords.length - 1);
          var t = clamp((sp - i * step) / 0.085);
          w.style.opacity = String(0.06 + t * 0.94);
          w.style.transform = 'translate3d(0,' + (1 - t) * 34 + 'px,0)';
        });
        objs.forEach(function (o, i) {
          var t = clamp(sp * 1.2);
          o.style.transform = 'translate3d(0,' + (1 - t) * (60 + i * 20) + 'px,0)';
          o.style.opacity = String(0.25 + t * 0.75);
        });
      }

      /* services */
      var svp = clamp((vh - svr.top) / (vh + svr.height * 0.4));
      var si = Math.min(serviceEls.length - 1, Math.floor(svp * serviceEls.length + 0.0001));
      if(si===lastService)return;
      lastService=si;
      serviceEls.forEach(function (el, i) {
        el.style.setProperty('--o', i === si ? '1' : '0.55');
      });

      /* footer keys parallax handled by pointer */
    }

    function onScroll() {
      if (!raf) raf = requestAnimationFrame(paint);
    }

    function pad(n) { return String(Math.round(n)).padStart(3,'0'); }
    var pointer;
    function onMove(e) {
      if (still() || compact.matches || e.pointerType==='touch') return;
      pointer=e;
      if(!pointerFrame)pointerFrame=requestAnimationFrame(paintPointer);
    }
    function paintPointer() {
      pointerFrame=0;
      var e=pointer;
      var x = e.clientX, y = e.clientY;
      if (xEl) xEl.textContent = pad(x);
      if (yEl) yEl.textContent = pad(y);
      var nx = (x / window.innerWidth - 0.5);
      var ny = (y / window.innerHeight - 0.5);
      if(lastHero<1) heroBg.style.setProperty('--halo-x', (nx*16).toFixed(1)+'px');
      if (reel) reel.style.setProperty('--mx', (nx * 10).toFixed(2) + 'px');
      if (reel) reel.style.setProperty('--my', (ny * 8).toFixed(2) + 'px');
    }

    /* Footer keycaps settle back into their letter positions. */
    function setupKeyPhysics() {
      if (!keys.length || !footer || !copyEl || window.innerWidth<=860) return null;
      var reduce = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) ||
        document.documentElement.getAttribute('data-motion') === 'off';
      var angles = [-10, 5, -6, 9];
      var caps = keys.map(function(el,i){ return {el:el, angle:angles[i]}; });
      var drag=null, rafId=0, previous=0, visible=false, entered=false;
      var left,right,floor,observer;
      var listeners=new AbortController();
      function limit(n,min,max){return Math.max(min,Math.min(max,n));}
      function paintKey(k){
        k.el.style.transform='translate3d('+(k.x-k.size/2).toFixed(2)+'px,'+
          (k.y-k.size/2).toFixed(2)+'px,0) rotate('+k.rotation.toFixed(2)+'deg)';
      }
      function layout(){
        var w=footer.clientWidth, h=footer.clientHeight;
        var edge=footer.getBoundingClientRect().left;
        var range=document.createRange();
        left=w*.54;
        footer.querySelectorAll('.ah-fcols a').forEach(function(link){
          range.selectNodeContents(link);
          left=Math.max(left,range.getBoundingClientRect().right-edge+14);
        });
        right=w*.967;
        floor=copyEl.offsetTop-26;
        var pitch=(right-left)/caps.length;
        var size=Math.floor(Math.min(136,w*.075-10,pitch*.68));
        caps.forEach(function(k){k.size=size;k.el.style.width=size+'px';});
        caps.forEach(function(k,i){
          k.home=left+pitch*(i+.5);
          k.base=floor-k.size*.56;
          k.x=k.home;
          k.y=reduce||entered?k.base:Math.max(k.size,h*(.18+i*.06));
          k.rotation=reduce||entered?k.angle:k.angle*1.9;
          k.vx=k.vy=k.spin=0;
          paintKey(k);
        });
      }
      function start(){
        if(!rafId && visible && !reduce){
          previous=performance.now();
          rafId=requestAnimationFrame(step);
        }
      }
      function step(now){
        var dt=limit((now-previous)/1000,.002,.032);
        previous=now;
        var moving=!!drag;
        caps.forEach(function(k){
          if(drag && drag.key===k)return;
          // Adjacent keys yield under the pointer. Their own springs keep
          // their original slots even when a key is thrown across the row.
          var target=k.home;
          if(drag){
            var dx=k.home-drag.key.x;
            var proximity=Math.max(0,1-Math.hypot(dx,k.base-drag.key.y)/(k.size*1.35));
            target+=Math.sign(dx||1)*proximity*k.size*.26;
          }
          target=limit(target,left+k.size*.67,right-k.size*.67);
          k.vx+=(target-k.x)*145*dt;
          k.vx*=Math.exp(-16*dt);
          k.x+=k.vx*dt;
          k.spin+=((k.angle-k.rotation)*125+k.vx*.12)*dt;
          k.spin*=Math.exp(-13*dt);
          k.rotation+=k.spin*dt;
          k.vy+=2550*dt;
          k.y+=k.vy*dt;
          if(k.y>=k.base){
            k.y=k.base;
            k.vy=k.vy>105?-k.vy*.31:0;
          }
          var edge=k.size*.67;
          if(k.x<left+edge||k.x>right-edge){
            k.x=limit(k.x,left+edge,right-edge);
            k.vx*=-.26;
          }
          if(k.y<edge){k.y=edge;k.vy=Math.abs(k.vy)*.25;}
          if(Math.abs(k.x-target)<.2 && Math.abs(k.rotation-k.angle)<.15 &&
             Math.abs(k.vx)+Math.abs(k.spin)<3 && k.y===k.base && !k.vy){
            k.x=target;k.rotation=k.angle;k.spin=k.vx=0;
          }else moving=true;
        });
        caps.forEach(paintKey);
        rafId=moving&&visible?requestAnimationFrame(step):0;
      }
      function down(e){
        if(drag||!e.isPrimary||e.button!==0)return;
        e.preventDefault();
        var k=caps.find(function(item){return item.el===e.currentTarget;});
        k.el.setPointerCapture(e.pointerId);
        k.el.classList.add('is-dragging','was-pressed');
        drag={key:k,id:e.pointerId,x:e.clientX,y:e.clientY,time:performance.now(),moved:false};
        k.vx=k.vy=k.spin=0;
        start();
      }
      function move(e){
        if(!drag||drag.id!==e.pointerId)return;
        var k=drag.key, now=performance.now();
        var dt=Math.max(.008,(now-drag.time)/1000);
        var edge=k.size*.67;
        var x=limit(k.x+e.clientX-drag.x,left+edge,right-edge);
        var y=limit(k.y+e.clientY-drag.y,edge,k.base);
        k.vx=(x-k.x)/dt;
        k.vy=(y-k.y)/dt;
        k.rotation=limit(k.rotation+(x-k.x)*.16,-29,29);
        k.x=x;k.y=y;
        drag.x=e.clientX;drag.y=e.clientY;drag.time=now;drag.moved=true;
      }
      function release(e){
        if(!drag || (e && e.pointerId!==undefined && drag.id!==e.pointerId))return;
        var k=drag.key, id=drag.id;
        var speed=limit(1-(performance.now()-drag.time)/100,0,1);
        k.vx=limit(k.vx*speed*.38,-520,520);
        k.vy=drag.moved?limit(k.vy*speed*.44,-740,740):-290;
        k.spin=drag.moved?k.vx*.3:k.angle*-13;
        drag=null;
        k.el.classList.remove('is-dragging');
        if(k.el.hasPointerCapture(id))k.el.releasePointerCapture(id);
        start();
      }
      var opts={signal:listeners.signal};
      layout();
      if(document.fonts)document.fonts.ready.then(function(){
        if(!listeners.signal.aborted&&!drag)layout();
      });
      window.addEventListener('resize',function(){release();layout();},opts);
      if(!reduce){
        keys.forEach(function(el){
          el.addEventListener('pointerdown',down,opts);
          el.addEventListener('pointermove',move,opts);
          ['lostpointercapture','pointerup','pointercancel'].forEach(function(type){
            el.addEventListener(type,release,opts);
          });
        });
        window.addEventListener('blur',release,opts);
        if(window.IntersectionObserver){
          observer=new IntersectionObserver(function(entries){
            visible=entries[entries.length-1].isIntersecting;
            if(visible){entered=true;start();}
            else {release();cancelAnimationFrame(rafId);rafId=0;}
          });
          observer.observe(footer);
        }else {visible=entered=true;start();}
      }
      return function(){
        listeners.abort();
        if(observer)observer.disconnect();
        release();
        cancelAnimationFrame(rafId);
      };
    }

    function tickClock() {
      if (!clockEl) return;
      var d = new Date();
      var p = function (n) { return ('0' + n).slice(-2); };
      clockEl.textContent = p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
    }

    /* reveal caps rows */
    if (window.IntersectionObserver) {
      io = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); }
        });
      }, { rootMargin: '0px 0px -12% 0px', threshold: 0.12 });
      Array.prototype.forEach.call(root.querySelectorAll('.ah-reveal'), function (el) { io.observe(el); });
    } else {
      Array.prototype.forEach.call(root.querySelectorAll('.ah-reveal'), function (el) { el.classList.add('in'); });
    }

    /* home logo: back to the top when the home route is already active */
    var ahMark = root.querySelector('.ah-mark');
    function onMarkClick(e) {
      var h = location.hash;
      if (h && h !== '#' && h !== '#/') return;
      e.preventDefault();
      if (window.scrollY > 1) window.scrollTo({ top: 0, behavior: still() ? 'auto' : 'smooth' });
    }
    if (ahMark) ahMark.addEventListener('click', onMarkClick);

    /* home menu: collapsed = language + Menu; expanded = one inline About link */
    var menuWrap = root.querySelector('.ah-menu-wrap');
    var menuBtn = root.querySelector('[data-ahmenu-toggle]');
    var menuAbout = root.querySelector('.ah-menu-wrap .ah-menu-link');
    function setMenuOpen(v) {
      if (!menuWrap || !menuBtn) return;
      menuWrap.classList.toggle('open', v);
      menuBtn.setAttribute('aria-expanded', v ? 'true' : 'false');
    }
    function onMenuBtnClick(e) {
      e.preventDefault();
      e.stopPropagation();
      setMenuOpen(!menuWrap.classList.contains('open'));
    }
    function onMenuDocClick(e) {
      if (!menuWrap || menuWrap.contains(e.target)) return;
      if (menuWrap.classList.contains('open')) setMenuOpen(false);
    }
    function onMenuKey(e) { if (e.key === 'Escape') setMenuOpen(false); }
    if (menuBtn) {
      menuBtn.addEventListener('click', onMenuBtnClick);
      document.addEventListener('click', onMenuDocClick);
      document.addEventListener('keydown', onMenuKey);
    }
    if (menuAbout) menuAbout.addEventListener('click', function () { setMenuOpen(false); });

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    window.addEventListener('pointermove', onMove, { passive: true });
    tickClock();
    clockTimer = setInterval(tickClock, 1000);
    function resetMotion() {
      finishIntro();
      lastHero=undefined;lastProgress=-1;
      magnets.forEach(function(reset){reset();});
      if(keyPhys)keyPhys();
      keys.forEach(function(el){el.classList.remove('is-dragging');el.style.transform='';});
      keyPhys=setupKeyPhysics();
      if(still()){
        cancelAnimationFrame(pointerFrame);pointerFrame=0;
        if(reel){reel.style.removeProperty('--mx');reel.style.removeProperty('--my');}
        visuals.forEach(function(el){el.style.transform='';});
        shotFrames.forEach(function(el){ el.getAnimations().forEach(function(a){a.cancel();}); });
        slides.forEach(function(el){el.getAnimations({subtree:true}).forEach(function(a){if(a.id==='nkdb-tool-copy')a.cancel();});});
        away.forEach(function(el){if(el)el.classList.remove('off');});
      }
      onScroll();
    }
    var prefsObserver=new MutationObserver(resetMotion);
    prefsObserver.observe(document.documentElement,{attributes:true,attributeFilter:['data-motion']});
    motion.addEventListener('change', resetMotion);
    narrow.addEventListener('change',resetMotion);
    paint();
    var keyPhys = setupKeyPhysics();

    return function unmount() {
      if (ahMark) ahMark.removeEventListener('click', onMarkClick);
      if (menuBtn) {
        menuBtn.removeEventListener('click', onMenuBtnClick);
        document.removeEventListener('click', onMenuDocClick);
        document.removeEventListener('keydown', onMenuKey);
      }
      window.removeEventListener('scroll', onScroll);
      clearTimeout(introTimer);
      prefsObserver.disconnect();
      motion.removeEventListener('change', resetMotion);
      narrow.removeEventListener('change',resetMotion);
      magnets.forEach(function(reset){reset();});
      cancelAnimationFrame(pointerFrame);
      window.removeEventListener('resize', onScroll);
      window.removeEventListener('pointermove', onMove);
      clearTimeout(markIdle);
      clearInterval(clockTimer);
      if (keyPhys) keyPhys();
      if (raf) cancelAnimationFrame(raf);
      if (io) io.disconnect();
      document.documentElement.style.removeProperty('--ah-scroll');
    };
  }

  window.DDB_HOMEALT = { html: html, mount: mount };
})();
