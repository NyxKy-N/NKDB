/*!
 * boot.js · 启动前主题与强调色（无依赖，最先加载）
 * 由 app.js 的调色板抽出，避免 index.html 内联重复维护。
 */
(function () {
  'use strict';

  const ACCENT_KEY = 'designerdb:v1:accent';
  const ACCENTS = [
    { id: 'red', hex: '#d93b35', ink: '#ffffff' },
    { id: 'orange', hex: '#e06a24', ink: '#ffffff' },
    { id: 'yellow', hex: '#d5a01d', ink: '#1b1505' },
    { id: 'green', hex: '#2f8f57', ink: '#ffffff' },
    { id: 'cyan', hex: '#1d8b9b', ink: '#ffffff' },
    { id: 'blue', hex: '#1b18ff', ink: '#ffffff' },
    { id: 'purple', hex: '#7042d9', ink: '#ffffff' }
  ];
  const accentOf = function (id) {
    for (let i = 0; i < ACCENTS.length; i++) if (ACCENTS[i].id === id) return ACCENTS[i];
    return ACCENTS[6];
  };
  function readAccent() {
    try { return accentOf(localStorage.getItem(ACCENT_KEY)).id; } catch (err) { return 'purple'; }
  }
  function faviconFor() {
    return 'assets/img/nkdb-64.png';
  }
  function applyAccent(id, originEvent) {
    const a = accentOf(id);
    const el = document.documentElement;
    el.setAttribute('data-accent', a.id);
    el.style.setProperty('--preferred', a.hex);
    el.style.setProperty('--preferred-ink', a.ink);
    try { localStorage.setItem(ACCENT_KEY, a.id); } catch (err) { }
    if(originEvent)window.dispatchEvent(new Event('ddb-theme'));
    let icon = document.querySelector('link[rel="icon"]');
    if (!icon) {
      icon = document.createElement('link');
      icon.rel = 'icon';
      icon.href = faviconFor();
      document.head.appendChild(icon);
    }
  }

  /* ---------------- 设置弹窗 ---------------- */

  init();

  function theme(p) {
    const root=document.documentElement;
    const dark=p.auto?matchMedia('(prefers-color-scheme: dark)').matches:!!p.dark;
    root.classList.add('theme-switching');
    requestAnimationFrame(()=>requestAnimationFrame(()=>root.classList.remove('theme-switching')));
    root.dataset.theme=dark?'dark':'light';
    root.classList.toggle('ws-dark',dark);
    root.classList.toggle('ws-contrast',!!p.contrast);
    root.style.colorScheme=root.dataset.theme;
    const bg=p.contrast?(dark?'#000000':'#ffffff'):(dark?'#16171e':'#f7f8fa');
    root.style.backgroundColor=bg;
    document.querySelector('meta[name=theme-color]')?.setAttribute('content',bg);
    window.dispatchEvent(new Event('ddb-theme'));
  }
  function init() {
    try{theme(JSON.parse(localStorage.getItem('deepdb:2:prefs'))||{})}catch{theme({})}
    applyAccent(readAccent());
    let motion = 'on';
    try { motion = localStorage.getItem('designerdb:v1:motion') === 'off' ? 'off' : 'on'; } catch (err) { }
    document.documentElement.setAttribute('data-motion', motion);
  }

  window.DDB_BOOT = {
    theme,
    ACCENT_KEY,
    LANG_KEY: 'designerdb:v1:lang',
    ACCENTS,
    accentOf,
    readAccent,
    faviconFor,
    applyAccent
  };
})();
