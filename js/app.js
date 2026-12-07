/* =========================================================
   app.js — núcleo do NikoSubs
   ========================================================= */
(function () {
  'use strict';
  const S = window.Subs;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  /* =================== ÍCONES =================== */
  const ICONS = {
    play: '<polygon points="6 3 20 12 6 21 6 3"/>',
    pause: '<rect x="14" y="4" width="4" height="16" rx="1"/><rect x="6" y="4" width="4" height="16" rx="1"/>',
    'skip-back': '<polygon points="19 20 9 12 19 4 19 20"/><line x1="5" x2="5" y1="19" y2="5"/>',
    'skip-forward': '<polygon points="5 4 15 12 5 20 5 4"/><line x1="19" x2="19" y1="5" y2="19"/>',
    film: '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M7 3v18M3 7.5h4M3 12h18M3 16.5h4M17 3v18M17 7.5h4M17 16.5h4"/>',
    'file-text': '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8M16 13H8M16 17H8"/>',
    sparkles: '<path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z"/><path d="M5 3v4M19 17v4M3 5h4M17 19h4"/>',
    palette: '<circle cx="13.5" cy="6.5" r="1.5"/><circle cx="17.5" cy="10.5" r="1.5"/><circle cx="8.5" cy="7.5" r="1.5"/><circle cx="6.5" cy="12.5" r="1.5"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
    upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>',
    plus: '<path d="M5 12h14M12 5v14"/>',
    trash: '<path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
    copy: '<rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
    scissors: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4 8.12 15.88M14.47 14.48 20 20M8.12 8.12 12 12"/>',
    merge: '<path d="m8 6 4-4 4 4"/><path d="M12 2v10.3a4 4 0 0 1-1.172 2.872L4 22"/><path d="m20 22-5-5"/>',
    undo: '<path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"/>',
    redo: '<path d="M21 7v6h-6"/><path d="M3 17a9 9 0 0 1 9-9 9 9 0 0 1 6 2.3l3 2.7"/>',
    search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
    'zoom-in': '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3M11 8v6M8 11h6"/>',
    'zoom-out': '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3M8 11h6"/>',
    clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
    code: '<polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/>',
    type: '<polyline points="4 7 4 4 20 4 20 7"/><line x1="9" x2="15" y1="20" y2="20"/><line x1="12" x2="12" y1="4" y2="20"/>',
    volume: '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07M19.07 4.93a10 10 0 0 1 0 14.14"/>',
    'volume-x': '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="22" x2="16" y1="9" y2="15"/><line x1="16" x2="22" y1="9" y2="15"/>',
    maximize: '<path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/>',
    cc: '<rect width="18" height="14" x="3" y="5" rx="2"/><path d="M7 15h4M15 15h2M7 11h2M13 11h4"/>',
    'chevron-up': '<path d="m18 15-6-6-6 6"/>', 'chevron-down': '<path d="m6 9 6 6 6-6"/>',
    'chevron-left': '<path d="m15 18-6-6 6-6"/>', 'chevron-right': '<path d="m9 18 6-6-6-6"/>',
    x: '<path d="M18 6 6 18M6 6l12 12"/>', check: '<path d="M20 6 9 17l-5-5"/>',
    keyboard: '<rect width="20" height="16" x="2" y="4" rx="2"/><path d="M6 8h.01M10 8h.01M14 8h.01M18 8h.01M8 12h.01M12 12h.01M16 12h.01M7 16h10"/>',
    mic: '<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" x2="12" y1="19" y2="22"/>',
    timer: '<line x1="10" x2="14" y1="2" y2="2"/><line x1="12" x2="15" y1="14" y2="11"/><circle cx="12" cy="14" r="8"/>',
    command: '<path d="M15 6v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3V6a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3"/>',
    message: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
    'arrow-start': '<path d="M4 19V5M14 6l-6 6 6 6M8 12h12"/>',
    'arrow-end': '<path d="M16 12H4M10 18l6-6-6-6M20 5v14"/>',
    fit: '<polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" x2="14" y1="3" y2="10"/><line x1="3" x2="10" y1="21" y2="14"/>',
    sort: '<path d="m3 16 4 4 4-4M7 20V4M21 8l-4-4-4 4M17 4v16"/>',
    folder: '<path d="m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2"/>',
    save: '<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/>',
    move: '<path d="M5 9l-3 3 3 3M9 5l3-3 3 3M15 19l-3 3-3-3M19 9l3 3-3 3M2 12h20M12 2v20"/>',
    droplet: '<path d="M12 22a7 7 0 0 0 7-7c0-2-1-3.9-3-5.5s-3.5-4-4-6.5c-.5 2.5-2 4.9-4 6.5C6 11.1 5 13 5 15a7 7 0 0 0 7 7z"/>',
    eraser: '<path d="m7 21-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21M22 21H7M5 11l9 9"/>',
    corner: '<polyline points="9 10 4 15 9 20"/><path d="M20 4v7a4 4 0 0 1-4 4H4"/>',
    music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
    layers: '<path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z"/><path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65M22 12.65l-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65"/>',
    replace: '<path d="M14 4c0-1.1.9-2 2-2M20 2c1.1 0 2 .9 2 2M22 8c0 1.1-.9 2-2 2M16 10c-1.1 0-2-.9-2-2"/><path d="m3 7 3 3 3-3"/><path d="M6 10V5c0-1.7 1.3-3 3-3h1"/><rect width="8" height="8" x="2" y="14" rx="2"/>',
    wand: '<path d="m21.64 3.64-1.28-1.28a1.21 1.21 0 0 0-1.72 0L2.36 18.64a1.21 1.21 0 0 0 0 1.72l1.28 1.28a1.2 1.2 0 0 0 1.72 0L21.64 5.36a1.2 1.2 0 0 0 0-1.72Z"/><path d="m14 7 3 3M5 6v4M19 14v4M10 2v2M7 8H3M21 16h-4M11 3H9"/>',
    info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
    file: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/>',
    eye: '<path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/>',
    grip: '<circle cx="9" cy="6" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="9" cy="18" r="1"/><circle cx="15" cy="6" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="15" cy="18" r="1"/>',
    layout: '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M3 10h18M10 10v11"/>',
    more: '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
    grid: '<rect width="7" height="7" x="3" y="3" rx="1"/><rect width="7" height="7" x="14" y="3" rx="1"/><rect width="7" height="7" x="14" y="14" rx="1"/><rect width="7" height="7" x="3" y="14" rx="1"/>',
    rows: '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M21 9H3M21 15H3"/>',
    wave: '<path d="M2 10v3M6 6v11M10 3v18M14 8v7M18 5v13M22 10v3"/>',
    spectrum: '<path d="M3 3v18h18"/><path d="M18 17V9M13 17V5M8 17v-3"/>',
    bold: '<path d="M6 12h9a4 4 0 0 1 0 8H7a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h7a4 4 0 0 1 0 8"/>',
    italic: '<line x1="19" x2="10" y1="4" y2="4"/><line x1="14" x2="5" y1="20" y2="20"/><line x1="15" x2="9" y1="4" y2="20"/>',
    underline: '<path d="M6 4v6a6 6 0 0 0 12 0V4"/><line x1="4" x2="20" y1="20" y2="20"/>',
    strike: '<path d="M16 4H9a3 3 0 0 0-2.83 4"/><path d="M14 12a4 4 0 0 1 0 8H6"/><line x1="4" x2="20" y1="12" y2="12"/>',
    square: '<rect width="18" height="12" x="3" y="6" rx="2"/>',
    outline: '<path d="M4 20 12 4l8 16"/><path d="M7.5 13h9"/>',
    sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
    'caret-down': '<path d="m6 9 6 6 6-6"/>',
    'chevron-down': '<path d="m6 9 6 6 6-6"/>',
    'arrow-left': '<path d="m12 19-7-7 7-7M19 12H5"/>',
    alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4M12 17h.01"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
  };
  function icon(name, cls = '') {
    return `<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ''}</svg>`;
  }
  function hydrateIcons(root = document) {
    $$('i[data-icon]', root).forEach(el => { if (!el.firstChild) el.innerHTML = icon(el.dataset.icon); });
  }

  /* =================== CONFIGURAÇÕES =================== */
  const DEFAULT_SETTINGS = {
    theme: 'prime', accent: null, radius: 12, density: 'normal', fontScale: 1,
    cpsWarn: 17, cpsMax: 21, maxLine: 42, defaultDur: 2000, minDur: 700,
    snap: true, autosave: true, showSubs: true, seekOnSelect: true, nextAfterEnd: false, leadIn: 0,
    topH: null, editorW: null, tlH: null, volume: 1,
    gridView: 'words', textView: 'styled', tlMode: 'wave', tlColor: 'sel', tlCuts: false, tlText: true,
    aiModel: 'onnx-community/whisper-base_timestamped', aiSize: 'trad', aiTiming: null, aiLang: 'pt', aiDevice: 'auto', aiPrecision: 'auto',
  };
  let settings = Object.assign({}, DEFAULT_SETTINGS);
  try { Object.assign(settings, JSON.parse(localStorage.getItem('lumina.settings') || '{}')); } catch (e) { /* ignora */ }
  // Palavras passou a ser o modo padrão da lista: quem já tinha outro salvo muda uma vez
  if (!settings.gridWordsDefault) { settings.gridView = 'words'; settings.gridWordsDefault = true; }
  function saveSettings() { try { localStorage.setItem('lumina.settings', JSON.stringify(settings)); } catch (e) { /* ignora */ } }

  /* =================== ESTADO =================== */
  const A = {
    proj: S.newProject(),
    sel: new Set(),
    curId: null,
    undo: [], redo: [],
    projectId: null, rec: null, // projeto aberto (registro salvo)
    media: null, // {name, url, size, type}
    audio: null, // { pcm: Float32Array 16 kHz mono, sampleRate, duration }
    audioError: null,
    view: [],    // eventos visíveis na grade (filtro)
    overlaps: new Set(),
    stopAt: null,
    tap: null,
  };

  const ev = id => A.proj.events.find(e => e.id === id);
  const cur = () => (A.curId != null ? ev(A.curId) : null);
  const idx = id => A.proj.events.findIndex(e => e.id === id);

  /* ---------- desfazer/refazer ---------- */
  function snapshot() {
    return JSON.stringify({ info: A.proj.info, styles: A.proj.styles, events: A.proj.events, curId: A.curId, sel: [...A.sel] });
  }
  function restore(json) {
    const d = JSON.parse(json);
    A.proj.info = d.info; A.proj.styles = d.styles; A.proj.events = d.events;
    A.curId = d.curId; A.sel = new Set(d.sel || []);
    if (A.curId != null && !ev(A.curId)) A.curId = null;
  }
  let lastUndo = { key: null, t: 0 };
  function pushUndo(label, key) {
    const now = Date.now();
    if (key && lastUndo.key === key && now - lastUndo.t < 1500) { lastUndo.t = now; return; }
    A.undo.push({ label, snap: snapshot() });
    if (A.undo.length > 80) A.undo.shift();
    A.redo.length = 0;
    lastUndo = { key, t: now };
    updateUndoButtons();
  }
  function undo() {
    const u = A.undo.pop();
    if (!u) return toast('Nada para desfazer');
    A.redo.push({ label: u.label, snap: snapshot() });
    restore(u.snap);
    lastUndo = { key: null, t: 0 };
    changed({ editor: true });
    toast('Desfeito: ' + u.label);
  }
  function redo() {
    const r = A.redo.pop();
    if (!r) return toast('Nada para refazer');
    A.undo.push({ label: r.label, snap: snapshot() });
    restore(r.snap);
    lastUndo = { key: null, t: 0 };
    changed({ editor: true });
    toast('Refeito: ' + r.label);
  }
  function updateUndoButtons() {
    $('#btnUndo').disabled = !A.undo.length;
    $('#btnRedo').disabled = !A.redo.length;
    $('#btnUndo').title = A.undo.length ? `Desfazer: ${A.undo[A.undo.length - 1].label} (Ctrl+Z)` : 'Desfazer (Ctrl+Z)';
  }

  /** executa uma alteração com ponto de desfazer */
  function mutate(label, fn, opts = {}) {
    pushUndo(label, opts.key);
    const r = fn();
    changed(opts);
    return r;
  }

  /** atualiza tudo depois de uma mudança */
  function changed(opts = {}) {
    refreshDerived();
    renderGrid();
    if (opts.editor !== false) loadEditor(opts.keepFocus);
    timeline.dirty = true;
    renderer.invalidate();
    updateStageState();
    markDirty();
    updateUndoButtons();
  }

  /* =================== PERSISTÊNCIA (projetos no IndexedDB) =================== */
  const Store = window.Store;
  let saveTimer = null;
  function setSaveState(html, dirty) { const st = $('#saveState'); st.classList.toggle('dirty', !!dirty); st.innerHTML = html; }
  function markDirty() {
    if (!A.projectId) return;
    setSaveState(icon('clock') + ' Salvando…', true);
    clearTimeout(saveTimer);
    saveTimer = setTimeout(autosave, 700);
  }
  function projectRecord() {
    const r = A.rec || {};
    const vd = A.media && isFinite(video.duration) ? video.duration * 1000 : (r.media && r.media.duration) || 0;
    return Object.assign({}, r, {
      id: A.projectId, title: A.proj.info.Title || 'Sem título', created: r.created || Date.now(), updated: Date.now(),
      proj: A.proj, curId: A.curId, count: A.proj.events.length,
      media: A.media ? { name: A.media.name, size: A.media.size, type: A.media.type, duration: vd, path: A.media.path || '' } : (r.media || null),
      view: { viewStart: timeline.viewStart, msPerPx: timeline.msPerPx, time: getTime() },
    });
  }
  async function autosave() {
    clearTimeout(saveTimer); saveTimer = null;
    if (!A.projectId) return;
    if (!settings.autosave) { setSaveState(icon('info') + ' Não salvo'); return; }
    try {
      A.rec = projectRecord();
      await Store.put(A.rec);
      setSaveState(icon('check') + ' Salvo');
    } catch (e) { console.warn(e); setSaveState(icon('info') + ' Erro ao salvar'); }
  }
  /** traz o projeto da versão antiga (salvo no localStorage) para a lista */
  async function migrateLegacy() {
    try {
      const d = JSON.parse(localStorage.getItem('lumina.project') || 'null');
      if (d && d.proj && d.proj.events && d.proj.events.length) {
        await Store.put({ id: Store.newId(), title: d.proj.info.Title || 'Sem título', created: d.t || Date.now(), updated: d.t || Date.now(), proj: d.proj, curId: d.curId, count: d.proj.events.length, media: d.media ? { name: d.media } : null });
      }
      localStorage.removeItem('lumina.project');
    } catch (e) { /* ignora */ }
  }
  function applyProjectData(rec) {
    A.proj = rec.proj || S.newProject();
    const maxId = A.proj.events.reduce((m, e) => Math.max(m, e.id || 0), 0);
    let u; do { u = S.uid(); } while (u <= maxId);
    A.proj.events.forEach(e => { if (!e.id) e.id = S.uid(); });
    A.curId = rec.curId && A.proj.events.some(e => e.id === rec.curId) ? rec.curId : (A.proj.events[0] || {}).id ?? null;
    A.sel = new Set(A.curId != null ? [A.curId] : []);
    A.undo = []; A.redo = [];
  }

  /* =================== UI GERAL =================== */
  function toast(msg, type = '', ms = 2600, action) {
    const el = document.createElement('div');
    el.className = 'toast ' + type;
    el.innerHTML = `<span>${esc(msg)}</span>`;
    if (action) {
      const b = document.createElement('button');
      b.textContent = action.label;
      b.onclick = () => { action.run(); el.remove(); };
      el.appendChild(b);
    }
    $('#toastRoot').appendChild(el);
    setTimeout(() => { el.style.transition = 'opacity .3s'; el.style.opacity = 0; setTimeout(() => el.remove(), 300); }, ms);
  }

  function closePopovers() { $('#menuLayer').innerHTML = ''; $$('.menu-btn.open, .style-pick.open').forEach(b => b.classList.remove('open')); }

  /** mostra um popover com itens [{label, icon, keys, run, disabled} | '-' | {title}] */
  function popMenu(items, x, y, opts = {}) {
    closePopovers();
    const pop = document.createElement('div');
    pop.className = 'popover ' + (opts.cls || '');
    if (opts.html) pop.innerHTML = opts.html;
    for (const it of items) {
      if (it === '-') { pop.insertAdjacentHTML('beforeend', '<div class="m-sep"></div>'); continue; }
      if (it.title) { pop.insertAdjacentHTML('beforeend', `<div class="m-title">${esc(it.title)}</div>`); continue; }
      const b = document.createElement('button');
      b.className = 'mi';
      b.disabled = !!it.disabled;
      if (it.on) b.classList.add('on');
      b.innerHTML = `${it.icon ? icon(it.icon) : '<span style="width:16px"></span>'}<span>${esc(it.label)}</span>${it.keys ? `<span class="k">${esc(it.keys)}</span>` : ''}${it.on ? `<span class="chk">${icon('check', 'sm')}</span>` : ''}`;
      b.onclick = () => { closePopovers(); it.run(); };
      pop.appendChild(b);
    }
    $('#menuLayer').appendChild(pop);
    const r = pop.getBoundingClientRect();
    pop.style.left = clamp(x, 6, window.innerWidth - r.width - 6) + 'px';
    pop.style.top = clamp(y, 6, window.innerHeight - r.height - 6) + 'px';
    return pop;
  }
  document.addEventListener('mousedown', e => {
    if (!e.target.closest('.popover, .menu-btn, #speed, #btnExport, #fmtPos, #btnTlView, #btnGridView, #fmtPreviewToggle, .pmenu, #edStyleBtn')) closePopovers();
  });

  /* =================== PLAYER =================== */
  const video = $('#video');
  const stage = $('#stage');
  const virtual = { t: 0, playing: false };
  const hasMedia = () => !!A.media;
  function getTime() { return hasMedia() ? video.currentTime * 1000 : virtual.t; }
  function isPlaying() { return hasMedia() ? !video.paused && !video.ended : virtual.playing; }
  function duration() {
    if (hasMedia() && isFinite(video.duration)) return video.duration * 1000;
    return Math.max(60000, A.proj.events.reduce((m, e) => Math.max(m, e.end), 0) + 5000);
  }
  function seek(ms, fromUser) {
    ms = clamp(ms, 0, duration());
    if (hasMedia()) video.currentTime = ms / 1000; else virtual.t = ms;
    if (fromUser) A.stopAt = null;
    timeline.setTime(ms, false);
  }
  function play() {
    if (hasMedia()) video.play().catch(() => { });
    else virtual.playing = true;
  }
  function pause() { if (hasMedia()) video.pause(); else virtual.playing = false; }
  function togglePlay() { A.stopAt = null; isPlaying() ? pause() : play(); }
  function playRange(s, e) { seek(s); A.stopAt = e; play(); }

  let lastFrame = performance.now();
  let lastActiveKey = '';
  function frame(now) {
    const dt = now - lastFrame; lastFrame = now;
    if (document.body.classList.contains('home-mode')) { requestAnimationFrame(frame); return; }
    if (!hasMedia() && virtual.playing) {
      virtual.t += dt * (Number($('#speed').value) || 1);
      if (virtual.t >= duration()) { virtual.t = duration(); virtual.playing = false; }
    }
    const t = getTime();
    const playing = isPlaying();
    if (A.stopAt != null && t >= A.stopAt) { pause(); A.stopAt = null; }
    // interface do transporte
    $('#curTime').textContent = S.msToDisplay(t);
    const dur = duration();
    $('#durTime').textContent = S.msToDisplay(dur);
    const seekEl = $('#seek');
    if (!seekEl.matches(':active')) { seekEl.value = Math.round((t / dur) * 1000); }
    seekEl.style.setProperty('--p', (seekEl.value / 10) + '%');
    const playIcon = playing ? 'pause' : 'play';
    const pb = $('#btnPlay');
    if (pb.dataset.state !== playIcon) { pb.dataset.state = playIcon; pb.innerHTML = icon(playIcon); }
    timeline.setTime(t, playing);
    layoutStage();
    renderer.render(A.proj, t, settings.showSubs);
    // destaca na grade as linhas ativas agora
    const activeKey = A.proj.events.filter(e => e.start <= t && e.end > t).map(e => e.id).join(',');
    if (activeKey !== lastActiveKey) { lastActiveKey = activeKey; drawRows(); }
    if (A.tap && App.updateTapUI) App.updateTapUI();
    requestAnimationFrame(frame);
  }

  /* ----- posição da camada de legendas sobre o vídeo ----- */
  let stageKey = '';
  const fake = document.createElement('div');
  fake.className = 'stage-fake';
  stage.insertBefore(fake, stage.firstChild);
  // zoom da prévia: z = ampliação, x/y = deslocamento (px) a partir do centro
  const zoom = { z: 1, x: 0, y: 0 };
  let stageRect = null;
  const zoomBadge = document.createElement('button');
  zoomBadge.className = 'zoom-badge'; zoomBadge.hidden = true;
  zoomBadge.title = 'Voltar ao tamanho normal (0)';
  zoomBadge.innerHTML = '<b>100%</b>' + icon('x');
  stage.appendChild(zoomBadge);
  function setZoom(z, px, py) {
    z = Math.max(0.2, Math.min(8, z));
    if (Math.abs(z - 1) < 0.03) z = 1; // encaixa nos 100% ao passar por eles
    if (z === zoom.z && px == null) return;
    const r = stageRect, W = stage.clientWidth, H = stage.clientHeight;
    if (r && px != null) {
      // mantém parado o ponto da imagem que está sob o cursor
      const fx = (px - r.x) / r.w, fy = (py - r.y) / r.h, k = z / zoom.z;
      const w = r.w * k, h = r.h * k;
      zoom.x = (px - fx * w) - (W - w) / 2; zoom.y = (py - fy * h) - (H - h) / 2;
    }
    zoom.z = z; stageKey = '';
  }
  function resetZoom() { zoom.z = 1; zoom.x = zoom.y = 0; stageKey = ''; }
  const zoomed = () => zoom.z !== 1 || zoom.x !== 0 || zoom.y !== 0;
  function layoutStage() {
    const W = stage.clientWidth, H = stage.clientHeight;
    const resX = A.proj.info.PlayResX || 1920, resY = A.proj.info.PlayResY || 1080;
    let ar = resX / resY;
    const vidOk = hasMedia() && video.videoWidth > 0;
    if (vidOk) ar = video.videoWidth / video.videoHeight;
    const key = [W, H, ar, resX, resY, vidOk, zoom.z, zoom.x, zoom.y].join('|');
    if (key === stageKey) return;
    stageKey = key;
    let w = W, h = W / ar;
    if (h > H) { h = H; w = H * ar; }
    // o zoom amplia o retângulo inteiro (vídeo + legendas juntos), então a legenda
    // continua no lugar certo da imagem. O vídeo pode ir para qualquer canto; o único
    // limite é sobrar ao menos 40px dele à vista, para nunca se perder fora da tela
    w *= zoom.z; h *= zoom.z;
    const lim = (v, free) => Math.max(-free, Math.min(free, v));
    zoom.x = lim(zoom.x, (w + W) / 2 - 40); zoom.y = lim(zoom.y, (h + H) / 2 - 40);
    const rect = { x: (W - w) / 2 + zoom.x, y: (H - h) / 2 + zoom.y, w, h };
    stageRect = rect;
    Object.assign(video.style, !zoomed() ? { left: '', top: '', width: '', height: '', inset: '' }
      : { inset: 'auto', left: rect.x + 'px', top: rect.y + 'px', width: rect.w + 'px', height: rect.h + 'px' });
    zoomBadge.hidden = !zoomed();
    zoomBadge.querySelector('b').textContent = Math.round(zoom.z * 100) + '%';
    renderer.setRect(rect, resX, resY);
    Object.assign(fake.style, { left: rect.x + 'px', top: rect.y + 'px', width: rect.w + 'px', height: rect.h + 'px', display: vidOk ? 'none' : 'block' });
    renderer.invalidate();
  }

  function updateStageState() {
    stage.classList.toggle('empty', !hasMedia());
    stage.classList.toggle('has-subs', A.proj.events.length > 0);
    stage.classList.toggle('audio', hasMedia() && video.videoWidth === 0 && video.readyState >= 1);
  }

  /* ----- abrir mídia ----- */
  function setWaveState(html) { $('#waveState').innerHTML = html || ''; }
  let audioJob = null;
  const audioWaiters = new Set();
  function audioState() {
    if (A.audio) return { ready: true, duration: A.audio.duration };
    if (audioJob) return { ready: false, loading: true, label: audioJob.label, frac: audioJob.frac };
    if (A.audioError) return { ready: false, error: A.audioError };
    return { ready: false, none: true };
  }
  function notifyAudio() { const st = audioState(); audioWaiters.forEach(f => { try { f(st); } catch (e) { console.warn(e); } }); }
  function cancelAudioJob() { if (audioJob) { audioJob.cancelled = true; audioJob = null; } }

  function unloadMedia() {
    cancelAudioJob();
    if (A.media && A.media.url) URL.revokeObjectURL(A.media.url);
    A.media = null; A.audio = null; A.audioError = null;
    video.pause(); video.removeAttribute('src'); video.load();
    timeline.setPCM(null); timeline.setLoading(null); timeline.duration = 0;
    setWaveState('');
    stage.classList.remove('loading');
    zoom.z = 1; zoom.x = zoom.y = 0;
    stageKey = '';
    notifyAudio();
  }

  async function loadMedia(file, opts = {}) {
    if (!A.projectId) await createProject({ title: file.name.replace(/\.[^.]+$/, '') });
    unloadMedia();
    const url = file.remote ? file.url : URL.createObjectURL(file);
    let where = file.path || '';
    if (!where && window.luminaWindow && window.luminaWindow.pathFor) where = window.luminaWindow.pathFor(file);
    A.media = { name: file.name, url, size: file.size, type: file.type, path: where || '' };
    if (opts.handle) Store.putHandle(A.projectId, opts.handle);
    else if (!opts.restoring) Store.delHandle(A.projectId);
    $('#stageLoadingText').textContent = 'Carregando vídeo…';
    stage.classList.add('loading');
    video.src = url;
    video.volume = settings.volume;
    video.playbackRate = Number($('#speed').value) || 1;
    $('#audioName').textContent = file.name;
    updateStageState(); updateReopen();
    if (!opts.restoring) { toast('Abrindo ' + file.name); markDirty(); }

    // áudio para forma de onda, espectro e IA (roda em paralelo ao vídeo)
    const job = { cancelled: false, label: 'Preparando áudio', frac: null, last: 0 };
    audioJob = job;
    const report = (label, frac) => {
      if (job.cancelled) return;
      const now = performance.now();
      if (label === job.label && frac != null && now - job.last < 120) return;
      job.last = now; job.label = label; job.frac = frac;
      timeline.setLoading(label, frac);
      setWaveState(`<span class="spinner"></span>${esc(label)}${frac != null ? ' ' + Math.round(frac * 100) + '%' : '…'}`);
      notifyAudio();
    };
    report('Preparando áudio', null);
    try {
      const r = await window.MediaAudio.extract(file, { onProgress: report, isCancelled: () => job.cancelled });
      if (job.cancelled) return;
      audioJob = null;
      A.audio = r;
      timeline.setLoading(null);
      timeline.setPCM(r.pcm, r.sampleRate);
      setWaveState('');
      if (!timeline._zoomedOnce) { timeline.msPerPx = 12; timeline._zoomedOnce = true; }
      notifyAudio();
    } catch (e) {
      if (job.cancelled || (e && e.cancelled)) return;
      console.warn(e);
      audioJob = null;
      A.audioError = e.message || String(e);
      timeline.setLoading(null);
      setWaveState('Sem forma de onda: ' + esc(A.audioError));
      notifyAudio();
    }
  }

  /** miniatura do vídeo para a tela inicial */
  function makeThumb(url, name) {
    const v = document.createElement('video');
    v.muted = true; v.preload = 'auto'; v.src = url;
    const cleanup = () => { v.removeAttribute('src'); v.load(); };
    v.addEventListener('loadedmetadata', () => { if (!v.videoWidth) return cleanup(); v.currentTime = Math.min(v.duration * 0.1 || 0, 90); }, { once: true });
    v.addEventListener('seeked', () => {
      try {
        const c = document.createElement('canvas');
        c.width = 320; c.height = Math.round(320 * v.videoHeight / v.videoWidth);
        c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
        if (A.media && A.media.url === url && A.rec) { A.rec.thumb = c.toDataURL('image/jpeg', 0.72); A.rec.thumbFor = name; markDirty(); }
      } catch (e) { /* ignora */ }
      cleanup();
    }, { once: true });
    v.addEventListener('error', cleanup, { once: true });
  }

  video.addEventListener('loadedmetadata', () => {
    timeline.setDuration(video.duration * 1000);
    updateStageState();
    stageKey = '';
    if (A.pendingTime) { video.currentTime = Math.min(A.pendingTime / 1000, video.duration || 0); A.pendingTime = null; }
    if (A.rec && A.media && (!A.rec.thumb || A.rec.thumbFor !== A.media.name)) makeThumb(A.media.url, A.media.name);
    if (video.videoWidth && !A.proj.events.length) {
      A.proj.info.PlayResX = video.videoWidth; A.proj.info.PlayResY = video.videoHeight;
    } else if (video.videoWidth) {
      const ar1 = video.videoWidth / video.videoHeight, ar2 = A.proj.info.PlayResX / A.proj.info.PlayResY;
      if (Math.abs(ar1 - ar2) > 0.02) {
        toast(`Resolução do script (${A.proj.info.PlayResX}×${A.proj.info.PlayResY}) difere do vídeo (${video.videoWidth}×${video.videoHeight})`, 'warn', 8000, {
          label: 'Ajustar', run: () => mutate('Ajustar resolução', () => { A.proj.info.PlayResX = video.videoWidth; A.proj.info.PlayResY = video.videoHeight; }),
        });
      }
    }
    markDirty();
  });
  // indicador de carregamento do vídeo
  let waitT = null;
  const hideLoading = () => { clearTimeout(waitT); stage.classList.remove('loading'); };
  video.addEventListener('loadeddata', hideLoading);
  video.addEventListener('canplay', hideLoading);
  video.addEventListener('playing', hideLoading);
  video.addEventListener('seeked', () => { if (video.readyState >= 2) hideLoading(); });
  video.addEventListener('waiting', () => {
    clearTimeout(waitT);
    waitT = setTimeout(() => { if (A.media && video.readyState < 3) { $('#stageLoadingText').textContent = 'Carregando…'; stage.classList.add('loading'); } }, 350);
  });
  video.addEventListener('error', () => {
    hideLoading();
    if (!A.media) return;
    toast('O navegador não conseguiu reproduzir esse vídeo. Prefira MP4 (H.264) ou WEBM.', 'err', 7000);
  });

  /* ----- reabrir o vídeo do projeto ----- */
  // vídeo do projeto que ainda não voltou (o navegador só devolve o arquivo depois de um clique)
  let reopenInfo = { handle: false };
  function updateReopen() {
    const b = $('#btnReopen');
    const m = !A.media && A.rec && A.rec.media;
    b.hidden = !m;
    stage.classList.toggle('need-reopen', !!m);
    if (m) {
      const name = A.rec.media.name;
      b.querySelector('span').textContent = reopenInfo.handle ? `Reabrir “${name}”` : `Localizar “${name}”`;
      $('#stageEmptyText').innerHTML = reopenInfo.handle
        ? `<b>O vídeo deste projeto está pronto para voltar</b><br><span class="dim">Clique em qualquer lugar ou no botão abaixo. O navegador pode pedir permissão para ler o arquivo; escolha <b>Permitir em todas as visitas</b> para ele voltar sozinho da próxima vez.</span>`
        : `<b>Onde está o vídeo deste projeto?</b><br><span class="dim">Escolha o arquivo “${esc(name)}” de novo para continuar legendando.</span>`;
    } else $('#stageEmptyText').textContent = 'Nenhum vídeo aberto';
  }
  /* vídeo lido direto do disco pelo servidor local (pelo caminho que a janela do app guardou):
     volta sozinho, sem clique nem permissão. Imita um File: name, size, type, slice().arrayBuffer(), stream() */
  let fileKeyP = null;
  const fileKey = () => fileKeyP || (fileKeyP = location.protocol.startsWith('http')
    ? fetch('/api/info', { headers: { 'X-Lumina': '1' }, cache: 'no-store' }).then(r => r.ok ? r.json() : {}).then(j => j.fileKey || '').catch(() => '')
    : Promise.resolve(''));
  async function diskFile(media) {
    if (!media || !media.path) return null;
    const k = await fileKey();
    if (!k) return null;
    const url = '/api/file?k=' + k + '&p=' + encodeURIComponent(media.path);
    try {
      const r = await fetch(url, { headers: { Range: 'bytes=0-0' }, cache: 'no-store' });
      if (!r.ok) return null;
      const m = /\/(\d+)$/.exec(r.headers.get('Content-Range') || '');
      const size = m ? Number(m[1]) : Number(r.headers.get('Content-Length')) || 0;
      if (!size) return null;
      const type = media.type || r.headers.get('Content-Type') || '';
      return {
        remote: true, url, name: media.name, size, type, path: media.path,
        slice(a, b) {
          a = Math.max(0, a || 0); b = Math.min(size, b == null ? size : b);
          return {
            size: Math.max(0, b - a),
            arrayBuffer: async () => b <= a ? new ArrayBuffer(0) : (await fetch(url, { headers: { Range: `bytes=${a}-${b - 1}` }, cache: 'no-store' })).arrayBuffer(),
          };
        },
        stream() {
          let rd = null;
          return new ReadableStream({
            async pull(c) { if (!rd) rd = (await fetch(url, { cache: 'no-store' })).body.getReader(); const { done, value } = await rd.read(); if (done) c.close(); else c.enqueue(value); },
            cancel() { if (rd) rd.cancel(); },
          });
        },
        blob: () => fetch(url, { cache: 'no-store' }).then(r => r.blob()),
      };
    } catch (e) { return null; }
  }
  async function tryReattach(gesture) {
    const pid = A.projectId;
    if (!A.media && A.rec && A.rec.media && A.rec.media.path) {
      const f = await diskFile(A.rec.media);
      if (f && A.projectId === pid && !A.media) { await loadMedia(f, { restoring: true }); return true; }
    }
    const h = await Store.getHandle(pid);
    reopenInfo = { handle: !!(h && h.queryPermission) };
    if (!reopenInfo.handle) { updateReopen(); return false; }
    try {
      let perm = await h.queryPermission({ mode: 'read' });
      if (perm !== 'granted' && gesture) perm = await h.requestPermission({ mode: 'read' });
      if (perm === 'granted' && A.projectId === pid && !A.media) {
        let file;
        try { file = await h.getFile(); }
        catch (e) {
          reopenInfo = { handle: false }; updateReopen();
          toast('O vídeo não está mais no mesmo lugar (foi movido, renomeado ou apagado). Escolha onde ele está agora.', 'warn', 7000);
          return false;
        }
        await loadMedia(file, { handle: h, restoring: true });
        return true;
      }
    } catch (e) { console.warn(e); }
    updateReopen();
    return false;
  }
  // primeiro clique/tecla na página já tenta devolver o vídeo
  let reattaching = false;
  async function reattachOnGesture(e) {
    if (reattaching || !reopenInfo.handle || A.media || !A.rec || !A.rec.media || document.body.classList.contains('home-mode')) return;
    if (e.target && e.target.closest && e.target.closest('#btnReopen, .stage-empty-btns, .modal-back')) return;
    reattaching = true;
    try { await tryReattach(true); } finally { reattaching = false; }
  }
  window.addEventListener('pointerdown', reattachOnGesture, true);
  window.addEventListener('keydown', reattachOnGesture, true);
  $('#btnReopen').addEventListener('click', async () => {
    if (reattaching) return;
    reattaching = true;
    try {
      if (await tryReattach(true)) return;
      const m = await pickMedia();
      if (m) loadMedia(m.file, { handle: m.handle });
    } finally { reattaching = false; }
  });

  /* ----- seletores de arquivo ----- */
  const MEDIA_TYPES = [{ description: 'Vídeo ou áudio', accept: { 'video/*': ['.mp4', '.mkv', '.webm', '.mov', '.m4v', '.avi', '.ts'], 'audio/*': ['.mp3', '.wav', '.ogg', '.flac', '.m4a', '.aac', '.opus'] } }];
  function pickViaInput(sel) {
    return new Promise(res => {
      const inp = $(sel);
      inp.value = '';
      const done = f => { inp.onchange = null; inp.oncancel = null; res(f); };
      inp.onchange = () => done(inp.files[0] || null);
      inp.oncancel = () => done(null);
      inp.click();
    });
  }
  async function pickMedia() {
    // na janela do app o seletor comum dá o caminho do arquivo, que é o que faz o vídeo voltar sozinho
    if (window.showOpenFilePicker && !(window.luminaWindow && window.luminaWindow.pathFor)) {
      try {
        const [h] = await window.showOpenFilePicker({ types: MEDIA_TYPES, id: 'lumina-media' });
        return { file: await h.getFile(), handle: h };
      } catch (e) { if (e.name === 'AbortError') return null; console.warn(e); }
    }
    const f = await pickViaInput('#fileMedia');
    return f ? { file: f, handle: null } : null;
  }
  const pickSubs = () => pickViaInput('#fileSubs');

  /* ----- abrir legendas ----- */
  async function readTextFile(file) {
    const buf = await file.arrayBuffer();
    const bytes = new Uint8Array(buf);
    if (bytes[0] === 0xFF && bytes[1] === 0xFE) return new TextDecoder('utf-16le').decode(buf);
    if (bytes[0] === 0xFE && bytes[1] === 0xFF) return new TextDecoder('utf-16be').decode(buf);
    try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); }
    catch (e) { return new TextDecoder('windows-1252').decode(buf); }
  }
  async function importSubsFile(file) {
    const text = await readTextFile(file);
    let p;
    try { p = S.parseAny(text, file.name); } catch (e) { console.error(e); return toast('Não foi possível ler esse arquivo', 'err'); }
    if (!p.events.length) return toast('Nenhuma legenda encontrada no arquivo', 'warn');
    const apply = () => mutate('Importar ' + file.name, () => {
      const keepRes = hasMedia() && video.videoWidth && !/\.(ass|ssa)$/i.test(file.name);
      if (keepRes) { p.info.PlayResX = video.videoWidth; p.info.PlayResY = video.videoHeight; }
      if (!p.info.Title || p.info.Title === 'Sem título' || p.info.Title === 'Default Aegisub file') p.info.Title = file.name.replace(/\.[^.]+$/, '');
      A.proj = p;
      A.curId = p.events[0].id;
      A.sel = new Set([A.curId]);
      $('#projTitle').value = p.info.Title;
    });
    if (A.proj.events.length) {
      App.confirm('Substituir legendas?', `O projeto atual tem ${A.proj.events.length} linhas. Importar “${esc(file.name)}” vai substituí-las (você pode desfazer com Ctrl+Z).`, 'Substituir', () => { apply(); toast(`${p.events.length} linhas importadas`, 'ok'); timeline.zoomFit && zoomFit(); });
    } else { apply(); toast(`${p.events.length} linhas importadas`, 'ok'); zoomFit(); }
  }

  async function handleFiles(files, handles = []) {
    for (let i = 0; i < files.length; i++) {
      const f = files[i], n = f.name.toLowerCase();
      const fresh = document.body.classList.contains('home-mode') || !A.projectId;
      const title = f.name.replace(/\.[^.]+$/, '');
      if (/\.(ass|ssa|srt|vtt|txt)$/.test(n)) { if (fresh) await createProject({ title }); await importSubsFile(f); }
      else if (/^(video|audio)\//.test(f.type) || /\.(mkv|mp4|webm|mov|m4v|avi|ts|mp3|wav|ogg|flac|m4a|aac|opus)$/.test(n)) {
        if (fresh) await createProject({ title });
        const h = handles[i] && handles[i].kind === 'file' ? handles[i] : null;
        loadMedia(f, { handle: h });
      } else toast('Tipo de arquivo não reconhecido: ' + f.name, 'warn');
    }
  }

  /* ----- exportar ----- */
  function download(name, text, type = 'text/plain') {
    const blob = new Blob([text], { type: type + ';charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  function baseName(proj = A.proj) { return (proj.info.Title || 'legenda').replace(/[\\/:*?"<>|]+/g, '_').trim() || 'legenda'; }
  function exportAs(fmt, proj = A.proj) {
    if (!proj.events.length) return toast('Não há legendas para exportar', 'warn');
    const BOM = String.fromCharCode(0xFEFF), CRLF = String.fromCharCode(13, 10);
    let text;
    if (fmt === 'ass') text = BOM + S.serializeASS(proj);
    else if (fmt === 'srt') text = BOM + S.serializeSRT(proj);
    else if (fmt === 'vtt') text = S.serializeVTT(proj);
    else text = proj.events.filter(e => !e.comment).map(e => S.stripTags(e.text)).join(CRLF);
    download(baseName(proj) + '.' + fmt, text);
    toast(`Exportado: ${baseName(proj)}.${fmt}`, 'ok');
  }

  /* =================== GRADE =================== */
  const gridBody = $('#gridBody');
  const rowsLayer = document.createElement('div');
  gridBody.appendChild(rowsLayer);
  let rowH = 34;

  function refreshDerived() {
    const f = $('#gridFilter').value.trim().toLowerCase();
    A.view = f ? A.proj.events.filter(e => (e.text + ' ' + e.actor + ' ' + e.style).toLowerCase().includes(f) || S.stripTags(e.text).toLowerCase().includes(f)) : A.proj.events.slice();
    // sobreposições
    A.overlaps = new Set();
    const sorted = A.proj.events.filter(e => !e.comment).slice().sort((a, b) => a.start - b.start);
    let prev = null;
    for (const e of sorted) {
      if (prev && e.start < prev.end && e.layer === prev.layer && e.style === prev.style) { A.overlaps.add(e.id); A.overlaps.add(prev.id); }
      if (!prev || e.end > prev.end) prev = e;
    }
    // lista de atores
    const actors = [...new Set(A.proj.events.map(e => e.actor).filter(Boolean))];
    A.actorIdx = new Map(actors.map((a, i) => [a, i]));
    $('#actorList').innerHTML = actors.map(a => `<option value="${esc(a)}">`).join('');
  }

  function cpsOf(e) {
    const chars = S.stripTags(e.text).replace(/\n/g, '').length;
    const d = (e.end - e.start) / 1000;
    return d > 0 ? chars / d : 0;
  }
  // texto das legendas na lista, no modo escolhido (estilizado / com símbolos / sem símbolos)
  const textView = () => settings.textView || 'styled';
  function textCell(t) { return RichText.html(t, textView(), 'mark'); }
  const textBlock = t => RichText.html(t, textView(), 'br') || '<span class="dim">(vazio)</span>';

  const gridMode = () => settings.gridView || 'words';
  const GRID_VIEWS = [['table', 'Tabela', 'rows'], ['script', 'Roteiro', 'file-text'], ['cards', 'Cartões', 'grid'], ['words', 'Palavras', 'scissors']];
  const CARD_H = 112, CARD_GAP = 10, CARD_MIN = 240;
  let cardCols = 1, cardW = 200;
  function renderGrid() {
    const mode = gridMode();
    const base = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--row-h')) || 34;
    const g = $('#grid');
    g.classList.toggle('script', mode === 'script');
    g.classList.toggle('cards', mode === 'cards');
    g.hidden = mode === 'words';
    if (window.WordsView) window.WordsView.setVisible(mode === 'words');
    let rows = A.view.length;
    if (mode === 'script') rowH = Math.round(base * 2 + 18);
    else if (mode === 'cards') {
      const W = Math.max(200, gridBody.clientWidth - CARD_GAP * 2);
      cardCols = Math.max(1, Math.floor((W + CARD_GAP) / (CARD_MIN + CARD_GAP)));
      cardW = (W - (cardCols - 1) * CARD_GAP) / cardCols;
      rowH = CARD_H + CARD_GAP;
      rows = Math.ceil(A.view.length / cardCols);
    } else rowH = base;
    $('#gridSpacer').style.height = (rows * rowH + (mode === 'cards' ? CARD_GAP : 0)) + 'px';
    const total = A.proj.events.length;
    $('#gridCount').textContent = A.view.length === total ? `${total} ${total === 1 ? 'linha' : 'linhas'}` : `${A.view.length} de ${total}`;
    g.classList.toggle('empty', total === 0);
    const gv = GRID_VIEWS.find(v => v[0] === mode) || GRID_VIEWS[0];
    $('#gridViewLabel').textContent = gv[1];
    $('#gridViewIcon').innerHTML = icon(gv[2]);
    drawRows();
  }
  function rowClasses(e, t) {
    const cls = [];
    if (A.sel.has(e.id)) cls.push('sel');
    if (e.id === A.curId) cls.push('cur');
    if (e.comment) cls.push('comment');
    if (A.overlaps.has(e.id)) cls.push('overlap');
    if (e.end <= e.start) cls.push('bad-time');
    if (e.start <= t && e.end > t) cls.push('active-now');
    return cls;
  }
  function drawRows() {
    const mode = gridMode();
    if (mode === 'words') return window.WordsView && window.WordsView.refresh();
    const top = gridBody.scrollTop, h = gridBody.clientHeight;
    const t = getTime();
    let html = '';
    if (mode === 'cards') {
      const r0 = Math.max(0, Math.floor(top / rowH) - 2), r1 = Math.ceil((top + h) / rowH) + 2;
      for (let i = r0 * cardCols; i < Math.min(A.view.length, r1 * cardCols); i++) {
        const e = A.view[i], n = idx(e.id) + 1, cps = cpsOf(e);
        const cpsCls = cps > settings.cpsMax ? 'bad' : cps > settings.cpsWarn ? 'warn' : '';
        const x = CARD_GAP + (i % cardCols) * (cardW + CARD_GAP), y = CARD_GAP + Math.floor(i / cardCols) * rowH;
        html += `<div class="card-cell ${rowClasses(e, t).join(' ')}" data-id="${e.id}" style="left:${x}px;top:${y}px;width:${cardW}px;height:${CARD_H}px">` +
          `<div class="k-top"><span class="n">#${n}</span><span>${S.msToDisplay(e.start)}</span><span class="grow"></span>${e.actor ? `<span>${esc(e.actor)}</span>` : ''}<span>${((e.end - e.start) / 1000).toFixed(1)} s</span></div>` +
          `<div class="k-text">${textBlock(e.text)}</div>` +
          `<div class="k-bar" title="${cps.toFixed(1)} caracteres por segundo"><div class="${cpsCls}" style="width:${Math.min(100, cps / settings.cpsMax * 100)}%"></div></div></div>`;
      }
      rowsLayer.innerHTML = html;
      return;
    }
    const first = Math.max(0, Math.floor(top / rowH) - 4);
    const last = Math.min(A.view.length, Math.ceil((top + h) / rowH) + 4);
    for (let i = first; i < last; i++) {
      const e = A.view[i];
      const n = idx(e.id) + 1;
      const cps = cpsOf(e);
      const cls = rowClasses(e, t);
      const cpsCls = cps > settings.cpsMax ? 'bad' : cps > settings.cpsWarn ? 'warn' : '';
      if (mode === 'script') {
        html += `<div class="script-row ${cls.join(' ')}" data-id="${e.id}" style="top:${i * rowH}px;height:${rowH}px">` +
          `<div class="s-meta"><b>${n} · ${S.msToDisplay(e.start)}</b><span>até ${S.msToDisplay(e.end)}</span>` +
          `<span>${((e.end - e.start) / 1000).toFixed(1)} s · <span class="c-cps ${cpsCls}">${e.comment ? '—' : Math.round(cps) + ' CPS'}</span></span>` +
          `${e.actor ? `<span class="s-actor">${esc(e.actor)}</span>` : ''}</div>` +
          `<div class="s-text">${textBlock(e.text)}</div></div>`;
        continue;
      }
      html += `<div class="grid-row ${cls.join(' ')}" data-id="${e.id}" style="top:${i * rowH}px">` +
        `<div class="c-num">${n}</div><div class="c-time">${S.msToDisplay(e.start)}</div><div class="c-time">${S.msToDisplay(e.end)}</div>` +
        `<div class="c-dur">${((e.end - e.start) / 1000).toFixed(2)}</div><div class="c-cps ${cpsCls}">${e.comment ? '' : Math.round(cps)}</div>` +
        `<div class="c-style">${esc(e.style)}</div><div class="c-actor">${esc(e.actor)}</div><div class="c-text" title="${esc(S.stripTags(e.text))}">${textCell(e.text)}</div></div>`;
    }
    rowsLayer.innerHTML = html;
  }
  gridBody.addEventListener('scroll', drawRows);
  let lastGridW = 0;
  new ResizeObserver(() => {
    const w = gridBody.clientWidth;
    if (gridMode() === 'cards' && w !== lastGridW) { lastGridW = w; renderGrid(); } else drawRows();
  }).observe(gridBody);
  // modos da lista num só botão com menu (como o "Onda" da linha do tempo)
  $('#btnGridView').addEventListener('click', () => {
    if ($('.gview-pop')) return closePopovers();
    const r = $('#btnGridView').getBoundingClientRect(), mode = gridMode();
    popMenu([{ title: 'Mostrar as legendas como' }, ...GRID_VIEWS.map(([k, l, ic]) => ({ label: l, icon: ic, on: mode === k, run: () => setGridView(k) }))],
      r.left, r.bottom + 6, { cls: 'gview-pop' });
  });
  function setGridView(v) {
    settings.gridView = v; saveSettings(); renderGrid();
    if (A.curId != null) scrollToRow(A.curId);
  }

  function scrollToRow(id) {
    const i = A.view.findIndex(e => e.id === id);
    if (i < 0) return;
    const top = gridMode() === 'cards' ? Math.floor(i / cardCols) * rowH : i * rowH, st = gridBody.scrollTop, h = gridBody.clientHeight;
    if (top < st) gridBody.scrollTop = top - rowH;
    else if (top + rowH > st + h) gridBody.scrollTop = top - h + rowH * 2;
  }

  let anchorId = null;
  function selectLine(id, e = {}, opts = {}) {
    if (e.shiftKey && anchorId != null) {
      const a = A.view.findIndex(x => x.id === anchorId), b = A.view.findIndex(x => x.id === id);
      if (a >= 0 && b >= 0) {
        A.sel = new Set(A.view.slice(Math.min(a, b), Math.max(a, b) + 1).map(x => x.id));
      }
    } else if (e.ctrlKey || e.metaKey) {
      if (A.sel.has(id) && A.sel.size > 1) A.sel.delete(id); else A.sel.add(id);
      anchorId = id;
    } else {
      A.sel = new Set([id]);
      anchorId = id;
    }
    A.curId = id;
    drawRows();
    loadEditor();
    scrollToRow(id);
    timeline.dirty = true;
    const evx = ev(id);
    if (evx && opts.seek !== false && settings.seekOnSelect && !(e.shiftKey || e.ctrlKey)) {
      if (!isPlaying()) seek(evx.start);
      timeline.ensureVisible(evx.start, evx.end);
    }
  }

  rowsLayer.addEventListener('mousedown', e => {
    const row = e.target.closest('[data-id]');
    if (!row) return;
    const id = Number(row.dataset.id);
    if (e.button === 2 && A.sel.has(id)) return;
    selectLine(id, e);
    gridBody.focus();
  });
  rowsLayer.addEventListener('dblclick', e => {
    const row = e.target.closest('[data-id]');
    if (!row) return;
    $('#edText').focus();
  });
  rowsLayer.addEventListener('contextmenu', e => {
    e.preventDefault();
    const row = e.target.closest('[data-id]');
    if (row && !A.sel.has(Number(row.dataset.id))) selectLine(Number(row.dataset.id), {});
    lineContextMenu(e.clientX, e.clientY);
  });
  gridBody.tabIndex = 0;
  $('#gridFilter').addEventListener('input', () => { refreshDerived(); renderGrid(); });

  /* =================== EDITOR =================== */
  const ed = {
    label: $('#edLabel'), start: $('#edStart'), end: $('#edEnd'), dur: $('#edDur'), style: $('#edStyle'),
    actor: $('#edActor'), layer: $('#edLayer'), text: $('#edText'), comment: $('#edComment'),
  };
  let edLoadedId = null;

  function fillStyleSelect() {
    const cur = ed.style.value;
    ed.style.innerHTML = A.proj.styles.map(s => `<option>${esc(s.name)}</option>`).join('');
    ed.style.value = cur;
    syncStyleBtn();
  }

  /* Seletor de estilo da linha. O <select> escondido continua guardando o valor (o resto do
     editor lê ed.style.value e ouve o 'change'); este botão é só a cara dele, com a prévia
     de cada estilo e o atalho para criar um novo sem sair do editor. */
  const styleBtn = $('#edStyleBtn');
  const styleSample = (s, px, t) => (App.styleSampleHTML ? App.styleSampleHTML(s, px, t) : esc(t));
  function syncStyleBtn() {
    const name = ed.style.value;
    const s = A.proj.styles.find(x => x.name === name);
    styleBtn.innerHTML = `<span class="sp-name">${esc(name || '—')}</span>${s ? '' : name ? `<span class="sp-warn" title="Este estilo não existe mais no projeto">${icon('alert', 'sm')}</span>` : ''}${icon('caret-down', 'sm')}`;
  }
  function setLineStyle(name) {
    if (!A.proj.styles.some(s => s.name === name)) fillStyleSelect();
    ed.style.value = name;
    ed.style.dispatchEvent(new Event('change'));
    syncStyleBtn();
  }
  function openStylePop() {
    const had = $('#menuLayer .style-pop');
    closePopovers();
    if (had) return;
    const counts = {};
    A.proj.events.forEach(e => { counts[e.style] = (counts[e.style] || 0) + 1; });
    const curName = ed.style.value;
    const pop = document.createElement('div');
    pop.className = 'popover style-pop';
    pop.setAttribute('role', 'listbox');
    pop.innerHTML = `<div class="m-title">Estilos do projeto</div>
      <div class="sp-list">${A.proj.styles.map(s => `<button class="sp-item ${s.name === curName ? 'on' : ''}" role="option" data-n="${esc(s.name)}">
        <span class="sp-mini">${styleSample(s, 15, 'Aa')}</span>
        <span class="sp-label">${esc(s.name)}</span>
        <span class="sp-ct" title="Linhas com este estilo">${counts[s.name] || 0}</span>
        <span class="sp-chk">${s.name === curName ? icon('check', 'sm') : ''}</span></button>`).join('')}</div>
      <div class="m-sep"></div>
      <button class="mi sp-act" data-act="new">${icon('plus')}<span>Novo estilo…</span></button>
      <button class="mi sp-act" data-act="edit">${icon('type')}<span>Editar estilos</span><span class="k">Alt+E</span></button>`;
    $('#menuLayer').appendChild(pop);
    styleBtn.classList.add('open');
    const r = styleBtn.getBoundingClientRect();
    pop.style.minWidth = Math.max(240, r.width) + 'px';
    const pr = pop.getBoundingClientRect();
    pop.style.left = clamp(r.left, 6, window.innerWidth - pr.width - 6) + 'px';
    pop.style.top = (r.bottom + 6 + pr.height > window.innerHeight ? Math.max(6, r.top - 6 - pr.height) : r.bottom + 6) + 'px';
    pop.querySelectorAll('.sp-item').forEach(b => b.onclick = () => { closePopovers(); styleBtn.classList.remove('open'); setLineStyle(b.dataset.n); });
    pop.querySelector('[data-act=new]').onclick = () => {
      closePopovers(); styleBtn.classList.remove('open');
      // o estilo criado por aqui já vai para a(s) linha(s) selecionada(s) ao salvar
      App.stylesDialog({ startNew: true, onCreated: n => { if (cur()) setLineStyle(n); } });
    };
    pop.querySelector('[data-act=edit]').onclick = () => { closePopovers(); styleBtn.classList.remove('open'); App.stylesDialog(); };
    const items = [...pop.querySelectorAll('.sp-item, .sp-act')];
    (pop.querySelector('.sp-item.on') || items[0]).focus();
    pop.addEventListener('keydown', e => {
      const i = items.indexOf(document.activeElement);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus(); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closePopovers(); styleBtn.classList.remove('open'); styleBtn.focus(); }
    });
  }
  styleBtn.addEventListener('click', openStylePop);
  styleBtn.addEventListener('keydown', e => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); openStylePop(); } });

  function loadEditor(keepFocus) {
    if (window.WordsView) window.WordsView.refresh();
    const e = cur();
    const card = $('#editor');
    fillStyleSelect();
    if (!e) {
      card.classList.add('disabled');
      ed.label.textContent = A.proj.events.length ? 'Selecione uma linha' : 'Nenhuma linha';
      for (const k of ['start', 'end', 'dur', 'actor', 'layer', 'text']) ed[k].value = '';
      updateStats();
      edLoadedId = null;
      return;
    }
    card.classList.remove('disabled');
    const switched = edLoadedId !== e.id;
    edLoadedId = e.id;
    ed.label.textContent = `Linha ${idx(e.id) + 1} de ${A.proj.events.length}` + (A.sel.size > 1 ? ` · ${A.sel.size} selecionadas` : '');
    const active = document.activeElement;
    const set = (el, v) => { if (switched || active !== el || !keepFocus) { if (el.value !== String(v)) el.value = v; } };
    set(ed.start, S.msToDisplay(e.start));
    set(ed.end, S.msToDisplay(e.end));
    set(ed.dur, S.msToDisplay(e.end - e.start));
    if (!A.proj.styles.some(s => s.name === e.style)) ed.style.insertAdjacentHTML('beforeend', `<option>${esc(e.style)}</option>`);
    ed.style.value = e.style;
    syncStyleBtn();
    set(ed.actor, e.actor || '');
    set(ed.layer, e.layer || 0);
    ed.comment.checked = !!e.comment;
    const shown = e.text.replace(/\\N/g, '\n');
    if (switched || active !== ed.text) { if (ed.text.value !== shown) ed.text.value = shown; }
    [ed.start, ed.end, ed.dur].forEach(x => x.classList.remove('bad'));
    updateStats();
  }

  function updateStats() {
    const e = cur();
    const L = $('#stLines'), C = $('#stCps'), D = $('#stDur');
    if (!e) { L.textContent = '—'; C.textContent = '— CPS'; D.textContent = '—'; L.className = C.className = D.className = 'stat'; return; }
    const lines = S.stripTags(e.text).split('\n');
    const lens = lines.map(l => l.length);
    L.textContent = lens.join(' | ') + ' car.';
    L.className = 'stat ' + (Math.max(...lens) > settings.maxLine ? 'warn' : lines.length > 2 ? 'warn' : 'ok');
    L.title = `Caracteres por linha (máx. recomendado ${settings.maxLine})` + (lines.length > 2 ? ' — mais de 2 linhas' : '');
    const cps = cpsOf(e);
    C.textContent = cps.toFixed(1) + ' CPS';
    C.className = 'stat ' + (cps > settings.cpsMax ? 'bad' : cps > settings.cpsWarn ? 'warn' : 'ok');
    const d = e.end - e.start;
    D.textContent = (d / 1000).toFixed(2) + ' s';
    D.className = 'stat ' + (d <= 0 ? 'bad' : d < settings.minDur ? 'warn' : '');
  }

  /** atualiza só a linha atual (edição rápida, sem redesenhar tudo) */
  function lightUpdate() {
    drawRows();
    updateStats();
    timeline.dirty = true;
    renderer.invalidate();
    markDirty();
    updateUndoButtons();
  }

  ed.text.addEventListener('input', () => {
    const e = cur();
    if (!e) return;
    pushUndo('Editar texto', 'text:' + e.id);
    e.text = ed.text.value.replace(/\r?\n/g, '\\N');
    lightUpdate();
  });

  function commitTime(which) {
    const e = cur();
    if (!e) return;
    const el = ed[which];
    const v = S.parseTime(el.value);
    if (isNaN(v) || v < 0) { el.classList.add('bad'); return; }
    el.classList.remove('bad');
    const ns = which === 'start' ? v : e.start;
    let ne = which === 'end' ? v : which === 'dur' ? e.start + v : e.end;
    if (ns === e.start && ne === e.end) return;
    // mesma chave por campo/linha: arrastar o valor (scrub.js) ou segurar a seta vira um só desfazer
    mutate('Alterar tempo', () => { e.start = ns; e.end = Math.max(ne, ns); }, { keepFocus: true, key: 'time:' + which + ':' + e.id });
  }
  for (const k of ['start', 'end', 'dur']) {
    ed[k].addEventListener('change', () => commitTime(k));
    ed[k].addEventListener('keydown', e => {
      if (e.key === 'Enter') { commitTime(k); ed[k].select(); }
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        const v = S.parseTime(ed[k].value);
        if (isNaN(v)) return;
        const step = (e.shiftKey ? 1000 : e.altKey ? 10 : 100) * (e.key === 'ArrowUp' ? 1 : -1);
        ed[k].value = S.msToDisplay(Math.max(0, v + step));
        commitTime(k);
      }
    });
  }
  ed.style.addEventListener('change', () => applyToSelected('Alterar estilo', x => { x.style = ed.style.value; }));
  ed.actor.addEventListener('change', () => applyToSelected('Alterar ator', x => { x.actor = ed.actor.value.trim(); }));
  ed.layer.addEventListener('change', () => applyToSelected('Alterar camada', x => { x.layer = Math.max(0, parseInt(ed.layer.value, 10) || 0); }));
  ed.comment.addEventListener('change', () => applyToSelected('Comentário', x => { x.comment = ed.comment.checked; }));

  function selectedEvents() {
    const s = A.proj.events.filter(e => A.sel.has(e.id));
    if (!s.length && cur()) return [cur()];
    return s;
  }
  function applyToSelected(label, fn) {
    const list = selectedEvents();
    if (!list.length) return;
    mutate(label, () => list.forEach(fn), { keepFocus: true });
  }

  /* ----- formatação ----- */
  function editText(fn, label = 'Formatar') {
    const e = cur();
    if (!e) return;
    const ta = ed.text;
    const v = ta.value;
    const s = ta.selectionStart, en = ta.selectionEnd;
    const r = fn(v, s, en);
    pushUndo(label);
    ta.value = r.value;
    e.text = r.value.replace(/\r?\n/g, '\\N');
    ta.focus();
    ta.setSelectionRange(r.s ?? s, r.e ?? r.s ?? en);
    lightUpdate();
  }
  /* Com várias linhas selecionadas, os botões de formatação valem para todas, na
     legenda inteira. A exceção é quando há um trecho marcado dentro do texto da
     linha atual: aí a intenção é formatar só aquele trecho, como antes. */
  function multiFormat() {
    if (A.sel.size < 2) return false;
    const ta = ed.text, s = ta.selectionStart, e = ta.selectionEnd;
    return s === e || (s === 0 && e === ta.value.length);
  }
  function formatSelected(label, fn) { applyToSelected(label, fn); }
  const tidy = t => t.replace(/\{\}/g, '').replace(/^\{([^}]*)\}\{([^}]*)\}/, '{$1$2}');
  // tira um código (cor, fade…) só do bloco de tags do começo da legenda, para trocar
  // o valor em vez de empilhar um bloco novo (o antigo, vindo depois, valeria mais)
  const stripLead = (t, re) => t.replace(/^\{[^}]*\}/, b => b.replace(re, '')).replace(/^\{\}/, '');
  const COLOR_RE = /\\1?c&H[0-9A-Fa-f]+&?/g, FADE_RE = /\\fade?\([^)]*\)/g;

  function toggleTag(tag) {
    if (multiFormat()) {
      const list = selectedEvents();
      const has = new RegExp('\\\\' + tag + '1(?![0-9])');
      const any = new RegExp('\\\\' + tag + '[01](?![0-9])', 'g');
      const on = list.every(x => has.test(x.text)); // todas já têm: tira de todas
      return formatSelected(on ? 'Tirar formatação' : 'Formatar', x => {
        x.text = x.text.replace(/\{[^}]*\}/g, b => b.replace(any, ''));
        if (!on) x.text = '{\\' + tag + '1}' + x.text;
        x.text = tidy(x.text);
      });
    }
    editText((v, s, e) => {
      if (s !== e) {
        const ins1 = `{\\${tag}1}`, ins0 = `{\\${tag}0}`;
        return { value: v.slice(0, s) + ins1 + v.slice(s, e) + ins0 + v.slice(e), s: s + ins1.length, e: e + ins1.length };
      }
      const re = new RegExp(`\\{\\\\${tag}1\\}([\\s\\S]*)\\{\\\\${tag}0\\}`);
      if (re.test(v)) return { value: v.replace(re, '$1'), s: 0, e: 0 };
      return { value: `{\\${tag}1}` + v + `{\\${tag}0}`, s: v.length + 4, e: v.length + 4 };
    });
  }
  function insertAtCursor(txt) {
    editText((v, s, e) => ({ value: v.slice(0, s) + txt + v.slice(e), s: s + txt.length }), 'Inserir');
  }
  $$('.fmt[data-tag]').forEach(b => b.addEventListener('click', () => toggleTag(b.dataset.tag)));
  $$('.fmt[data-insert]').forEach(b => b.addEventListener('click', () => {
    const t = b.dataset.insert;
    if (t.startsWith('{\\fad') && multiFormat()) return formatSelected('Fade', x => { x.text = tidy(t + stripLead(x.text, FADE_RE)); });
    if (t === '\\N') insertAtCursor('\n'); else if (t.startsWith('{\\fad')) editText(v => ({ value: tidy(t + stripLead(v, FADE_RE)), s: 0 }), 'Fade');
    else insertAtCursor(t);
  }));
  $('#fmtColor').addEventListener('change', e => {
    const col = S.rgbToOverrideColor(S.hexToRgb(e.target.value));
    if (multiFormat()) return formatSelected('Cor', x => { x.text = tidy(`{\\c${col}}` + stripLead(x.text, COLOR_RE)); });
    editText((v, s, en) => {
      if (s !== en) {
        const a = `{\\c${col}}`, b = '{\\c}';
        return { value: v.slice(0, s) + a + v.slice(s, en) + b + v.slice(en), s: s + a.length, e: en + a.length };
      }
      return { value: tidy(`{\\c${col}}` + stripLead(v, COLOR_RE)), s: 0 };
    }, 'Cor');
  });
  $('#fmtClear').addEventListener('click', () => multiFormat() ? formatSelected('Limpar tags', x => { x.text = x.text.replace(/\{[^}]*\}/g, ''); }) : editText(v => ({ value: v.replace(/\{[^}]*\}/g, ''), s: 0 }), 'Limpar tags'));
  // como ver o texto das legendas (linha atual e lista juntas): só muda a exibição
  const TEXT_VIEWS = [['styled', 'Estilizado', 'type'], ['tags', 'Com símbolos (tags)', 'code'], ['plain', 'Sem símbolos', 'file-text']];
  function setTextView(v) {
    settings.textView = v; saveSettings();
    renderGrid();
    if (window.WordsView) window.WordsView.refresh();
    if (window.RichEdit) window.RichEdit.apply();
    syncTextViewBtn();
  }
  function syncTextViewBtn() {
    const v = TEXT_VIEWS.find(x => x[0] === textView()) || TEXT_VIEWS[0];
    $('#fmtPreviewToggle').classList.toggle('active', v[0] !== 'styled');
    $('#fmtPreviewToggle').title = 'Ver o texto: ' + v[1];
  }
  $('#fmtPreviewToggle').addEventListener('click', () => {
    if ($('.tview-pop')) return closePopovers();
    const r = $('#fmtPreviewToggle').getBoundingClientRect(), v = textView();
    popMenu([{ title: 'Ver o texto das legendas' }, ...TEXT_VIEWS.map(([k, l, ic]) => ({ label: l, icon: ic, on: v === k, run: () => setTextView(k) }))],
      r.right - 220, r.bottom + 6, { cls: 'tview-pop' });
  });
  syncTextViewBtn();
  $('#fmtPos').addEventListener('click', e => {
    const cE = cur();
    if (!cE) return;
    const m = cE.text.match(/\{[^}]*\\an(\d)/);
    const st = A.proj.styles.find(s => s.name === cE.style);
    const on = m ? Number(m[1]) : (st ? st.alignment : 2);
    const order = [7, 8, 9, 4, 5, 6, 1, 2, 3];
    const html = `<div class="m-title">Posição na tela</div><div class="pos-grid">${order.map(n => `<button data-an="${n}" class="${n === on ? 'on' : ''}">${n === 8 ? 'Topo' : n === 2 ? 'Base' : n === 5 ? 'Meio' : ''}</button>`).join('')}</div>`;
    const r = e.currentTarget.getBoundingClientRect();
    const pop = popMenu([], r.left, r.bottom + 6, { cls: 'pos-pop', html });
    pop.querySelectorAll('[data-an]').forEach(b => b.onclick = () => {
      const n = Number(b.dataset.an);
      closePopovers();
      applyToSelected('Posição', x => {
        x.text = x.text.replace(/\\an\d/g, '').replace(/\{\}/g, '');
        if (n !== (A.proj.styles.find(s => s.name === x.style) || {}).alignment) x.text = `{\\an${n}}` + x.text;
      });
    });
  });

  ed.text.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey) {
      const k = e.key.toLowerCase();
      if (k === 'b' || k === 'i' || k === 'u') { e.preventDefault(); toggleTag(k); return; }
      if (e.key === 'Enter') { e.preventDefault(); nextOrCreate(); return; }
    }
  });

  /* =================== OPERAÇÕES DE LINHA =================== */
  function insertEvent(e, at) {
    if (at == null) {
      at = A.proj.events.findIndex(x => x.start > e.start);
      if (at < 0) at = A.proj.events.length;
    }
    A.proj.events.splice(at, 0, e);
    A.curId = e.id;
    A.sel = new Set([e.id]);
    return e;
  }
  function insertAfter() {
    const c = cur();
    const t = getTime();
    const start = c ? c.end : Math.round(t);
    mutate('Nova linha', () => {
      const e = S.newEvent({ start, end: start + settings.defaultDur, style: c ? c.style : (A.proj.styles[0] || {}).name || 'Default', actor: c ? c.actor : '' });
      insertEvent(e, c ? idx(c.id) + 1 : null);
    });
    afterInsert();
  }
  function insertBefore() {
    const c = cur();
    const end = c ? c.start : Math.round(getTime()) + settings.defaultDur;
    mutate('Nova linha', () => {
      const e = S.newEvent({ start: Math.max(0, end - settings.defaultDur), end, style: c ? c.style : 'Default', actor: c ? c.actor : '' });
      insertEvent(e, c ? idx(c.id) : 0);
    });
    afterInsert();
  }
  function insertAtPlayhead() {
    const t = Math.round(getTime());
    mutate('Nova linha', () => {
      const c = cur();
      const e = S.newEvent({ start: t, end: t + settings.defaultDur, style: c ? c.style : (A.proj.styles[0] || {}).name || 'Default' });
      insertEvent(e);
    });
    afterInsert();
  }
  function afterInsert() {
    const c = cur();
    if (c) { scrollToRow(c.id); timeline.ensureVisible(c.start, c.end); }
    setTimeout(() => ed.text.focus(), 0);
  }
  function createRange(s, e) {
    mutate('Criar legenda', () => {
      const c = cur();
      insertEvent(S.newEvent({ start: Math.round(s), end: Math.round(e), style: c ? c.style : (A.proj.styles[0] || {}).name || 'Default', actor: c ? c.actor : '' }));
    });
    afterInsert();
    toast('Legenda criada — digite o texto', 'ok', 1800);
  }
  function nextOrCreate() {
    const c = cur();
    if (!c) return insertAtPlayhead();
    const i = idx(c.id);
    if (i === A.proj.events.length - 1) {
      mutate('Nova linha', () => {
        const e = S.newEvent({ start: c.end, end: c.end + settings.defaultDur, style: c.style, actor: c.actor });
        insertEvent(e, i + 1);
      });
      afterInsert();
    } else {
      selectLine(A.proj.events[i + 1].id);
      ed.text.focus();
      ed.text.setSelectionRange(ed.text.value.length, ed.text.value.length);
    }
  }
  function moveSel(delta) {
    if (!A.view.length) return;
    const c = cur();
    let i = c ? A.view.findIndex(e => e.id === c.id) : -1;
    i = clamp(i + delta, 0, A.view.length - 1);
    selectLine(A.view[i].id);
  }
  function deleteLines() {
    const ids = selectedEvents().map(e => e.id);
    if (!ids.length) return;
    const firstIdx = idx(ids[0]);
    mutate(ids.length > 1 ? `Excluir ${ids.length} linhas` : 'Excluir linha', () => {
      A.proj.events = A.proj.events.filter(e => !ids.includes(e.id));
      const nx = A.proj.events[Math.min(firstIdx, A.proj.events.length - 1)];
      A.curId = nx ? nx.id : null;
      A.sel = new Set(nx ? [nx.id] : []);
    });
  }
  function duplicate() {
    const list = selectedEvents();
    if (!list.length) return;
    mutate('Duplicar', () => {
      const last = list[list.length - 1];
      const at = idx(last.id) + 1;
      const copies = list.map(e => S.newEvent(Object.assign({}, e, { id: undefined })));
      A.proj.events.splice(at, 0, ...copies);
      A.sel = new Set(copies.map(c => c.id));
      A.curId = copies[0].id;
    });
  }
  function splitLine() {
    const c = cur();
    if (!c) return;
    const t = Math.round(getTime());
    const at = t > c.start + 50 && t < c.end - 50 ? t : Math.round((c.start + c.end) / 2);
    let a = c.text, b = '';
    const nIdx = c.text.indexOf('\\N');
    if (nIdx >= 0) { a = c.text.slice(0, nIdx); b = c.text.slice(nIdx + 2); }
    else {
      const plain = c.text;
      const mid = plain.length / 2;
      let best = -1, bd = Infinity;
      for (let i = 0; i < plain.length; i++) if (plain[i] === ' ' && Math.abs(i - mid) < bd) { bd = Math.abs(i - mid); best = i; }
      if (best > 0) { a = plain.slice(0, best); b = plain.slice(best + 1); }
    }
    mutate('Dividir linha', () => {
      const e2 = S.newEvent(Object.assign({}, c, { id: undefined, start: at, text: b.trim() }));
      c.end = at; c.text = a.trim();
      A.proj.events.splice(idx(c.id) + 1, 0, e2);
    });
    toast('Linha dividida em ' + S.msToDisplay(at));
  }
  function mergeLines() {
    let list = selectedEvents();
    if (list.length < 2) {
      const c = cur();
      if (!c) return;
      const n = A.proj.events[idx(c.id) + 1];
      if (!n) return toast('Não há próxima linha para juntar', 'warn');
      list = [c, n];
    }
    mutate('Juntar linhas', () => {
      const first = list[0];
      first.start = Math.min(...list.map(e => e.start));
      first.end = Math.max(...list.map(e => e.end));
      first.text = list.map(e => e.text).filter(Boolean).join(' ');
      const rm = new Set(list.slice(1).map(e => e.id));
      A.proj.events = A.proj.events.filter(e => !rm.has(e.id));
      A.curId = first.id; A.sel = new Set([first.id]);
    });
  }
  function setStartHere() {
    const c = cur();
    if (!c) return toast('Selecione uma linha primeiro', 'warn');
    const t = Math.round(getTime() / 10) * 10 - (settings.leadIn || 0);
    mutate('Definir início', () => { c.start = Math.max(0, t); if (c.end <= c.start) c.end = c.start + settings.defaultDur; });
  }
  function setEndHere() {
    const c = cur();
    if (!c) return toast('Selecione uma linha primeiro', 'warn');
    const t = Math.round(getTime() / 10) * 10;
    mutate('Definir fim', () => { c.end = t; if (c.start >= c.end) c.start = Math.max(0, c.end - settings.defaultDur); });
    if (settings.nextAfterEnd) {
      const n = A.proj.events[idx(c.id) + 1];
      if (n) selectLine(n.id, {}, { seek: false });
    }
  }
  function playLine() { const c = cur(); if (c) playRange(c.start, c.end); }
  function toggleComment() { applyToSelected('Comentar', x => { x.comment = !x.comment; }); }
  function sortByTime() {
    mutate('Ordenar por tempo', () => { A.proj.events.sort((a, b) => a.start - b.start || a.end - b.end); });
    toast('Linhas ordenadas por tempo', 'ok');
  }
  function fixOverlaps() {
    let n = 0;
    mutate('Corrigir sobreposições', () => {
      const byLayer = {};
      A.proj.events.filter(e => !e.comment).forEach(e => (byLayer[e.layer] = byLayer[e.layer] || []).push(e));
      for (const list of Object.values(byLayer)) {
        list.sort((a, b) => a.start - b.start);
        for (let i = 1; i < list.length; i++) {
          const p = list[i - 1], e = list[i];
          if (e.start < p.end && e.start - p.start > 100) { p.end = e.start; n++; }
        }
      }
    });
    toast(n ? `${n} sobreposições corrigidas` : 'Nenhuma sobreposição encontrada', n ? 'ok' : '');
  }
  function selectAll() { A.sel = new Set(A.view.map(e => e.id)); drawRows(); loadEditor(); timeline.dirty = true; }

  function zoomFit() {
    const total = timeline.totalMs();
    timeline.msPerPx = Math.max(0.5, total / Math.max(100, timeline.w));
    timeline.viewStart = 0;
    timeline.dirty = true;
  }

  /* =================== LINHA DO TEMPO =================== */
  const renderer = new window.SubRenderer(stage);
  const timeline = new window.Timeline($('#timeline'), {
    events: () => A.proj.events,
    selected: () => A.sel,
    current: () => cur(),
    seek: (ms) => { seek(ms, true); },
    select: (id, e) => { if (!A.sel.has(id) || e.ctrlKey || e.shiftKey) selectLine(id, e, { seek: false }); else { A.curId = id; loadEditor(); drawRows(); } },
    change: (evx, { start, end }, final, orig) => {
      if (!final) { evx.start = start; evx.end = end; lightUpdate(); loadEditor(true); return; }
      // aplica com desfazer: volta ao original, registra e reaplica
      const ns = evx.start, ne = evx.end;
      evx.start = orig.start; evx.end = orig.end;
      mutate('Ajustar tempo', () => { evx.start = ns; evx.end = ne; });
    },
    createRange,
    colorOf: e => blockColor(e),
    playEvent: (e) => { selectLine(e.id, {}, { seek: false }); playRange(e.start, e.end); },
    contextMenu: (e, evx, t) => {
      if (evx && !A.sel.has(evx.id)) selectLine(evx.id, {}, { seek: false });
      if (!evx) {
        popMenu([
          { label: 'Nova linha aqui', icon: 'plus', run: () => { seek(t, true); insertAtPlayhead(); } },
          { label: 'Ir para este ponto', icon: 'play', run: () => seek(t, true) },
          '-', { label: 'Ver tudo', icon: 'fit', run: zoomFit },
        ], e.clientX, e.clientY);
      } else lineContextMenu(e.clientX, e.clientY);
    },
  });
  /* ----- modos de visualização da linha do tempo ----- */
  const PALETTE = ['#4f9dff', '#ff7a59', '#3ccf8e', '#c084fc', '#f5b83d', '#22d3ee', '#f472b6', '#a3e635', '#fb923c', '#94a3b8'];
  function blockColor(e) {
    const m = settings.tlColor;
    if (m === 'style') { const i = A.proj.styles.findIndex(s => s.name === e.style); return PALETTE[(i < 0 ? 9 : i) % PALETTE.length]; }
    if (m === 'actor') { if (!e.actor) return null; return PALETTE[(A.actorIdx ? A.actorIdx.get(e.actor) || 0 : 0) % PALETTE.length]; }
    if (m === 'cps') { const c = cpsOf(e); return c > settings.cpsMax ? timeline.colors.danger : c > settings.cpsWarn ? timeline.colors.warn : timeline.colors.ok; }
    return null;
  }
  const TL_MODES = [['wave', 'Forma de onda', 'wave'], ['spec', 'Espectro de frequências', 'spectrum'], ['blocks', 'Só legendas (blocos grandes)', 'rows']];
  const TL_SHORT = { wave: 'Onda', spec: 'Espectro', blocks: 'Blocos' };
  const TL_COLORS = [['sel', 'Padrão'], ['style', 'Por estilo'], ['actor', 'Por ator'], ['cps', 'Por velocidade de leitura']];
  function applyTlView() {
    timeline.setMode(settings.tlMode || 'wave');
    timeline.cuts = !!settings.tlCuts;
    timeline.showText = settings.tlText !== false;
    timeline.dirty = true;
    $('#tlViewLabel').textContent = TL_SHORT[settings.tlMode] || 'Onda';
  }
  function setTl(k, v) { settings[k] = v; saveSettings(); applyTlView(); }
  function openTlView() {
    const r = $('#btnTlView').getBoundingClientRect();
    const items = [{ title: 'Mostrar na linha do tempo' },
      ...TL_MODES.map(([k, l, ic]) => ({ label: l, icon: ic, on: (settings.tlMode || 'wave') === k, run: () => setTl('tlMode', k) })),
      '-', { title: 'Cor dos blocos' },
      ...TL_COLORS.map(([k, l]) => ({ label: l, icon: 'droplet', on: (settings.tlColor || 'sel') === k, run: () => setTl('tlColor', k) })),
      '-', { title: 'Cortes' },
      { label: 'Linhas de corte (início e fim)', icon: 'scissors', on: !!settings.tlCuts, run: () => setTl('tlCuts', !settings.tlCuts) },
      { label: 'Texto dentro dos blocos', icon: 'type', on: settings.tlText !== false, run: () => setTl('tlText', settings.tlText === false) },
    ];
    popMenu(items, r.right - 280, r.bottom + 6, { cls: 'view-pop' });
  }
  $('#btnTlView').addEventListener('click', () => ($('.view-pop') ? closePopovers() : openTlView()));

  // snap desligado nas configurações
  const origSnap = timeline.snap.bind(timeline);
  timeline.snap = (t, ex, alt) => origSnap(t, ex, alt || !settings.snap);

  function lineContextMenu(x, y) {
    const n = A.sel.size;
    popMenu([
      { label: 'Tocar linha', icon: 'play', keys: 'P', run: playLine },
      '-',
      { label: 'Inserir antes', icon: 'plus', keys: 'Alt+Shift+N', run: insertBefore },
      { label: 'Inserir depois', icon: 'plus', keys: 'Alt+N', run: insertAfter },
      { label: n > 1 ? `Duplicar ${n} linhas` : 'Duplicar', icon: 'copy', keys: 'Ctrl+D', run: duplicate },
      { label: 'Dividir no cursor', icon: 'scissors', keys: 'Alt+X', run: splitLine },
      { label: n > 1 ? 'Juntar selecionadas' : 'Juntar com a próxima', icon: 'merge', keys: 'Alt+J', run: mergeLines },
      '-',
      { label: 'Início no cursor', icon: 'arrow-start', keys: 'I', run: setStartHere },
      { label: 'Fim no cursor', icon: 'arrow-end', keys: 'O', run: setEndHere },
      { label: 'Comentar / descomentar', icon: 'message', run: toggleComment },
      '-',
      { label: n > 1 ? `Excluir ${n} linhas` : 'Excluir', icon: 'trash', keys: 'Del', run: deleteLines },
    ], x, y);
  }

  /* =================== COMANDOS =================== */
  const COMMANDS = [
    // arquivo
    { id: 'home', menu: 'arquivo', label: 'Projetos (tela inicial)', icon: 'grid', run: () => showHome() },
    { id: 'newProject', menu: 'arquivo', label: 'Novo projeto em branco', icon: 'file', run: () => createProject() },
    { id: 'openMedia', menu: 'arquivo', label: 'Abrir vídeo ou áudio…', icon: 'film', keys: ['Ctrl+O'], run: async () => { const m = await pickMedia(); if (m) loadMedia(m.file, { handle: m.handle }); } },
    { id: 'importSubs', menu: 'arquivo', label: 'Importar legenda…', icon: 'upload', keys: ['Alt+I'], run: async () => { const f = await pickSubs(); if (f) importSubsFile(f); } },
    { sep: 'arquivo' },
    { id: 'saveAss', menu: 'arquivo', label: 'Salvar como .ASS', icon: 'save', keys: ['Ctrl+S'], run: () => exportAs('ass') },
    { id: 'exportSrt', menu: 'arquivo', label: 'Exportar .SRT', icon: 'download', run: () => exportAs('srt') },
    { id: 'exportVtt', menu: 'arquivo', label: 'Exportar .VTT', icon: 'download', run: () => exportAs('vtt') },
    { id: 'exportTxt', menu: 'arquivo', label: 'Exportar texto puro (.txt)', icon: 'download', run: () => exportAs('txt') },
    // editar
    { id: 'undo', menu: 'editar', label: 'Desfazer', icon: 'undo', keys: ['Ctrl+Z'], global: true, run: undo },
    { id: 'redo', menu: 'editar', label: 'Refazer', icon: 'redo', keys: ['Ctrl+Y', 'Ctrl+Shift+Z'], global: true, run: redo },
    { sep: 'editar' },
    { id: 'find', menu: 'editar', label: 'Localizar e substituir…', icon: 'search', keys: ['Ctrl+F', 'Ctrl+H'], global: true, run: () => App.findReplace() },
    { id: 'selectAll', menu: 'editar', label: 'Selecionar todas as linhas', icon: 'layers', keys: ['Ctrl+A'], run: selectAll },
    { id: 'duplicate', menu: 'editar', label: 'Duplicar linhas', icon: 'copy', keys: ['Ctrl+D'], global: true, run: duplicate },
    { id: 'deleteLines', menu: 'editar', label: 'Excluir linhas', icon: 'trash', keys: ['Delete'], run: deleteLines },
    { id: 'toggleComment', menu: 'editar', label: 'Comentar / descomentar', icon: 'message', keys: ['Alt+C'], global: true, run: toggleComment },
    // legendas
    { id: 'transcribe', menu: 'legendas', label: 'Gerar legendas com IA…', icon: 'sparkles', keys: ['Alt+G'], global: true, run: () => App.transcribeDialog() },
    { id: 'script', menu: 'legendas', label: 'Colar roteiro e sincronizar no toque…', icon: 'timer', keys: ['Alt+R'], global: true, run: () => App.scriptDialog() },
    { sep: 'legendas' },
    { id: 'insertAfter', menu: 'legendas', label: 'Nova linha depois', icon: 'plus', keys: ['Alt+N', 'Insert'], global: true, run: insertAfter },
    { id: 'insertBefore', menu: 'legendas', label: 'Nova linha antes', icon: 'plus', keys: ['Alt+Shift+N'], global: true, run: insertBefore },
    { id: 'insertHere', menu: 'legendas', label: 'Nova linha na posição do vídeo', icon: 'plus', keys: ['Alt+H'], global: true, run: insertAtPlayhead },
    { id: 'split', menu: 'legendas', label: 'Dividir no cursor', icon: 'scissors', keys: ['Alt+X'], global: true, run: splitLine },
    { id: 'merge', menu: 'legendas', label: 'Juntar com a próxima', icon: 'merge', keys: ['Alt+J'], global: true, run: mergeLines },
    { id: 'prevLine', menu: 'legendas', label: 'Linha anterior', icon: 'chevron-up', keys: ['Alt+Up', 'Up'], global: true, run: () => moveSel(-1) },
    { id: 'nextLine', menu: 'legendas', label: 'Próxima linha', icon: 'chevron-down', keys: ['Alt+Down', 'Down'], global: true, run: () => moveSel(1) },
    { sep: 'legendas' },
    { id: 'styles', menu: 'legendas', label: 'Estilos…', icon: 'type', keys: ['Alt+E'], global: true, run: () => App.stylesDialog() },
    { id: 'sortTime', menu: 'legendas', label: 'Ordenar por tempo', icon: 'sort', run: sortByTime },
    { id: 'fixOverlaps', menu: 'legendas', label: 'Corrigir sobreposições', icon: 'wand', run: fixOverlaps },
    // tempo
    { id: 'playPause', menu: 'tempo', label: 'Reproduzir / pausar', icon: 'play', keys: ['Space', 'Ctrl+Space'], run: togglePlay },
    { id: 'playLine', menu: 'tempo', label: 'Tocar linha atual', icon: 'play', keys: ['P', 'Alt+P'], run: playLine },
    { id: 'setStart', menu: 'tempo', label: 'Início = posição do vídeo', icon: 'arrow-start', keys: ['I', 'Alt+1'], run: setStartHere },
    { id: 'setEnd', menu: 'tempo', label: 'Fim = posição do vídeo', icon: 'arrow-end', keys: ['O', 'Alt+2'], run: setEndHere },
    { sep: 'tempo' },
    { id: 'seekBack', menu: 'tempo', label: 'Voltar 5 s', icon: 'skip-back', keys: ['Shift+Left'], run: () => seek(getTime() - 5000, true) },
    { id: 'seekFwd', menu: 'tempo', label: 'Avançar 5 s', icon: 'skip-forward', keys: ['Shift+Right'], run: () => seek(getTime() + 5000, true) },
    { id: 'stepBack', menu: 'tempo', label: 'Voltar 1 s', icon: 'chevron-left', keys: ['Left'], run: () => seek(getTime() - 1000, true) },
    { id: 'stepFwd', menu: 'tempo', label: 'Avançar 1 s', icon: 'chevron-right', keys: ['Right'], run: () => seek(getTime() + 1000, true) },
    { id: 'frameBack', menu: 'tempo', label: 'Voltar um quadro', icon: 'chevron-left', keys: [','], run: () => seek(getTime() - 1000 / 24, true) },
    { id: 'frameFwd', menu: 'tempo', label: 'Avançar um quadro', icon: 'chevron-right', keys: ['.'], run: () => seek(getTime() + 1000 / 24, true) },
    { sep: 'tempo' },
    { id: 'fixTiming', menu: 'tempo', label: 'Ajustar tempos das trocas…', icon: 'timer', keys: ['Alt+A'], global: true, run: () => App.timingDialog() },
    { id: 'shiftTimes', menu: 'tempo', label: 'Deslocar tempos…', icon: 'clock', keys: ['Alt+T'], global: true, run: () => App.shiftDialog() },
    // ver
    { id: 'theme', menu: 'ver', label: 'Temas…', icon: 'palette', run: () => App.settingsDialog('aparencia') },
    { id: 'settings', menu: 'ver', label: 'Configurações…', icon: 'settings', keys: ['Ctrl+,'], global: true, run: () => App.settingsDialog() },
    { id: 'palette', menu: 'ver', label: 'Buscar comando…', icon: 'search', keys: ['Ctrl+K', 'F1'], global: true, run: () => App.palette() },
    { sep: 'ver' },
    { id: 'toggleSubs', menu: 'ver', label: 'Mostrar/ocultar legendas no vídeo', icon: 'cc', keys: ['Alt+V'], global: true, run: () => { settings.showSubs = !settings.showSubs; saveSettings(); syncToggles(); } },
    { sep: 'ver' },
    { id: 'gridTable', menu: 'ver', label: 'Lista: tabela', icon: 'rows', run: () => setGridView('table') },
    { id: 'gridScript', menu: 'ver', label: 'Lista: roteiro', icon: 'file-text', run: () => setGridView('script') },
    { id: 'gridCards', menu: 'ver', label: 'Lista: cartões', icon: 'grid', run: () => setGridView('cards') },
    { id: 'gridWords', menu: 'ver', label: 'Lista: palavras (dividir e juntar)', icon: 'scissors', run: () => setGridView('words') },
    { id: 'tlWave', menu: 'ver', label: 'Linha do tempo: forma de onda', icon: 'wave', run: () => setTl('tlMode', 'wave') },
    { id: 'tlSpec', menu: 'ver', label: 'Linha do tempo: espectro', icon: 'spectrum', run: () => setTl('tlMode', 'spec') },
    { id: 'tlBlocks', menu: 'ver', label: 'Linha do tempo: só legendas', icon: 'rows', run: () => setTl('tlMode', 'blocks') },
    { sep: 'ver' },
    { id: 'panelVideo', menu: 'ver', label: 'Painel: Vídeo (mostrar/ocultar)', icon: 'film', run: () => window.Dock.toggle('video') },
    { id: 'panelEditor', menu: 'ver', label: 'Painel: Linha atual (mostrar/ocultar)', icon: 'type', run: () => window.Dock.toggle('editor') },
    { id: 'panelTimeline', menu: 'ver', label: 'Painel: Linha do tempo (mostrar/ocultar)', icon: 'wave', run: () => window.Dock.toggle('timeline') },
    { id: 'panelGrid', menu: 'ver', label: 'Painel: Legendas (mostrar/ocultar)', icon: 'rows', run: () => window.Dock.toggle('grid') },
    { id: 'textView', menu: 'ver', label: 'Trocar como ver o texto (estilizado / símbolos / sem)', icon: 'type', run: () => { const i = TEXT_VIEWS.findIndex(x => x[0] === textView()); setTextView(TEXT_VIEWS[(i + 1) % TEXT_VIEWS.length][0]); } },
    { id: 'zoomReset', menu: 'ver', label: 'Vídeo no tamanho e lugar normais (tirar zoom)', icon: 'maximize', keys: ['0'], run: () => resetZoom() },
    { id: 'layoutEdit', menu: 'ver', label: 'Modo edição dos painéis (mover e redimensionar)', icon: 'layout', run: () => window.Dock.setEdit(!window.Dock.editing) },
    { id: 'layoutReset', menu: 'ver', label: 'Restaurar layout dos painéis', icon: 'layout', run: () => window.Dock.reset() },
    { sep: 'ver' },
    { id: 'tlCuts', menu: 'ver', label: 'Mostrar/ocultar linhas de corte', icon: 'scissors', keys: ['Alt+K'], global: true, run: () => setTl('tlCuts', !settings.tlCuts) },
    { sep: 'ver' },
    { id: 'zoomIn', menu: 'ver', label: 'Aumentar zoom da onda', icon: 'zoom-in', keys: ['+', '='], run: () => timeline.zoom(1 / 1.5, timeline.t2x(getTime())) },
    { id: 'zoomOut', menu: 'ver', label: 'Diminuir zoom da onda', icon: 'zoom-out', keys: ['-'], run: () => timeline.zoom(1.5, timeline.t2x(getTime())) },
    { id: 'zoomFit', menu: 'ver', label: 'Ver linha do tempo inteira', icon: 'fit', run: zoomFit },
    { id: 'fullscreen', menu: 'ver', label: 'Vídeo em tela cheia', icon: 'maximize', keys: ['F'], run: toggleFull },
    { id: 'shortcuts', menu: 'ver', label: 'Atalhos de teclado', icon: 'keyboard', run: () => App.settingsDialog('atalhos') },
  ];
  const CMD = Object.fromEntries(COMMANDS.filter(c => c.id).map(c => [c.id, c]));
  function runCmd(id) { const c = CMD[id]; if (c) c.run(); }

  // botões com data-cmd
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-cmd]');
    if (b) { e.preventDefault(); runCmd(b.dataset.cmd); }
  });

  // menus superiores
  $$('.menu-btn').forEach(b => {
    const open = () => {
      const items = [];
      for (const c of COMMANDS) {
        if (c.sep === b.dataset.menu) items.push('-');
        else if (c.menu === b.dataset.menu) items.push({ label: c.label, icon: c.icon, keys: c.keys ? c.keys[0] : '', run: c.run, disabled: c.enabled ? !c.enabled() : false });
      }
      const r = b.getBoundingClientRect();
      popMenu(items, r.left, r.bottom + 6);
      b.classList.add('open');
    };
    b.addEventListener('click', () => { b.classList.contains('open') ? closePopovers() : open(); });
    b.addEventListener('mouseenter', () => { if ($('.menu-btn.open') && !b.classList.contains('open')) open(); });
  });

  /* ----- teclado ----- */
  function comboOf(e) {
    let k = e.key;
    if (k === ' ') k = 'Space';
    else if (k.startsWith('Arrow')) k = k.slice(5);
    else if (k.length === 1) k = k.toUpperCase();
    const mod = e.ctrlKey || e.metaKey || e.altKey;
    if (mod && e.code && /^Digit\d$/.test(e.code)) k = e.code.slice(5);
    if (mod && e.code && /^Key[A-Z]$/.test(e.code)) k = e.code.slice(3);
    const shift = e.shiftKey && (k.length > 1 || mod) ? 'Shift+' : '';
    return (e.ctrlKey || e.metaKey ? 'Ctrl+' : '') + (e.altKey ? 'Alt+' : '') + shift + k;
  }
  const KEYMAP = {};
  for (const c of COMMANDS) if (c.keys) for (const k of c.keys) KEYMAP[k.toUpperCase()] = c;

  window.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      if ($('#menuLayer').firstChild) { closePopovers(); return; }
      if (A.tap) { App.stopTap(); return; }
    }
    if ($('#modalRoot').firstChild) return; // modais tratam o próprio teclado
    if (document.body.classList.contains('home-mode')) return;
    const tgt = e.target;
    const inText = tgt.matches && tgt.matches('input:not([type=range]):not([type=checkbox]), textarea, select, [contenteditable]');
    // modo toque
    if (A.tap && !inText && (e.key === 'j' || e.key === 'J')) { e.preventDefault(); if (!e.repeat) App.tapDown(); return; }
    if (A.tap && !inText && e.key === 'Backspace') { e.preventDefault(); App.tapUndo(); return; }
    const combo = comboOf(e);
    const c = KEYMAP[combo.toUpperCase()];
    if (!c) return;
    const plain = !/Ctrl\+|Alt\+/.test(combo) && combo !== 'F1' && combo !== 'Insert';
    if (inText && (plain || !c.global)) {
      // dentro de campos de texto só valem atalhos com Ctrl/Alt marcados como globais
      if (!(c.id === 'playPause' && combo === 'Ctrl+Space')) return;
    }
    if (!inText && plain && tgt.closest && tgt.closest('.popover')) return;
    e.preventDefault();
    c.run();
  });
  window.addEventListener('keyup', e => {
    if (A.tap && (e.key === 'j' || e.key === 'J')) { e.preventDefault(); App.tapUp(); }
  });

  /* =================== TEMAS =================== */
  function applyTheme() {
    window.Themes.apply(settings);
    timeline.readColors();
    renderGrid();
  }
  const ACCENTS = ['#00a8e1', '#1ad1ff', '#8b5cf6', '#ff5fa2', '#ff8a00', '#22c55e', '#ef4444', '#facc15'];
  function themeSwatchesHTML() {
    return Object.entries(window.Themes.THEMES).map(([k, t]) =>
      `<button class="tsw ${settings.theme === k ? 'on' : ''}" data-theme="${k}" title="${esc(t.name)}">
        <div class="tsw-prev" style="background:${t.bg}"><i style="width:40%;background:${t.accent}"></i><i style="width:25%;background:${t.panel2}"></i></div>
        <div class="tsw-name">${esc(t.name)}</div></button>`).join('');
  }
  function accentRowHTML() {
    return ACCENTS.map(c => `<button class="acc ${settings.accent === c ? 'on' : ''}" data-acc="${c}" style="background:${c}" title="${c}"></button>`).join('') +
      `<button class="acc ${!settings.accent ? 'on' : ''}" data-acc="" title="Cor padrão do tema" style="background:linear-gradient(135deg,var(--panel) 50%,var(--dim) 50%)"></button>` +
      `<label class="acc acc-custom" title="Cor personalizada"><input type="color" data-acc-custom value="${settings.accent || '#00a8e1'}"></label>`;
  }
  function bindThemeControls(root, after) {
    root.querySelectorAll('[data-theme]').forEach(b => b.onclick = () => { settings.theme = b.dataset.theme; settings.accent = null; saveSettings(); applyTheme(); after && after(); });
    root.querySelectorAll('[data-acc]').forEach(b => b.onclick = () => { settings.accent = b.dataset.acc || null; saveSettings(); applyTheme(); after && after(); });
    root.querySelectorAll('[data-acc-custom]').forEach(i => i.oninput = () => { settings.accent = i.value; saveSettings(); applyTheme(); });
  }
  $('#homeSettings').addEventListener('click', () => App.settingsDialog());
  $('#btnHome').addEventListener('click', () => showHome());
  $('#btnExport').addEventListener('click', e => {
    if ($('#menuLayer').firstChild) return closePopovers();
    const r = e.currentTarget.getBoundingClientRect();
    popMenu([
      { title: 'Salvar / exportar' },
      { label: 'Advanced SubStation (.ass)', icon: 'save', keys: 'Ctrl+S', run: () => exportAs('ass') },
      { label: 'SubRip (.srt)', icon: 'download', run: () => exportAs('srt') },
      { label: 'WebVTT (.vtt)', icon: 'download', run: () => exportAs('vtt') },
      { label: 'Texto puro (.txt)', icon: 'file-text', run: () => exportAs('txt') },
    ], r.right - 260, r.bottom + 8);
  });
  $('#btnAI').addEventListener('click', () => runCmd('transcribe'));
  $('#btnSettings').addEventListener('click', () => runCmd('settings'));
  $('#btnDockEdit').addEventListener('click', () => runCmd('layoutEdit'));
  $('#btnUndo').addEventListener('click', undo);
  $('#btnRedo').addEventListener('click', redo);

  /* =================== TRANSPORTE =================== */
  $('#btnPlay').addEventListener('click', togglePlay);
  $('#seek').addEventListener('input', e => seek(e.target.value / 1000 * duration(), true));
  $('#speed').addEventListener('change', e => { video.playbackRate = Number(e.target.value); });
  // a lista nativa do <select> não aceita estilo: abre o mesmo popover dos outros menus do app
  $('#speed').addEventListener('mousedown', e => {
    e.preventDefault();
    const sel = e.currentTarget;
    if ($('#menuLayer .speed-pop')) { closePopovers(); return; }
    const r = sel.getBoundingClientRect();
    const pop = popMenu([{ title: 'Velocidade' }, ...[...sel.options].map(o => ({
      label: o.textContent, on: o.value === sel.value,
      run: () => { sel.value = o.value; sel.dispatchEvent(new Event('change')); },
    }))], r.left, r.bottom + 6, { cls: 'speed-pop' });
    pop.style.left = Math.max(6, r.left + r.width / 2 - pop.offsetWidth / 2) + 'px';
  });
  $('#volume').value = settings.volume;
  $('#volume').addEventListener('input', e => { video.volume = Number(e.target.value); video.muted = false; settings.volume = video.volume; saveSettings(); syncToggles(); });
  $('#btnMute').addEventListener('click', () => { video.muted = !video.muted; syncToggles(); });
  $('#btnSubsToggle').addEventListener('click', () => runCmd('toggleSubs'));
  $('#btnFull').addEventListener('click', toggleFull);
  function toggleFull() {
    const el = $('.video-card');
    if (document.fullscreenElement) document.exitFullscreen(); else el.requestFullscreen().catch(() => { });
  }
  document.addEventListener('fullscreenchange', () => { stageKey = ''; });
  function syncToggles() {
    $('#btnSubsToggle').classList.toggle('active', settings.showSubs);
    $('#btnMute').innerHTML = icon(video.muted || video.volume === 0 ? 'volume-x' : 'volume');
    const v = $('#volume'); v.style.setProperty('--p', (v.value * 100) + '%');
  }
  let panMoved = false;
  stage.addEventListener('click', e => {
    if (panMoved) { panMoved = false; return; } // foi arraste do zoom, não clique
    if (e.target === video || e.target === stage || e.target.classList.contains('stage-fake')) togglePlay();
  });

  /* ----- zoom da prévia: roda do mouse amplia/reduz (20%–800%) no ponto do cursor;
     arrastar (botão esquerdo ou do meio) leva o vídeo para qualquer lado, com ou sem
     zoom; 0 ou o selo voltam ao tamanho e lugar normais ----- */
  const onStageBg = t => t === video || t === stage || t === fake || !!t.closest('.sub-layer');
  stage.addEventListener('wheel', e => {
    if (!hasMedia() || !onStageBg(e.target)) return;
    e.preventDefault();
    const b = stage.getBoundingClientRect();
    const dy = e.deltaMode === 1 ? e.deltaY * 40 : e.deltaY;
    setZoom(zoom.z * Math.exp(-dy * 0.0015), e.clientX - b.left, e.clientY - b.top);
  }, { passive: false });
  stage.addEventListener('pointerdown', e => {
    if (!hasMedia() || !onStageBg(e.target) || (e.button !== 0 && e.button !== 1)) return;
    if (e.button === 1) e.preventDefault();
    const x0 = e.clientX, y0 = e.clientY, zx = zoom.x, zy = zoom.y;
    let moved = false;
    const mv = ev2 => {
      const dx = ev2.clientX - x0, dy = ev2.clientY - y0;
      if (!moved && Math.hypot(dx, dy) < 4) return;
      if (!moved) { moved = true; stage.classList.add('panning'); }
      zoom.x = zx + dx; zoom.y = zy + dy; stageKey = '';
    };
    const up = () => {
      window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up);
      stage.classList.remove('panning');
      if (moved) { panMoved = true; setTimeout(() => { panMoved = false; }, 0); }
    };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
  });
  stage.addEventListener('auxclick', e => { if (e.button === 1) e.preventDefault(); });
  zoomBadge.addEventListener('click', e => { e.stopPropagation(); resetZoom(); });

  /* =================== TÍTULO =================== */
  $('#projTitle').addEventListener('change', e => mutate('Renomear projeto', () => { A.proj.info.Title = e.target.value.trim() || 'Sem título'; }));
  $('#projTitle').addEventListener('keydown', e => { if (e.key === 'Enter') e.target.blur(); });

  /* =================== ARQUIVOS =================== */
  let dragDepth = 0;
  window.addEventListener('dragenter', e => { if (e.dataTransfer.types.includes('Files')) { dragDepth++; document.body.classList.add('dragging'); } });
  window.addEventListener('dragleave', () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) document.body.classList.remove('dragging'); });
  window.addEventListener('dragover', e => e.preventDefault());
  window.addEventListener('drop', e => {
    e.preventDefault(); dragDepth = 0; document.body.classList.remove('dragging');
    if ($('#modalRoot').firstChild) return;
    const files = [...e.dataTransfer.files];
    const items = [...e.dataTransfer.items].filter(i => i.kind === 'file');
    const hp = items.map(i => (i.getAsFileSystemHandle ? i.getAsFileSystemHandle().catch(() => null) : Promise.resolve(null)));
    if (files.length) Promise.all(hp).then(handles => handleFiles(files, handles));
  });

  /* =================== DIVISORES =================== */
  function makeSplitter(el, axis, onMove) {
    el.addEventListener('mousedown', e => {
      e.preventDefault();
      el.classList.add('drag');
      document.body.classList.add('resizing', axis === 'x' ? 'rs-col' : 'rs-row');
      const mv = ev2 => { onMove(ev2); stageKey = ''; };
      const up = () => {
        el.classList.remove('drag');
        document.body.classList.remove('resizing', 'rs-col', 'rs-row');
        window.removeEventListener('mousemove', mv); window.removeEventListener('mouseup', up);
        saveSettings();
      };
      window.addEventListener('mousemove', mv); window.addEventListener('mouseup', up);
    });
  }
  const rootStyle = document.documentElement.style;
  function applyLayout() {
    if (settings.topH) rootStyle.setProperty('--top-h', settings.topH + 'px');
    if (settings.editorW) rootStyle.setProperty('--editor-w', settings.editorW + 'px');
    if (settings.tlH) rootStyle.setProperty('--tl-h', settings.tlH + 'px');
  }

  /* =================== PROJETOS / TELA INICIAL =================== */
  function resetEditorView(rec) {
    $('#projTitle').value = A.proj.info.Title || 'Sem título';
    history.replaceState(null, '', '#p=' + A.projectId);
    document.body.classList.remove('home-mode');
    virtual.t = (rec && rec.view && rec.view.time) || 0;
    virtual.playing = false;
    A.pendingTime = (rec && rec.view && rec.view.time) || 0;
    timeline.duration = (rec && rec.media && rec.media.duration) || 0;
    if (rec && rec.view && rec.view.msPerPx) { timeline.msPerPx = rec.view.msPerPx; timeline.viewStart = rec.view.viewStart || 0; timeline._zoomedOnce = true; }
    else { timeline.msPerPx = 10; timeline.viewStart = 0; timeline._zoomedOnce = false; }
    $('#gridFilter').value = '';
    refreshDerived(); renderGrid(); loadEditor(); updateStageState(); updateUndoButtons(); updateReopen();
    gridBody.scrollTop = 0;
    if (A.curId != null) scrollToRow(A.curId);
    timeline.dirty = true; stageKey = '';
    setSaveState(icon('check') + ' Salvo');
  }
  async function createProject({ title } = {}) {
    if (A.projectId) await autosave();
    unloadMedia();
    A.projectId = Store.newId();
    A.rec = { id: A.projectId, created: Date.now() };
    applyProjectData({ proj: S.newProject() });
    if (title) A.proj.info.Title = title;
    resetEditorView(null);
    await autosave();
    return A.projectId;
  }
  async function openProject(id, opts = {}) {
    if (A.projectId && A.projectId !== id) await autosave();
    const rec = await Store.get(id);
    if (!rec) { toast('Projeto não encontrado', 'err'); return showHome(); }
    unloadMedia();
    A.projectId = id; A.rec = rec;
    applyProjectData(rec);
    resetEditorView(rec);
    if (A.proj.events.length && !(rec.view && rec.view.msPerPx)) setTimeout(zoomFit, 50);
    reopenInfo = { handle: false };
    if (rec.media) await tryReattach(opts.gesture);
  }
  async function showHome() {
    if (A.projectId) await autosave();
    pause();
    closePopovers();
    if (A.tap) App.stopTap();
    document.body.classList.add('home-mode');
    history.replaceState(null, '', location.pathname);
    await renderHome();
  }
  let homeList = [];
  async function renderHome() {
    homeList = await Store.list().catch(e => { console.warn(e); return []; });
    drawHome();
  }
  function ago(t) {
    const s = (Date.now() - t) / 1000;
    if (s < 60) return 'agora mesmo';
    if (s < 3600) return `há ${Math.round(s / 60)} min`;
    if (s < 86400) return `há ${Math.round(s / 3600)} h`;
    const d = Math.round(s / 86400);
    return d < 30 ? `há ${d} dia${d > 1 ? 's' : ''}` : new Date(t).toLocaleDateString('pt-BR');
  }
  function fmtDur(ms) {
    if (!ms) return '';
    const s = Math.round(ms / 1000), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60;
    return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0');
  }
  function drawHome() {
    const q = $('#homeSearch').value.trim().toLowerCase();
    const list = homeList.filter(r => !q || ((r.title || '') + ' ' + (r.media ? r.media.name : '')).toLowerCase().includes(q));
    $('#homeCount').textContent = homeList.length ? String(homeList.length) : '';
    $('#homeSearchBox').style.visibility = homeList.length > 4 ? 'visible' : 'hidden';
    $('#projGrid').innerHTML = list.length ? list.map(r => `
      <div class="pcard" data-pid="${esc(r.id)}" tabindex="0" title="Abrir ${esc(r.title || 'Sem título')}">
        <div class="pthumb">${r.thumb ? `<img src="${esc(r.thumb)}" alt="">` : icon(r.media ? 'film' : 'file-text')}
          ${r.media && r.media.duration ? `<span class="pdur">${fmtDur(r.media.duration)}</span>` : ''}
          <button class="icon-btn sm pmenu" data-pmenu="${esc(r.id)}" title="Opções">${icon('more')}</button></div>
        <div class="pinfo"><b>${esc(r.title || 'Sem título')}</b>
          <span>${r.count || 0} ${r.count === 1 ? 'legenda' : 'legendas'} · ${ago(r.updated)}</span></div>
      </div>`).join('') : `<div class="home-empty">${homeList.length ? 'Nenhum projeto com esse nome.' : 'Nenhum projeto ainda.'}</div>`;
  }
  $('#homeSearch').addEventListener('input', drawHome);
  $('#projGrid').addEventListener('click', e => {
    const mb = e.target.closest('[data-pmenu]');
    if (mb) { e.stopPropagation(); return projectMenu(mb.dataset.pmenu, mb); }
    const c = e.target.closest('.pcard');
    if (c) openProject(c.dataset.pid, { gesture: true });
  });
  $('#projGrid').addEventListener('keydown', e => {
    const c = e.target.closest('.pcard');
    if (c && e.key === 'Enter') openProject(c.dataset.pid, { gesture: true });
  });
  function projectMenu(id, btn) {
    const rec = homeList.find(x => x.id === id);
    if (!rec) return;
    const r = btn.getBoundingClientRect();
    popMenu([
      { label: 'Abrir', icon: 'film', run: () => openProject(id, { gesture: true }) },
      { label: 'Renomear', icon: 'type', run: () => renameProject(rec) },
      { label: 'Duplicar', icon: 'copy', run: () => duplicateProject(rec) },
      '-',
      { label: 'Exportar .ass', icon: 'save', run: () => exportAs('ass', rec.proj) },
      { label: 'Exportar .srt', icon: 'download', run: () => exportAs('srt', rec.proj) },
      '-',
      { label: 'Excluir projeto', icon: 'trash', run: () => App.confirm('Excluir projeto?', `“${esc(rec.title || 'Sem título')}” e suas legendas serão apagados deste navegador. O arquivo de vídeo no seu computador não é afetado.`, 'Excluir', async () => {
        await Store.del(id);
        if (A.projectId === id) { A.projectId = null; A.rec = null; }
        await renderHome(); toast('Projeto excluído');
      }, true) },
    ], r.right - 230, r.bottom + 4);
  }
  function renameProject(rec) {
    const m = App.modal({
      title: 'Renomear projeto', ic: 'type',
      body: `<div class="field"><label>Nome</label><input id="rnName" value="${esc(rec.title || '')}" spellcheck="false"></div>`,
      buttons: [{ label: 'Cancelar' }, { label: 'Salvar', cls: 'primary', run: () => {
        const v = m.q('#rnName').value.trim() || 'Sem título';
        rec.title = v; rec.proj.info.Title = v; rec.updated = Date.now();
        Store.put(rec).then(renderHome);
      } }],
    });
    m.q('#rnName').select();
  }
  async function duplicateProject(rec) {
    const copy = JSON.parse(JSON.stringify(rec));
    copy.id = Store.newId(); copy.title = (rec.title || 'Sem título') + ' (cópia)'; copy.proj.info.Title = copy.title;
    copy.created = copy.updated = Date.now();
    await Store.put(copy);
    const h = await Store.getHandle(rec.id);
    if (h) await Store.putHandle(copy.id, h);
    await renderHome();
    toast('Projeto duplicado', 'ok');
  }
  async function homeAction(kind) {
    if (kind === 'blank') return createProject();
    if (kind === 'subs') {
      const f = await pickSubs(); if (!f) return;
      await createProject({ title: f.name.replace(/[.][^.]+$/, '') });
      return importSubsFile(f);
    }
    const m = await pickMedia(); if (!m) return;
    await createProject({ title: m.file.name.replace(/[.][^.]+$/, '') });
    loadMedia(m.file, { handle: m.handle });
    if (kind === 'ai') setTimeout(() => App.transcribeDialog(), 200);
  }
  $$('[data-home]').forEach(b => b.addEventListener('click', () => homeAction(b.dataset.home)));

  // nada de rolar a página para os lados (evita o layout "fugir" ao redimensionar)
  window.addEventListener('scroll', () => { if (window.scrollX || window.scrollY) window.scrollTo(0, 0); });
  // nenhum contêiner do layout pode ser rolado (nem por foco/scrollIntoView)
  const NO_SCROLL = '.workspace, .topbar, .pane, .pane-head, .stage, .video-card, .timeline-card, .grid-card';
  document.addEventListener('scroll', e => {
    let t = e.target;
    if (t === document) t = document.scrollingElement;
    if (!t || !(t === document.documentElement || t === document.body || (t.matches && t.matches(NO_SCROLL)))) return;
    if (t.scrollLeft || t.scrollTop) { t.scrollLeft = 0; t.scrollTop = 0; }
  }, true);
  window.addEventListener('resize', () => { stageKey = ''; timeline.dirty = true; });

  /* =================== EXPOSIÇÃO PARA dialogs.js =================== */
  window.App = {
    A, S, $, $$, esc, clamp, icon, hydrateIcons, toast, popMenu, closePopovers,
    settings, saveSettings, applyTheme, themeSwatchesHTML, accentRowHTML, bindThemeControls,
    mutate, changed, pushUndo, ev, cur, idx, selectedEvents, selectLine, insertEvent,
    getTime, seek, play, pause, isPlaying, playRange, hasMedia, video, timeline, renderer,
    COMMANDS, CMD, KEYMAP, runCmd, exportAs, loadMedia, importSubsFile, zoomFit, renderGrid, refreshDerived, loadEditor, drawRows,
    duration, layoutStage: () => { stageKey = ''; },
    audioState, onAudio: f => { audioWaiters.add(f); return () => audioWaiters.delete(f); }, pickMedia,
    showHome, openProject, createProject, cpsOf,
  };

  /* =================== INÍCIO =================== */
  async function init() {
    hydrateIcons();
    applyLayout();
    window.Themes.apply(settings);
    timeline.readColors();
    applyTlView();
    refreshDerived();
    renderGrid();
    loadEditor();
    updateStageState();
    updateUndoButtons();
    syncToggles();
    requestAnimationFrame(frame);
    await migrateLegacy();
    const m = /#p=([\w-]+)/.exec(location.hash);
    if (m && await Store.get(m[1]).catch(() => null)) openProject(m[1]);
    else showHome();
  }
  window.addEventListener('DOMContentLoaded', init);
  window.addEventListener('beforeunload', () => { if (saveTimer) autosave(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && saveTimer) autosave(); });
})();
