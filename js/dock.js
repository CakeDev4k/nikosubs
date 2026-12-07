/* =========================================================
   dock.js — painéis que se arrastam e se reorganizam
   (no espírito das áreas do Blender / Prime SFX)

   - Arrastar o cabeçalho de um painel: solte na borda de outro painel para
     encaixar ao lado, no meio para trocar os dois de lugar, ou na beira da
     área de trabalho para ocupar aquele lado inteiro.
   - Divisores entre painéis redimensionam; levar um divisor até o fim fecha
     o painel daquele lado.
   - Painéis fechados ficam numa barrinha embaixo: clique para reabrir ou
     arraste para o lugar desejado.
   - Tudo é posicionado em px dentro da área de trabalho, então nada consegue
     "vazar" para o lado quando a janela muda de tamanho.

   Árvore: folha { t:'l', p:'video' } · divisão { t:'s', d:'row'|'col', r, a, b }
   'row' = lado a lado; 'col' = um em cima do outro; r = fração do primeiro.
   ========================================================= */
(function () {
  'use strict';
  const App = window.App;
  const { $, icon, esc, popMenu, closePopovers, toast, clamp } = App;

  const PANELS = {
    video: { label: 'Vídeo', icon: 'film', sel: '.video-card', min: [220, 150] },
    editor: { label: 'Linha atual', icon: 'type', sel: '#editor', min: [300, 200] },
    timeline: { label: 'Linha do tempo', icon: 'wave', sel: '.timeline-card', min: [320, 100] },
    grid: { label: 'Legendas', icon: 'rows', sel: '.grid-card', min: [320, 120] },
  };
  const ORDER = ['video', 'editor', 'timeline', 'grid'];
  const GAP = 10, PAD = 10, HEAD = 28, COLLAPSE = 56, EDGE = 26;

  const DEFAULT = () => ({
    t: 's', d: 'col', r: 0.56,
    a: { t: 's', d: 'row', r: 0.6, a: { t: 'l', p: 'video' }, b: { t: 'l', p: 'editor' } },
    b: { t: 's', d: 'col', r: 0.4, a: { t: 'l', p: 'timeline' }, b: { t: 'l', p: 'grid' } },
  });

  const host = $('#workspace');
  const panes = {};
  let root = null;

  /* ---------------- árvore ---------------- */
  const leaves = (n, out = []) => { if (!n) return out; if (n.t === 'l') out.push(n); else { leaves(n.a, out); leaves(n.b, out); } return out; };
  const leafOf = p => leaves(root).find(l => l.p === p) || null;
  const isOpen = p => !!leafOf(p);
  function parentOf(target, n = root) {
    if (!n || n.t !== 's') return null;
    if (n.a === target || n.b === target) return n;
    return parentOf(target, n.a) || parentOf(target, n.b);
  }
  function replaceNode(oldN, newN) {
    if (root === oldN) { root = newN; return; }
    const par = parentOf(oldN);
    if (!par) return;
    if (par.a === oldN) par.a = newN; else par.b = newN;
  }
  function removeLeaf(leaf) {
    if (root === leaf) { root = null; return; }
    const par = parentOf(leaf);
    if (!par) return;
    replaceNode(par, par.a === leaf ? par.b : par.a);
  }
  /** nova divisão com `fresh` do lado `side` de `other` */
  function splitWith(side, fresh, other, r = 0.5) {
    const first = side === 'left' || side === 'top';
    return { t: 's', d: side === 'left' || side === 'right' ? 'row' : 'col', r: first ? r : 1 - r, a: first ? fresh : other, b: first ? other : fresh };
  }

  function clean(n, seen) {
    if (!n || typeof n !== 'object') return null;
    if (n.t === 'l') { if (!PANELS[n.p] || seen.has(n.p)) return null; seen.add(n.p); return { t: 'l', p: n.p }; }
    if (n.t !== 's') return null;
    const a = clean(n.a, seen), b = clean(n.b, seen);
    if (!a) return b; if (!b) return a;
    return { t: 's', d: n.d === 'row' ? 'row' : 'col', r: clamp(Number(n.r) || 0.5, 0.05, 0.95), a, b };
  }
  const serialize = n => n && (n.t === 'l' ? { t: 'l', p: n.p } : { t: 's', d: n.d, r: Math.round(n.r * 1000) / 1000, a: serialize(n.a), b: serialize(n.b) });
  function save() { App.settings.dock = serialize(root); App.saveSettings(); }

  /* ---------------- painéis (criados uma vez; nunca mudam de pai depois) ---------------- */
  for (const id of ORDER) {
    const P = PANELS[id];
    const card = document.querySelector(P.sel);
    const pane = document.createElement('div');
    pane.className = 'pane';
    pane.dataset.panel = id;
    pane.innerHTML = `<div class="pane-head">
        <div class="pane-grip" title="Arraste para mover este painel">${icon('grip')}${icon(P.icon)}<span>${esc(P.label)}</span></div>
        <span class="grow"></span>
        <button class="icon-btn pane-btn pane-menu" title="Opções do painel">${icon('more')}</button>
        <button class="icon-btn pane-btn pane-close" title="Fechar painel (ou arraste o divisor até o fim)">${icon('x')}</button>
      </div>`;
    host.appendChild(pane);
    pane.appendChild(card);
    panes[id] = pane;
    pane.querySelector('.pane-close').addEventListener('click', () => close(id));
    pane.querySelector('.pane-menu').addEventListener('click', e => { e.stopPropagation(); paneMenu(id, e.currentTarget); });
    pane.querySelector('.pane-head').addEventListener('contextmenu', e => { e.preventDefault(); if (editing) paneMenu(id, null, e.clientX, e.clientY); });
    pane.querySelector('.pane-grip').addEventListener('pointerdown', e => startMove(id, e));
  }
  const preview = document.createElement('div');
  preview.className = 'dock-preview';
  preview.innerHTML = '<span></span>';
  host.appendChild(preview);
  const tray = document.createElement('div');
  tray.className = 'dock-tray';
  host.appendChild(tray);

  /* ---------------- geometria ---------------- */
  function minOf(n, axis) { // axis 0 = largura, 1 = altura
    if (n.t === 'l') return PANELS[n.p].min[axis] + (axis === 1 ? HEAD : 0);
    const a = minOf(n.a, axis), b = minOf(n.b, axis);
    return (n.d === 'row') === (axis === 0) ? a + b + GAP : Math.max(a, b);
  }
  function ratioFor(n, span, want) {
    const axis = n.d === 'row' ? 0 : 1;
    const ma = minOf(n.a, axis), mb = minOf(n.b, axis);
    if (span <= 0) return 0.5;
    if (ma + mb > span) return clamp(ma / (ma + mb), 0.05, 0.95);
    return clamp(want, ma / span, 1 - mb / span);
  }
  function place(el, r) {
    el.style.left = r.x + 'px'; el.style.top = r.y + 'px';
    el.style.width = Math.max(0, r.w) + 'px'; el.style.height = Math.max(0, r.h) + 'px';
  }
  const dividers = new Map(); // nó de divisão -> elemento
  function lay(n, r, used) {
    n.rect = r;
    if (n.t === 'l') {
      const p = panes[n.p];
      p.hidden = false;
      place(p, r);
      p.classList.toggle('slim', r.w < 260);
      return;
    }
    const row = n.d === 'row';
    const span = (row ? r.w : r.h) - GAP;
    n.span = span;
    const sa = Math.round(span * ratioFor(n, span, n.r));
    let ra, rb, rd;
    if (row) {
      ra = { x: r.x, y: r.y, w: sa, h: r.h };
      rd = { x: r.x + sa, y: r.y, w: GAP, h: r.h };
      rb = { x: r.x + sa + GAP, y: r.y, w: span - sa, h: r.h };
    } else {
      ra = { x: r.x, y: r.y, w: r.w, h: sa };
      rd = { x: r.x, y: r.y + sa, w: r.w, h: GAP };
      rb = { x: r.x, y: r.y + sa + GAP, w: r.w, h: span - sa };
    }
    let div = dividers.get(n);
    if (!div) { div = makeDivider(n); dividers.set(n, div); }
    div.className = 'dock-div ' + n.d;
    place(div, rd);
    used.add(n);
    lay(n.a, ra, used);
    lay(n.b, rb, used);
  }
  let lastKey = '';
  function layout() {
    const W = host.clientWidth, H = host.clientHeight;
    if (!W || !H) return;
    const open = new Set(leaves(root).map(l => l.p));
    for (const id of ORDER) if (!open.has(id)) panes[id].hidden = true;
    const used = new Set();
    if (root) lay(root, { x: PAD, y: PAD, w: W - 2 * PAD, h: H - 2 * PAD }, used);
    for (const [n, el] of dividers) if (!used.has(n)) { el.remove(); dividers.delete(n); }
    renderTray(open);
    const key = W + 'x' + H + JSON.stringify(serialize(root));
    if (key !== lastKey) { lastKey = key; App.layoutStage(); App.timeline.dirty = true; }
  }
  new ResizeObserver(layout).observe(host);
  window.addEventListener('resize', layout);

  /* ---------------- divisores ---------------- */
  function makeDivider(n) {
    const div = document.createElement('div');
    div.title = 'Arraste para ajustar o espaço · duplo clique deixa meio a meio · no modo edição, até o fim fecha o painel';
    host.appendChild(div);
    div.addEventListener('pointerdown', e => {
      // ajustar o espaço vale sempre; só fechar o painel arrastando até o fim exige o modo edição
      if (e.button !== 0) return;
      e.preventDefault();
      div.setPointerCapture(e.pointerId);
      div.classList.add('drag');
      const row = n.d === 'row';
      // 'rs-col'/'rs-row', não 'col'/'row': .row já é a classe de layout dos formulários e quebrava a tela toda
      document.body.classList.add('resizing', row ? 'rs-col' : 'rs-row');
      let closing = null;
      const mark = leaf => { for (const id of ORDER) panes[id].classList.toggle('closing', !!leaf && leaf.p === id); };
      const move = ev => {
        const hr = host.getBoundingClientRect();
        const pos = (row ? ev.clientX - hr.left - n.rect.x : ev.clientY - hr.top - n.rect.y) - GAP / 2;
        closing = null;
        if (pos < COLLAPSE && n.a.t === 'l') closing = n.a;
        else if (n.span - pos < COLLAPSE && n.b.t === 'l') closing = n.b;
        if (closing && (leaves(root).length < 2 || !editing)) closing = null;
        n.r = clamp(pos / n.span, 0.02, 0.98);
        n.r = ratioFor(n, n.span, n.r);
        mark(closing);
        layout();
      };
      const up = () => {
        div.classList.remove('drag');
        document.body.classList.remove('resizing', 'rs-col', 'rs-row');
        div.removeEventListener('pointermove', move);
        div.removeEventListener('pointerup', up);
        div.removeEventListener('pointercancel', up);
        mark(null);
        if (closing) close(closing.p);
        else save();
      };
      div.addEventListener('pointermove', move);
      div.addEventListener('pointerup', up);
      div.addEventListener('pointercancel', up);
    });
    div.addEventListener('dblclick', () => { n.r = 0.5; layout(); save(); });
    return div;
  }

  /* ---------------- mover painéis arrastando ---------------- */
  function hitTest(x, y, src) {
    const hr = host.getBoundingClientRect();
    const lx = x - hr.left, ly = y - hr.top;
    if (lx < 0 || ly < 0 || lx > hr.width || ly > hr.height) return null;
    const area = { x: PAD, y: PAD, w: hr.width - 2 * PAD, h: hr.height - 2 * PAD };
    const others = leaves(root).filter(l => l.p !== src);
    // beiradas da área de trabalho: ocupar o lado inteiro
    if (root && others.length) {
      const sides = { left: lx - area.x, right: area.x + area.w - lx, top: ly - area.y, bottom: area.y + area.h - ly };
      const side = Object.keys(sides).reduce((a, b) => (sides[a] < sides[b] ? a : b));
      if (sides[side] < EDGE) return { kind: 'root', side, rect: sideRect(area, side, 0.3) };
    }
    for (const leaf of leaves(root)) {
      const r = leaf.rect;
      if (!r || lx < r.x || lx > r.x + r.w || ly < r.y || ly > r.y + r.h) continue;
      if (leaf.p === src) return null;
      const fx = (lx - r.x) / r.w, fy = (ly - r.y) / r.h;
      if (fx > 0.3 && fx < 0.7 && fy > 0.3 && fy < 0.7) return { kind: 'swap', leaf, rect: r };
      const d = { left: fx, right: 1 - fx, top: fy, bottom: 1 - fy };
      const side = Object.keys(d).reduce((a, b) => (d[a] < d[b] ? a : b));
      return { kind: 'edge', leaf, side, rect: sideRect(r, side, 0.5) };
    }
    if (!root) return { kind: 'root', side: 'left', rect: area };
    return null;
  }
  function sideRect(r, side, f) {
    if (side === 'left') return { x: r.x, y: r.y, w: r.w * f, h: r.h };
    if (side === 'right') return { x: r.x + r.w * (1 - f), y: r.y, w: r.w * f, h: r.h };
    if (side === 'top') return { x: r.x, y: r.y, w: r.w, h: r.h * f };
    return { x: r.x, y: r.y + r.h * (1 - f), w: r.w, h: r.h * f };
  }
  const SIDE_TXT = { left: 'à esquerda', right: 'à direita', top: 'em cima', bottom: 'embaixo' };
  function showPreview(t, src) {
    if (!t) { preview.style.display = 'none'; return; }
    preview.style.display = 'grid';
    place(preview, t.rect);
    preview.firstChild.textContent = t.kind === 'swap'
      ? (isOpen(src) ? `Trocar com ${PANELS[t.leaf.p].label}` : `Colocar no lugar de ${PANELS[t.leaf.p].label}`)
      : t.kind === 'root' ? `Ocupar o lado inteiro ${SIDE_TXT[t.side]}` : `Encaixar ${SIDE_TXT[t.side]}`;
  }
  function drop(src, t) {
    const srcLeaf = leafOf(src);
    if (t.kind === 'swap') {
      if (srcLeaf) srcLeaf.p = t.leaf.p;
      t.leaf.p = src;
    } else {
      const fresh = srcLeaf || { t: 'l', p: src };
      if (srcLeaf) removeLeaf(srcLeaf);
      if (t.kind === 'root') root = root ? splitWith(t.side, fresh, root, 0.3) : fresh;
      else replaceNode(t.leaf, splitWith(t.side, fresh, t.leaf, 0.5));
    }
    layout(); save();
  }
  function startMove(src, e, fromTray) {
    if (e.button !== 0 || !editing) return;
    if (!fromTray && e.target.closest('button')) return;
    e.preventDefault();
    const sx = e.clientX, sy = e.clientY;
    let active = false, target = null, ghost = null;
    const move = ev => {
      if (!active) {
        if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 6) return;
        active = true;
        closePopovers();
        const sel = window.getSelection && window.getSelection();
        if (sel) sel.removeAllRanges();
        document.body.classList.add('dock-moving');
        if (panes[src] && isOpen(src)) panes[src].classList.add('moving');
        ghost = document.createElement('div');
        ghost.className = 'dock-ghost';
        ghost.innerHTML = icon(PANELS[src].icon) + esc(PANELS[src].label);
        document.body.appendChild(ghost);
      }
      ghost.style.left = ev.clientX + 14 + 'px';
      ghost.style.top = ev.clientY + 12 + 'px';
      target = hitTest(ev.clientX, ev.clientY, src);
      showPreview(target, src);
    };
    const end = commit => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('keydown', onKey, true);
      document.body.classList.remove('dock-moving');
      panes[src].classList.remove('moving');
      showPreview(null);
      if (ghost) ghost.remove();
      if (commit && active && target) drop(src, target);
      else if (commit && !active && fromTray) open(src);
    };
    const onUp = () => end(true);
    const onKey = ev => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); end(false); } };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('keydown', onKey, true);
  }

  /* ---------------- abrir / fechar / trocar ---------------- */
  function close(id) {
    const leaf = leafOf(id);
    if (!leaf) return;
    if (leaves(root).length < 2) { toast('Pelo menos um painel precisa ficar aberto', 'warn'); return; }
    removeLeaf(leaf);
    layout(); save();
    toast(`Painel “${PANELS[id].label}” fechado. Reabra pela barrinha embaixo ou pelo menu Ver.`, 'info', 3500);
  }
  const HOME_SIDE = { video: 'left', editor: 'right', timeline: 'bottom', grid: 'bottom' };
  function open(id, near) {
    if (isOpen(id)) { flash(id); return; }
    const fresh = { t: 'l', p: id };
    if (!root) root = fresh;
    else if (near && near.rect) replaceNode(near, splitWith(near.rect.w >= near.rect.h ? 'right' : 'bottom', fresh, near, 0.5));
    else root = splitWith(HOME_SIDE[id], fresh, root, id === 'grid' ? 0.4 : 0.35);
    layout(); save(); flash(id);
  }
  function toggle(id) { if (isOpen(id)) close(id); else open(id); }
  function flash(id) {
    const p = panes[id];
    p.classList.remove('flash'); void p.offsetWidth; p.classList.add('flash');
    setTimeout(() => p.classList.remove('flash'), 700);
  }
  function reset() { root = DEFAULT(); layout(); save(); toast('Layout dos painéis restaurado'); }

  function paneMenu(id, anchor, x, y) {
    const leaf = leafOf(id);
    if (!leaf) return;
    const items = [{ title: 'Mostrar neste lugar' }];
    for (const other of ORDER) {
      if (other === id) continue;
      const P = PANELS[other];
      items.push({
        label: isOpen(other) ? `${P.label} (trocar de lugar)` : P.label, icon: P.icon,
        run: () => { const ol = leafOf(other); if (ol) ol.p = id; leaf.p = other; layout(); save(); },
      });
    }
    const closed = ORDER.filter(p => !isOpen(p));
    if (closed.length) {
      items.push('-', { title: 'Abrir ao lado' });
      for (const p of closed) items.push({ label: PANELS[p].label, icon: PANELS[p].icon, run: () => open(p, leaf) });
    }
    items.push('-',
      { label: 'Fechar este painel', icon: 'x', disabled: leaves(root).length < 2, run: () => close(id) },
      { label: 'Restaurar layout padrão', icon: 'layout', run: reset });
    if (anchor) { const r = anchor.getBoundingClientRect(); popMenu(items, r.right - 220, r.bottom + 4); }
    else popMenu(items, x, y);
  }

  /* ---------------- barrinha de painéis fechados ---------------- */
  let trayKey = null;
  function renderTray(openSet) {
    const closed = ORDER.filter(p => !openSet.has(p));
    const key = closed.join(',');
    if (key === trayKey) return;
    trayKey = key;
    tray.hidden = !closed.length;
    tray.innerHTML = closed.length ? `<span class="dock-tray-label">${icon('layout')} Painéis fechados</span>` +
      closed.map(p => `<div class="dock-chip" role="button" tabindex="0" data-p="${p}" title="Clique para reabrir · arraste para escolher o lugar">${icon(PANELS[p].icon)}${esc(PANELS[p].label)}</div>`).join('') : '';
    tray.querySelectorAll('.dock-chip').forEach(b => {
      b.addEventListener('pointerdown', e => startMove(b.dataset.p, e, true));
      b.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(b.dataset.p); } });
    });
  }

  /* ---------------- modo edição ----------------
     desligado: o layout fica travado (sem arrastar, redimensionar nem fechar painéis);
     ligado: tudo isso fica liberado, e o resto do app continua funcionando normalmente */
  let editing = !!App.settings.dockEdit;
  function setEdit(on) {
    editing = !!on;
    document.body.classList.toggle('dock-edit', editing);
    const b = document.getElementById('btnDockEdit');
    if (b) { b.classList.toggle('on', editing); b.setAttribute('aria-pressed', String(editing)); }
    if (App.settings.dockEdit !== editing) { App.settings.dockEdit = editing; App.saveSettings(); }
    // o cabeçalho aparece/some: vídeo e linha do tempo precisam recalcular o tamanho
    requestAnimationFrame(() => { lastKey = ''; layout(); window.dispatchEvent(new Event('resize')); });
  }
  setEdit(editing);

  /* ---------------- início ---------------- */
  root = clean(App.settings.dock, new Set()) || DEFAULT();
  layout();
  requestAnimationFrame(layout);

  window.Dock = { open, close, toggle, reset, layout, isOpen, setEdit, get editing() { return editing; }, get tree() { return serialize(root); } };
})();
