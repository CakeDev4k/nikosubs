/* =========================================================
   themes.js — sistema de temas (variáveis CSS)
   ========================================================= */
(function (global) {
  'use strict';

  const THEMES = {
    prime: {
      name: 'Prime', dark: true,
      bg: '#0f171e', bg2: '#0b1218', panel: '#1a242f', panel2: '#232f3e', hover: '#2b3a4c', border: '#2c3a4a',
      text: '#f2f4f8', dim: '#8197a4', accent: '#00a8e1', accent2: '#1ad1ff', onAccent: '#001520',
      ok: '#3ccf8e', warn: '#f5b83d', danger: '#ff5a5f', wave: '#00a8e1', waveBg: '#0a1016',
    },
    meianoite: {
      name: 'Meia-noite', dark: true,
      bg: '#0c0b14', bg2: '#08070e', panel: '#16142a', panel2: '#1f1c38', hover: '#2a2650', border: '#2a2745',
      text: '#eeeafc', dim: '#8d86b3', accent: '#8b5cf6', accent2: '#b794ff', onAccent: '#ffffff',
      ok: '#34d399', warn: '#fbbf24', danger: '#f87171', wave: '#a78bfa', waveBg: '#08070f',
    },
    threshold: {
      name: 'Threshold', dark: true,
      bg: '#050505', bg2: '#020202', panel: '#0c0c0e', panel2: '#141417', hover: '#1d1d22', border: '#1f1f24',
      text: '#ffffff', dim: '#8a8a90', accent: '#dc2626', accent2: '#ef4444', onAccent: '#ffffff',
      ok: '#22c55e', warn: '#f59e0b', danger: '#f87171', wave: '#ef4444', waveBg: '#030303',
    },
    sakura: {
      name: 'Sakura', dark: true,
      bg: '#181017', bg2: '#110b11', panel: '#251924', panel2: '#31202f', hover: '#432b40', border: '#3b2638',
      text: '#fbeef6', dim: '#b08aa5', accent: '#ff5fa2', accent2: '#ff9cc8', onAccent: '#2a0014',
      ok: '#5eead4', warn: '#fcd34d', danger: '#fb7185', wave: '#ff7bb4', waveBg: '#100a10',
    },
    floresta: {
      name: 'Floresta', dark: true,
      bg: '#0e1512', bg2: '#09100d', panel: '#16211c', panel2: '#1e2c25', hover: '#283b31', border: '#263830',
      text: '#ecf7f0', dim: '#86a796', accent: '#22c55e', accent2: '#6ee7a0', onAccent: '#02170a',
      ok: '#4ade80', warn: '#eab308', danger: '#f43f5e', wave: '#34d27a', waveBg: '#08100c',
    },
    dracula: {
      name: 'Drácula', dark: true,
      bg: '#21222c', bg2: '#191a21', panel: '#282a36', panel2: '#343746', hover: '#44475a', border: '#3c3f52',
      text: '#f8f8f2', dim: '#9ea3c2', accent: '#ff79c6', accent2: '#bd93f9', onAccent: '#21222c',
      ok: '#50fa7b', warn: '#f1fa8c', danger: '#ff5555', wave: '#bd93f9', waveBg: '#191a21',
    },
    claro: {
      name: 'Claro', dark: false,
      bg: '#eef2f6', bg2: '#e2e8ef', panel: '#ffffff', panel2: '#f4f7fa', hover: '#e6edf4', border: '#d7dfe8',
      text: '#14202b', dim: '#5d6f80', accent: '#0077c8', accent2: '#00a8e1', onAccent: '#ffffff',
      ok: '#16a34a', warn: '#c27c0e', danger: '#dc2626', wave: '#0a84d6', waveBg: '#f7fafc',
    },
    contraste: {
      name: 'Alto contraste', dark: true,
      bg: '#000000', bg2: '#000000', panel: '#0a0a0a', panel2: '#141414', hover: '#262626', border: '#ffffff',
      text: '#ffffff', dim: '#d4d4d4', accent: '#ffe600', accent2: '#fff27a', onAccent: '#000000',
      ok: '#00ff7f', warn: '#ffb000', danger: '#ff3b3b', wave: '#ffe600', waveBg: '#000000',
    },
  };

  function hexToRgb(hex) {
    hex = hex.replace('#', '');
    return [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16)];
  }
  function mix(a, b, t) {
    const A = hexToRgb(a), B = hexToRgb(b);
    return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join('');
  }
  function contrastText(hex) {
    const [r, g, b] = hexToRgb(hex);
    return (0.299 * r + 0.587 * g + 0.114 * b) > 150 ? '#0b0b0b' : '#ffffff';
  }

  /**
   * Aplica um tema. settings: { theme, accent (opcional, sobrescreve), radius, density, fontScale }
   */
  function apply(settings) {
    if (settings.theme === 'grafite') settings.theme = 'threshold'; // tema antigo trocado
    const base = THEMES[settings.theme] || THEMES.prime;
    const t = Object.assign({}, base);
    if (settings.accent) {
      t.accent = settings.accent;
      t.accent2 = mix(settings.accent, '#ffffff', 0.3);
      t.onAccent = contrastText(settings.accent);
      t.wave = settings.accent;
    }
    const root = document.documentElement.style;
    const map = {
      '--bg': t.bg, '--bg-2': t.bg2, '--panel': t.panel, '--panel-2': t.panel2, '--hover': t.hover, '--border': t.border,
      '--text': t.text, '--dim': t.dim, '--accent': t.accent, '--accent-2': t.accent2, '--on-accent': t.onAccent,
      '--ok': t.ok, '--warn': t.warn, '--danger': t.danger, '--wave': t.wave, '--wave-bg': t.waveBg,
      '--accent-soft': t.accent + '26', '--accent-softer': t.accent + '14',
      '--radius': (settings.radius ?? 12) + 'px',
      '--radius-sm': Math.max(2, (settings.radius ?? 12) * 0.6) + 'px',
      '--row-h': settings.density === 'compact' ? '28px' : settings.density === 'roomy' ? '42px' : '34px',
      '--font-scale': settings.fontScale || 1,
    };
    for (const [k, v] of Object.entries(map)) root.setProperty(k, v);
    document.documentElement.dataset.dark = t.dark ? '1' : '0';
    document.documentElement.style.colorScheme = t.dark ? 'dark' : 'light';
    // a barra da janela do app acompanha o tema
    let meta = document.querySelector('meta[name="theme-color"]');
    if (!meta) { meta = document.createElement('meta'); meta.name = 'theme-color'; document.head.appendChild(meta); }
    meta.content = t.bg;
    // janela de app (Electron): o cabeçalho é a barra e os botões da janela seguem o tema
    if (window.luminaWindow) {
      document.documentElement.classList.add('app-frame');
      barTheme = t;
      syncBar();
    }
    return t;
  }

  /* botões da janela (Electron): mesma cor do fundo; escurecem junto quando uma janela abre por cima */
  let barTheme = null, barKey = '', barObs = null;
  function syncBar() {
    if (!window.luminaWindow || !barTheme) return;
    const root = document.getElementById('modalRoot');
    if (root && !barObs) { barObs = new MutationObserver(syncBar); barObs.observe(root, { childList: true }); }
    const dim = !!(root && root.querySelector('.modal-back:not(.floating)'));
    const color = dim ? mix(barTheme.bg, '#000000', 0.55) : barTheme.bg;
    const sym = dim ? mix(barTheme.text, '#000000', 0.55) : barTheme.text;
    if (color + sym === barKey) return;
    barKey = color + sym;
    try { window.luminaWindow.setTitleBar(color, sym); } catch (e) { }
  }
  document.addEventListener('DOMContentLoaded', syncBar);

  global.Themes = { THEMES, apply, mix };
})(window);
