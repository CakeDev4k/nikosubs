/* =========================================================
   words.js — modo "Palavras" da lista de legendas (estilo Prime Legendas)
   Mostra todas as legendas como palavras soltas, para ajustar a divisão sem digitar:
   - clicar no vão entre duas palavras divide a legenda ali;
   - clicar na costura embaixo de uma legenda junta com a próxima;
   - dois cliques numa palavra corrigem só ela;
   O tempo de cada palavra não existe no projeto (o .ass não guarda), então a divisão
   reparte o tempo pela quantidade de letras — o mesmo critério do "Dividir" comum.
   ========================================================= */
(function () {
  'use strict';
  const App = window.App, S = App.S, A = App.A, $ = App.$, esc = App.esc, icon = App.icon;
  const host = $('#edWords');

  /* ---------- palavras de uma legenda ----------
     As tags ({\i1}, {\fad…}) ficam grudadas na palavra seguinte, para nunca se perderem
     ao dividir ou juntar; \N vira espaço e a quebra é refeita depois. */
  function tokens(text) {
    const raw = String(text || '').replace(/\\N/g, ' ').split(/ +/).filter(Boolean);
    const out = [];
    let pend = '';
    for (const t of raw) {
      if (!S.stripTags(t).trim()) { pend += t; continue; }
      out.push(pend + t); pend = '';
    }
    if (pend) { if (out.length) out[out.length - 1] += pend; else out.push(pend); }
    return out;
  }
  const plainLen = t => S.stripTags(t).length;
  /** quebra em duas linhas, no espaço (fora de tags) mais perto do meio do texto visível */
  function rebreak(text) {
    const max = App.settings.maxLine || 42;
    if (S.stripTags(text).length <= max) return text;
    const total = S.stripTags(text).length / 2;
    let vis = 0, inTag = false, best = -1, bd = Infinity;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (ch === '{') inTag = true;
      else if (ch === '}') { inTag = false; continue; }
      if (inTag) continue;
      if (ch === ' ' && Math.abs(vis - total) < bd) { bd = Math.abs(vis - total); best = i; }
      vis++;
    }
    return best > 0 ? text.slice(0, best) + '\\N' + text.slice(best + 1) : text;
  }
  /** tag de abertura da legenda ({\an8}, {\i1}…), repetida na segunda metade ao dividir */
  const leadTag = text => { const m = /^\{[^}]*\}/.exec(text || ''); return m ? m[0] : ''; };

  /* ---------- ações ---------- */
  function splitAt(e, k, atMs) {
    const tk = tokens(e.text);
    if (k <= 0 || k >= tk.length) return;
    const a = tk.slice(0, k).join(' '), b = tk.slice(k).join(' ');
    const at = atMs != null ? atMs : Math.round(e.start + (e.end - e.start) * plainLen(a) / Math.max(1, plainLen(a) + plainLen(b)));
    if (at <= e.start + 10 || at >= e.end - 10) return App.toast('Não dá para dividir tão perto da borda da legenda', 'warn');
    const lead = leadTag(e.text);
    App.mutate('Dividir legenda', () => {
      const e2 = S.newEvent(Object.assign({}, e, { id: undefined, start: at, text: rebreak((lead && !b.startsWith(lead) ? lead : '') + b) }));
      e.end = at; e.text = rebreak(a);
      A.proj.events.splice(App.idx(e.id) + 1, 0, e2);
      A.curId = e2.id; A.sel = new Set([e2.id]);
    });
  }
  function joinNext(e) {
    const n = A.proj.events[App.idx(e.id) + 1];
    if (!n) return;
    App.mutate('Juntar legendas', () => {
      e.text = rebreak(tokens(e.text).concat(tokens(n.text)).join(' '));
      e.start = Math.min(e.start, n.start); e.end = Math.max(e.end, n.end);
      A.proj.events.splice(App.idx(n.id), 1);
      A.curId = e.id; A.sel = new Set([e.id]);
    });
  }
  function editWord(e, k, span) {
    const tk = tokens(e.text);
    const tagPart = tk[k].replace(/^((?:\{[^}]*\})*).*$/, '$1'); // tags que vinham antes da palavra
    const before = S.stripTags(tk[k]);
    const inp = document.createElement('input');
    inp.className = 'w-edit'; inp.value = before; inp.spellcheck = true;
    inp.style.width = Math.max(4, before.length + 2) + 'ch';
    span.replaceWith(inp); inp.focus(); inp.select();
    let done = false;
    const finish = ok => {
      if (done) return; done = true;
      const v = inp.value.trim();
      if (!ok || v === before) { lastKey = ''; return refresh(); }
      App.mutate('Corrigir palavra', () => {
        if (v) tk[k] = tagPart + v; else tk.splice(k, 1);
        if (tk.length) e.text = rebreak(tk.join(' '));
        else A.proj.events.splice(App.idx(e.id), 1);
      });
    };
    inp.addEventListener('blur', () => finish(true));
    inp.addEventListener('keydown', ev => { ev.stopPropagation(); if (ev.key === 'Enter') finish(true); else if (ev.key === 'Escape') finish(false); });
  }
  /* ---------- desenho ---------- */
  function fmtT(ms) { const s = ms / 1000, m = Math.floor(s / 60); return m + ':' + (s % 60).toFixed(1).padStart(4, '0'); }

  host.innerHTML = `
    <div class="w-list" id="wList" tabindex="0"></div>`;
  const list = host.querySelector('#wList'), filter = $('#gridFilter');

  // redesenhar a lista inteira a cada clique mataria o duplo clique numa palavra:
  // se só a seleção mudou, troca as classes e pronto
  let lastKey = '';
  function refresh() {
    if (host.hidden) return;
    const key = (App.settings.textView || 'styled') + '|' + filter.value + '|' + A.proj.events.map(e => e.id + ':' + e.start + ':' + e.text + ':' + e.style + ':' + (e.comment ? 1 : 0)).join('|') + '|' + A.proj.styles.map(s => s.name + s.primary).join();
    if (key !== lastKey) return render(key);
    list.querySelectorAll('.w-row').forEach(r => { const id = Number(r.dataset.id); r.classList.toggle('sel', A.sel.has(id)); r.classList.toggle('cur', id === A.curId); });
  }
  function render(key) {
    if (host.hidden) return;
    lastKey = key || '';
    // usa o filtro da barra do painel (A.view já vem filtrada)
    const evs = A.proj.events, q = A.view.length !== evs.length;
    const top = list.scrollTop;
    let html = '';
    A.view.forEach(e => {
      const i = App.idx(e.id);
      const tk = tokens(e.text);
      const tags = [];
      if (e.style && e.style !== 'Default') tags.unshift(e.style);
      const mode = App.settings.textView || 'styled', st = RichText.fresh();
      // a palavra pode ter tags no meio ou no fim ("{\b1}Quem{\b0}"): aplica na ordem
      const word = w => w.split(/(\{[^}]*\})/).map(p => {
        if (!p) return '';
        if (p[0] === '{') {
          if (mode === 'styled') RichText.applyTags(st, p);
          return mode === 'tags' ? `<span class="tag">${esc(p)}</span>` : '';
        }
        const txt = esc(S.stripTags(p)), css = mode === 'styled' ? RichText.styleOf(st) : '';
        return css ? `<span style="${css}">${txt}</span>` : txt;
      }).join('');
      html += `<div class="w-row${A.sel.has(e.id) ? ' sel' : ''}${e.id === A.curId ? ' cur' : ''}${e.comment ? ' com' : ''}" data-id="${e.id}">
        <time>${fmtT(e.start)}</time>
        <div class="w-words">${tk.map((w, k) => (k ? `<span class="w-gap" data-k="${k}" title="Dividir aqui"></span>` : '') + `<span class="w" data-k="${k}">${word(w)}</span>`).join('') || '<span class="w-empty">(vazia)</span>'}</div>
        ${tags.length ? `<small>${esc(tags.join(', '))}</small>` : ''}
        ${!q && i + 1 < evs.length ? '<span class="w-seam" title="Juntar com a próxima"></span>' : ''}
      </div>`;
    });
    list.innerHTML = html || `<div class="w-none">${evs.length ? 'Nada encontrado.' : 'As legendas aparecem aqui.'}</div>`;
    list.scrollTop = top;
    markNow(true);
  }
  // linha que está tocando agora (marca sem redesenhar a lista)
  let nowId = null;
  function markNow(force) {
    if (host.hidden) return;
    const t = App.getTime();
    const e = A.proj.events.find(x => !x.comment && x.start <= t && x.end > t);
    const id = e ? e.id : null;
    if (id === nowId && !force) return;
    nowId = id;
    list.querySelectorAll('.w-row.now').forEach(r => r.classList.remove('now'));
    if (id != null) { const r = list.querySelector(`.w-row[data-id="${id}"]`); if (r) { r.classList.add('now'); if (App.isPlaying()) r.scrollIntoView({ block: 'nearest' }); } }
  }
  setInterval(markNow, 150);

  list.addEventListener('click', e => {
    const row = e.target.closest('.w-row');
    if (!row) return;
    const ev = App.ev(Number(row.dataset.id));
    if (!ev) return;
    if (e.target.classList.contains('w-gap')) return splitAt(ev, Number(e.target.dataset.k));
    if (e.target.classList.contains('w-seam')) return joinNext(ev);
    if (e.target.tagName === 'INPUT') return;
    App.selectLine(ev.id, e);
  });
  list.addEventListener('dblclick', e => {
    const w = e.target.closest('.w');
    if (!w) return;
    const ev = App.ev(Number(w.closest('.w-row').dataset.id));
    if (ev) editWord(ev, Number(w.dataset.k), w);
  });
  /* ---------- liga/desliga junto com o modo da lista ---------- */
  function setVisible(on) {
    const was = !host.hidden;
    host.hidden = !on;
    if (on && !was) { lastKey = ''; refresh(); const r = list.querySelector('.w-row.cur'); if (r) r.scrollIntoView({ block: 'center' }); }
  }

  window.WordsView = { refresh, setVisible, tokens, splitAt, joinNext };
})();
