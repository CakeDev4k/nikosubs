/* =========================================================
   dialogs.js — janelas: confirmar, localizar, deslocar, estilos,
   configurações, IA, roteiro/toque, paleta de comandos
   ========================================================= */
(function () {
  'use strict';
  const App = window.App;
  const { A, S, $, $$, esc, icon, toast } = App;

  /* =================== MODAL GENÉRICO =================== */
  function modal({ title, ic, body, cls = '', buttons = [], floating = false, onClose, tabs }) {
    const back = document.createElement('div');
    back.className = 'modal-back' + (floating ? ' floating' : '');
    back.innerHTML = `<div class="modal ${cls}" role="dialog" aria-label="${esc(title)}">
      <div class="modal-head"><h2>${ic ? icon(ic) : ''}${esc(title)}</h2><button class="icon-btn sm" data-x title="Fechar (Esc)">${icon('x')}</button></div>
      ${tabs || ''}
      <div class="modal-body"></div>
      ${buttons.length ? '<div class="modal-foot"></div>' : ''}
    </div>`;
    const m = back.firstElementChild;
    const bodyEl = m.querySelector('.modal-body');
    if (typeof body === 'string') bodyEl.innerHTML = body; else if (body) bodyEl.appendChild(body);
    let closed = false;
    const close = () => {
      if (closed) return; closed = true;
      back.remove();
      window.removeEventListener('keydown', onKey, true);
      onClose && onClose();
    };
    const foot = m.querySelector('.modal-foot');
    const btnEls = buttons.map(b => {
      const el = document.createElement('button');
      el.className = 'btn ' + (b.cls || '');
      el.innerHTML = (b.icon ? icon(b.icon) : '') + esc(b.label);
      el.onclick = () => { const r = b.run ? b.run(close, el) : null; if (!b.keep && r !== false) close(); };
      foot.appendChild(el);
      return el;
    });
    function onKey(e) {
      // um popover dentro da janela (ex.: escolha de fonte) trata o próprio Esc e Enter
      if (e.target && e.target.closest && e.target.closest('[data-keys-own]')) return;
      if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); close(); }
      else if (e.key === 'Enter' && !e.shiftKey && e.target.tagName !== 'TEXTAREA' && e.target.tagName !== 'BUTTON') {
        const prim = buttons.findIndex(b => (b.cls || '').includes('primary'));
        if (prim >= 0 && !btnEls[prim].disabled) { e.preventDefault(); btnEls[prim].click(); }
      }
    }
    window.addEventListener('keydown', onKey, true);
    m.querySelector('[data-x]').onclick = close;
    if (!floating) back.addEventListener('mousedown', e => { if (e.target === back) close(); });
    $('#modalRoot').appendChild(back);
    App.hydrateIcons(m);
    const first = m.querySelector('input:not([type=checkbox]):not([type=color]):not([type=range]), textarea');
    if (first) { first.focus(); setTimeout(() => first.focus(), 30); }
    return { el: m, body: bodyEl, close, q: s => m.querySelector(s), qa: s => Array.from(m.querySelectorAll(s)), buttons: btnEls };
  }
  App.modal = modal;

  App.confirm = (title, html, okLabel, onOk, danger) => modal({
    title, ic: 'info', body: `<p class="note" style="font-size:.95em">${html}</p>`,
    buttons: [{ label: 'Cancelar' }, { label: okLabel || 'OK', cls: danger ? 'danger' : 'primary', run: onOk }],
  });

  /** segmentado: <div class="seg" data-name="x"><button data-v="a">..</button></div> */
  function bindSeg(root, onChange) {
    root.querySelectorAll('.seg').forEach(seg => {
      seg.querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
        seg.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
        seg.dataset.value = b.dataset.v;
        onChange && onChange(seg.dataset.name, b.dataset.v);
      }));
      const on = seg.querySelector('button.on');
      if (on) seg.dataset.value = on.dataset.v;
    });
  }
  const segHTML = (name, opts, val) => `<div class="seg" data-name="${name}">${opts.map(([v, l]) => `<button type="button" data-v="${v}" class="${String(v) === String(val) ? 'on' : ''}">${l}</button>`).join('')}</div>`;

  /* =================== LOCALIZAR E SUBSTITUIR =================== */
  App.findReplace = () => {
    const sel = window.getSelection ? String(window.getSelection()) : '';
    const m = modal({
      title: 'Localizar e substituir', ic: 'search', floating: true,
      body: `<div class="field"><label>Localizar</label><input id="frFind" value="${esc(sel.slice(0, 80))}" spellcheck="false"></div>
        <div class="field"><label>Substituir por</label><input id="frRep" spellcheck="false"></div>
        <div class="row" style="gap:16px">
          <label class="check"><input type="checkbox" id="frCase"> Diferenciar maiúsculas</label>
          <label class="check"><input type="checkbox" id="frRegex"> Expressão regular</label>
          <label class="check"><input type="checkbox" id="frActor"> Buscar também em ator/estilo</label>
        </div>
        <div class="note" id="frStatus">&nbsp;</div>`,
      buttons: [
        { label: 'Substituir todas', run: () => { replaceAll(); return false; }, keep: true },
        { label: 'Substituir', run: () => { replaceOne(); return false; }, keep: true },
        { label: 'Próxima', cls: 'primary', icon: 'chevron-down', run: () => { findNext(); return false; }, keep: true },
      ],
    });
    const q = m.q;
    const status = t => { q('#frStatus').textContent = t; };
    function rx(global = true) {
      const f = q('#frFind').value;
      if (!f) return null;
      try {
        return new RegExp(q('#frRegex').checked ? f : f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), (global ? 'g' : '') + (q('#frCase').checked ? '' : 'i'));
      } catch (e) { status('Expressão inválida'); return null; }
    }
    const fieldOf = e => q('#frActor').checked ? e.text + '\u0000' + e.actor + '\u0000' + e.style : e.text;
    function countAll() {
      const r = rx(); if (!r) return 0;
      return A.proj.events.reduce((n, e) => n + ((e.text.match(r) || []).length), 0);
    }
    function findNext() {
      const r = rx(false); if (!r) return;
      const evs = A.proj.events;
      const start = App.cur() ? App.idx(App.cur().id) : -1;
      for (let k = 1; k <= evs.length; k++) {
        const e = evs[(start + k) % evs.length];
        if (r.test(fieldOf(e))) {
          App.selectLine(e.id);
          status(`Encontrado na linha ${App.idx(e.id) + 1} · ${countAll()} ocorrência(s) no total`);
          return true;
        }
      }
      status('Nada encontrado');
      return false;
    }
    function replaceOne() {
      const r = rx(false); const c = App.cur();
      if (!r) return;
      if (c && r.test(c.text)) {
        const rep = q('#frRep').value;
        App.mutate('Substituir', () => { c.text = c.text.replace(r, rep); });
      }
      findNext();
    }
    function replaceAll() {
      const r = rx(); if (!r) return;
      const rep = q('#frRep').value;
      let n = 0;
      App.mutate('Substituir todas', () => {
        for (const e of A.proj.events) {
          const before = e.text;
          e.text = e.text.replace(r, () => { n++; return rep; });
          if (q('#frRegex').checked && before !== e.text) e.text = before.replace(r, rep);
        }
      });
      status(`${n} substituição(ões) feitas`);
      toast(`${n} substituição(ões)`, n ? 'ok' : '');
    }
  };

  /* =================== DESLOCAR TEMPOS =================== */
  App.shiftDialog = () => {
    const c = App.cur();
    const m = modal({
      title: 'Deslocar tempos', ic: 'clock',
      body: `<div class="row">
          <div class="field"><label>Quanto</label><input id="shAmt" class="time-input" value="0:00:01.00" spellcheck="false"></div>
          <div class="field" style="flex:2"><label>Direção</label>${segHTML('dir', [['1', 'Atrasar (+)'], ['-1', 'Adiantar (−)']], '1')}</div>
        </div>
        <div class="field"><label>Aplicar em</label>${segHTML('scope', [['all', 'Todas as linhas'], ['sel', `Selecionadas (${App.selectedEvents().length})`], ['after', 'Da linha atual em diante']], 'all')}</div>
        <div class="field"><label>Alterar</label>${segHTML('what', [['both', 'Início e fim'], ['start', 'Só início'], ['end', 'Só fim']], 'both')}</div>
        ${c ? `<div class="callout accent">${icon('sparkles', 'sm')} <b>Dica:</b> pare o vídeo onde a fala da linha atual começa e clique em
        <button class="btn sm" id="shFromVideo" style="margin-left:6px">Usar diferença até o vídeo</button></div>` : ''}`,
      buttons: [{ label: 'Cancelar' }, { label: 'Aplicar', cls: 'primary', run: apply }],
    });
    bindSeg(m.el);
    const fv = m.q('#shFromVideo');
    if (fv) fv.onclick = () => {
      const d = Math.round(App.getTime() - c.start);
      m.q('#shAmt').value = S.msToDisplay(Math.abs(d));
      m.q('[data-name=dir] [data-v="' + (d >= 0 ? '1' : '-1') + '"]').click();
    };
    function apply() {
      const amt = S.parseTime(m.q('#shAmt').value);
      if (isNaN(amt)) { m.q('#shAmt').classList.add('bad'); return false; }
      const d = amt * Number(m.q('[data-name=dir]').dataset.value);
      const scope = m.q('[data-name=scope]').dataset.value, what = m.q('[data-name=what]').dataset.value;
      let list = A.proj.events;
      if (scope === 'sel') list = App.selectedEvents();
      else if (scope === 'after' && c) list = A.proj.events.slice(App.idx(c.id));
      App.mutate('Deslocar tempos', () => list.forEach(e => {
        if (what !== 'end') e.start = Math.max(0, e.start + d);
        if (what !== 'start') e.end = Math.max(e.start, e.end + d);
      }));
      toast(`${list.length} linha(s) deslocadas em ${(d / 1000).toFixed(2)} s`, 'ok');
    }
  };

  /* =================== ESTILOS =================== */
  // Lista usada só quando o servidor não consegue ler as fontes do computador.
  const FALLBACK_FONTS = ['Arial', 'Arial Black', 'Verdana', 'Tahoma', 'Trebuchet MS', 'Segoe UI', 'Calibri', 'Georgia', 'Times New Roman', 'Impact', 'Comic Sans MS', 'Courier New'];

  /** fontes instaladas, pedidas ao servidor uma vez por sessão da página */
  let fontsP = null;
  App.installedFonts = () => {
    if (!fontsP) fontsP = fetch('/api/fonts', { headers: { 'X-Lumina': '1' }, cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(l => (Array.isArray(l) && l.length ? { list: l, real: true } : { list: FALLBACK_FONTS, real: false }))
      .catch(() => ({ list: FALLBACK_FONTS, real: false }));
    return fontsP;
  };

  // Tamanhos em fração da altura do vídeo (PlayResY): o mesmo modelo serve para 720p e 4K.
  // fs = tamanho da fonte, ow = contorno, sh = sombra, mv = margem vertical.
  // Cores no formato ASS &HAABBGGRR (AA = transparência, 00 = opaco; azul antes do vermelho).
  const PRESETS = [
    { name: 'Streaming', desc: 'Branca, contorno fino. O padrão dos serviços de vídeo.', s: { fontname: 'Arial', fs: 0.048, ow: 0.0028, sh: 0, primary: '&H00FFFFFF', outline: '&H00000000', back: '&H00000000' } },
    { name: 'Sombra suave', desc: 'Sem contorno duro, só uma sombra discreta.', s: { fontname: 'Segoe UI', fs: 0.046, ow: 0.001, sh: 0.0025, primary: '&H00FFFFFF', outline: '&H60000000', back: '&H60000000' } },
    { name: 'DVD clássica', desc: 'Negrito com contorno grosso e sombra.', s: { fontname: 'Tahoma', fs: 0.05, bold: true, ow: 0.004, sh: 0.002, primary: '&H00FFFFFF', outline: '&H00000000', back: '&H80000000' } },
    { name: 'Amarela', desc: 'Amarelo de fansub antigo, lê bem em cena clara.', s: { fontname: 'Verdana', fs: 0.05, bold: true, ow: 0.003, sh: 0.001, primary: '&H0000E6FF', outline: '&H00000000', back: '&H80000000' } },
    { name: 'Anime', desc: 'Arredondada, contorno azul-marinho.', s: { fontname: 'Trebuchet MS', fs: 0.06, bold: true, ow: 0.0035, sh: 0.0015, primary: '&H00FFFFFF', outline: '&H004A2A1A', back: '&H80000000' } },
    { name: 'Cinema', desc: 'Serifada, tom quente, elegante.', s: { fontname: 'Georgia', fs: 0.05, ow: 0.0015, sh: 0.002, primary: '&H00E8F0F5', outline: '&H00000000', back: '&H90000000' } },
    { name: 'Contorno grosso', desc: 'Para vídeos curtos e gameplay.', s: { fontname: 'Arial Black', fs: 0.055, ow: 0.006, sh: 0.003, primary: '&H00FFFFFF', outline: '&H00000000', back: '&H00000000' } },
    { name: 'Caixa', desc: 'Texto sobre faixa translúcida.', s: { fontname: 'Arial', fs: 0.045, ow: 0.008, sh: 0, borderStyle: 3, primary: '&H00FFFFFF', outline: '&H60000000', back: '&H60000000' } },
    { name: 'Caixa preta', desc: 'Faixa preta sólida, máxima leitura.', s: { fontname: 'Arial', fs: 0.045, bold: true, ow: 0.008, sh: 0, borderStyle: 3, primary: '&H00FFFFFF', outline: '&H00000000', back: '&H00000000' } },
    { name: 'Etiqueta amarela', desc: 'Texto preto em caixa amarela.', s: { fontname: 'Arial', fs: 0.045, bold: true, ow: 0.008, sh: 0, borderStyle: 3, primary: '&H00000000', outline: '&H0000E6FF', back: '&H0000E6FF' } },
    { name: 'Itálico', desc: 'Pensamentos, falas fora de cena, rádio.', s: { fontname: 'Arial', fs: 0.048, italic: true, ow: 0.0028, sh: 0, primary: '&H00FFFFFF', outline: '&H00000000', back: '&H00000000' } },
    { name: 'Letra de música', desc: 'Itálico azul-claro para canções.', s: { fontname: 'Trebuchet MS', fs: 0.048, italic: true, ow: 0.003, sh: 0.001, primary: '&H00FFDCA8', outline: '&H004A2A1A', back: '&H80000000' } },
    { name: 'Título no topo', desc: 'Grande, em cima da tela.', s: { fontname: 'Arial Black', fs: 0.07, ow: 0.004, sh: 0.002, alignment: 8, mv: 0.05, primary: '&H00FFFFFF', outline: '&H00000000', back: '&H80000000' } },
    { name: 'Nota de tradução', desc: 'Pequena, amarela, no topo.', s: { fontname: 'Arial', fs: 0.034, italic: true, ow: 0.002, sh: 0, alignment: 8, mv: 0.03, primary: '&H00A0F3FF', outline: '&H00000000', back: '&H00000000' } },
    { name: 'Neon azul', desc: 'Contorno ciano com brilho.', s: { fontname: 'Segoe UI', fs: 0.05, bold: true, ow: 0.003, sh: 0.002, primary: '&H00FFFFFF', outline: '&H00FFFF00', back: '&H40FFFF00' } },
    { name: 'Neon rosa', desc: 'Contorno magenta com brilho.', s: { fontname: 'Segoe UI', fs: 0.05, bold: true, ow: 0.003, sh: 0.002, primary: '&H00FFFFFF', outline: '&H00FF00FF', back: '&H40FF00FF' } },
    { name: 'Minimalista', desc: 'Só sombra, sem contorno.', s: { fontname: 'Segoe UI Semibold', fs: 0.042, ow: 0, sh: 0.0015, primary: '&H00FFFFFF', outline: '&H00000000', back: '&H40000000' } },
    { name: 'Máquina de escrever', desc: 'Monoespaçada, para letreiros e datas.', s: { fontname: 'Courier New', fs: 0.045, bold: true, ow: 0.0025, sh: 0, primary: '&H00FFFFFF', outline: '&H00000000', back: '&H00000000' } },
  ];

  // Fundos da prévia: cor sólida, para a legenda ser julgada contra o que ela vai enfrentar
  // (cena escura, média, clara) e não contra um degradê que esconde o contraste.
  const PREVIEW_BG = [['#121519', 'Fundo escuro'], ['#6b7580', 'Fundo cinza'], ['#e4e7ea', 'Fundo claro']];
  const ALIGN_NAME = { 7: 'Em cima, à esquerda', 8: 'Em cima, no centro', 9: 'Em cima, à direita', 4: 'No meio, à esquerda', 5: 'No centro da tela', 6: 'No meio, à direita', 1: 'Embaixo, à esquerda', 2: 'Embaixo, no centro', 3: 'Embaixo, à direita' };

  /** uma amostra da legenda em CSS, no tamanho `px`, com contorno e sombra na mesma proporção */
  function styleSampleHTML(s, px, text) {
    const k = px / Math.max(1, s.fontsize);
    const c1 = S.assColorToRgba(s.primary), c3 = S.assColorToRgba(s.outline), c4 = S.assColorToRgba(s.back);
    const box = s.borderStyle === 3;
    const css = [
      `font-family:"${String(s.fontname).replace(/["\\<>]/g, '')}",Arial,sans-serif`, `font-size:${px}px`,
      `font-weight:${s.bold ? 700 : 400}`, `font-style:${s.italic ? 'italic' : 'normal'}`, `color:${S.rgbaCss(c1)}`,
    ];
    const deco = [s.underline && 'underline', s.strike && 'line-through'].filter(Boolean).join(' ');
    if (deco) css.push(`text-decoration:${deco}`);
    if (s.spacing) css.push(`letter-spacing:${(s.spacing * k).toFixed(2)}px`);
    if (box) css.push(`background:${S.rgbaCss(c3)};padding:1px ${Math.max(2, s.outlineW * k).toFixed(1)}px;border-radius:2px`);
    else {
      if (s.outlineW > 0) css.push(`-webkit-text-stroke:${Math.max(0.8, s.outlineW * 2 * k).toFixed(2)}px ${S.rgbaCss(c3)}`);
      if (s.shadow > 0) { const d = Math.max(1, s.shadow * k).toFixed(1); css.push(`text-shadow:${d}px ${d}px 0 ${S.rgbaCss(c4)}`); }
    }
    if (s.scaleX !== 100 || s.scaleY !== 100) css.push(`display:inline-block;transform:scale(${s.scaleX / 100},${s.scaleY / 100})`);
    return `<span class="st-sample" style='${css.join(';')}'>${esc(text)}</span>`;
  }

  /** popover de escolha de fonte: busca, prévia de cada fonte e lista preguiçosa (são centenas) */
  function openFontPicker(anchor, host, current, usedFonts, onPick) {
    host.querySelector('.font-pop')?.remove();
    const pop = document.createElement('div');
    pop.className = 'popover font-pop';
    pop.dataset.keysOwn = '';
    pop.innerHTML = `<div class="fp-search">${icon('search', 'sm')}<input placeholder="Buscar fonte…" spellcheck="false"><span class="note fp-count"></span></div>
      <div class="fp-sample-row"><span class="note">Prévia:</span><input class="fp-sample-in" value="Legenda Ação 123" spellcheck="false"></div>
      <div class="fp-list"><div class="note" style="padding:14px">Lendo as fontes do computador…</div></div>`;
    host.appendChild(pop);
    const r = anchor.getBoundingClientRect();
    const h = Math.min(440, window.innerHeight - 24);
    const top = r.bottom + 6 + h > window.innerHeight ? Math.max(12, r.top - 6 - h) : r.bottom + 6;
    Object.assign(pop.style, { left: Math.min(r.left, window.innerWidth - 400) + 'px', top: top + 'px', height: h + 'px' });
    const inp = pop.querySelector('.fp-search input'), sampleIn = pop.querySelector('.fp-sample-in');
    const listEl = pop.querySelector('.fp-list');
    let all = [], shown = [], rendered = 0, real = true;
    const close = () => { pop.remove(); document.removeEventListener('mousedown', outside, true); };
    const outside = e => { if (!pop.contains(e.target) && !anchor.contains(e.target)) close(); };
    document.addEventListener('mousedown', outside, true);
    const pick = f => { onPick(f); close(); };
    const row = f => `<button class="fp-row ${f.toLowerCase() === String(current).toLowerCase() ? 'on' : ''}" data-f="${esc(f)}" title="${esc(f)}">
        <span class="fp-name">${esc(f)}</span><span class="fp-prev" style='font-family:"${f.replace(/["\\<>]/g, '')}",system-ui'>${esc(sampleIn.value || f)}</span>${f.toLowerCase() === String(current).toLowerCase() ? icon('check', 'sm') : ''}</button>`;
    function more() {
      const next = shown.slice(rendered, rendered + 60);
      if (!next.length) return;
      listEl.insertAdjacentHTML('beforeend', next.map(row).join(''));
      rendered += next.length;
    }
    function filter() {
      const term = inp.value.trim().toLowerCase();
      const match = f => !term || f.toLowerCase().includes(term);
      const used = usedFonts.filter(match);
      shown = all.filter(match);
      rendered = 0;
      let html = '';
      if (used.length && !term) html += `<div class="fp-group">Usadas neste projeto</div>${used.map(row).join('')}<div class="fp-group">${real ? 'Instaladas no computador' : 'Fontes comuns'} · ${all.length}</div>`;
      if (term && !all.some(f => f.toLowerCase() === term)) html += `<button class="fp-row fp-custom" data-f="${esc(inp.value.trim())}">${icon('plus', 'sm')}<span>Usar “${esc(inp.value.trim())}” mesmo assim</span></button>`;
      listEl.innerHTML = html;
      if (!shown.length && !html) listEl.innerHTML = '<div class="note" style="padding:14px">Nenhuma fonte encontrada</div>';
      more();
      pop.querySelector('.fp-count').textContent = term ? `${shown.length}` : '';
      listEl.scrollTop = 0;
    }
    listEl.addEventListener('scroll', () => { if (listEl.scrollTop + listEl.clientHeight > listEl.scrollHeight - 300) more(); });
    listEl.addEventListener('click', e => { const b = e.target.closest('.fp-row'); if (b) pick(b.dataset.f); });
    inp.addEventListener('input', filter);
    sampleIn.addEventListener('input', () => listEl.querySelectorAll('.fp-row:not(.fp-custom) .fp-prev').forEach(el => { el.textContent = sampleIn.value || el.parentElement.dataset.f; }));
    pop.addEventListener('keydown', e => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); anchor.focus(); }
      else if (e.key === 'Enter' && e.target === inp) {
        e.preventDefault();
        const term = inp.value.trim();
        const exact = all.find(f => f.toLowerCase() === term.toLowerCase());
        if (exact || shown[0] || term) pick(exact || shown[0] || term);
      }
    });
    App.installedFonts().then(res => {
      if (!pop.isConnected) return;
      all = res.list; real = res.real;
      filter();
      // rola até a fonte atual, para quem só quer trocar por uma vizinha
      const idx = all.findIndex(f => f.toLowerCase() === String(current).toLowerCase());
      if (idx > 50) { while (rendered <= idx + 10 && rendered < shown.length) more(); listEl.querySelector('.fp-row.on:last-of-type')?.scrollIntoView({ block: 'center' }); }
    });
    inp.focus();
  }

  App.styleSampleHTML = styleSampleHTML;

  App.stylesDialog = (opts = {}) => {
    const work = JSON.parse(JSON.stringify(A.proj.styles)).map(s => Object.assign(s, { _orig: s.name }));
    let curName = (App.cur() && work.some(s => s.name === App.cur().style)) ? App.cur().style : work[0].name;
    const resX = A.proj.info.PlayResX, resY = A.proj.info.PlayResY;
    let bg = localStorage.getItem('nikosubs.styleBg') || PREVIEW_BG[0][0];
    if (!PREVIEW_BG.some(([c]) => c === bg)) bg = PREVIEW_BG[0][0];
    let createdHere = null; // último estilo criado pela galeria (para o seletor do editor aplicá-lo)
    let installed = null; // Set em minúsculas, para avisar de fonte que não existe neste PC
    const m = modal({
      title: 'Estilos', ic: 'type', cls: 'xwide styles-modal',
      body: `<div class="st-layout" style="--st-bg:${bg}">
        <aside class="st-side">
          <div class="st-side-head"><span>Estilos do projeto</span><span class="st-total"></span></div>
          <button class="btn sm primary st-new" id="stNew">${icon('plus')}Novo estilo</button>
          <div class="st-list" id="stList"></div>
        </aside>
        <section class="st-main" id="stMain"></section>
      </div>`,
      buttons: [{ label: 'Cancelar' }, { label: 'Salvar estilos', cls: 'primary', icon: 'check', run: save }],
    });
    const layoutEl = m.q('.st-layout');
    const back = m.el.parentElement;
    const get = () => work.find(s => s.name === curName);
    const counts = {};
    A.proj.events.forEach(e => { counts[e.style] = (counts[e.style] || 0) + 1; });
    const countOf = s => (s._orig ? counts[s._orig] || 0 : 0);
    const isMissing = f => installed && !installed.has(String(f).toLowerCase());

    App.installedFonts().then(res => {
      if (!res.real) return;
      installed = new Set(res.list.map(f => f.toLowerCase()));
      list();
      const fb = m.q('#stFont'); if (fb) fb.outerHTML = fontBtnHTML(get());
      bindFontBtn();
    });

    /* ---------- lista lateral ---------- */
    function list() {
      m.q('.st-total').textContent = work.length;
      m.q('#stList').innerHTML = work.map(s => {
        const n = countOf(s);
        return `<button class="st-item ${s.name === curName ? 'on' : ''}" data-n="${esc(s.name)}">
          <div class="st-mini">${styleSampleHTML(s, 19, 'Legenda')}</div>
          <div class="st-meta"><span class="st-nm">${esc(s.name)}</span>
            ${isMissing(s.fontname) ? `<span class="st-warn" title="A fonte “${esc(s.fontname)}” não está instalada neste computador">${icon('alert', 'sm')}</span>` : ''}
            <span class="st-ct" title="${n} linha(s) usam este estilo">${n}</span></div>
        </button>`;
      }).join('');
      m.qa('.st-item').forEach(b => b.onclick = () => { curName = b.dataset.n; list(); form(); });
    }
    function refreshCurrentItem() {
      const s = get(), b = m.q(`.st-item.on`);
      if (!s || !b) return list();
      b.querySelector('.st-mini').innerHTML = styleSampleHTML(s, 19, 'Legenda');
    }

    /* ---------- editor ---------- */
    const fontBtnHTML = s => `<button type="button" class="font-btn" id="stFont" title="Escolher fonte">
        <span class="fb-name" style='font-family:"${String(s.fontname).replace(/["\\<>]/g, '')}",Arial'>${esc(s.fontname)}</span>
        ${isMissing(s.fontname) ? `<span class="st-warn" title="Esta fonte não está instalada neste computador — a prévia usa Arial">${icon('alert', 'sm')}</span>` : ''}
        ${icon('caret-down', 'sm')}</button>`;
    function bindFontBtn() {
      const b = m.q('#stFont');
      if (!b) return;
      b.onclick = () => {
        const used = [...new Set(work.map(x => x.fontname))].sort((a, c) => a.localeCompare(c));
        openFontPicker(b, back, get().fontname, used, f => { get().fontname = f; changed(); m.q('#stFont').outerHTML = fontBtnHTML(get()); bindFontBtn(); m.q('#stFont').focus(); list(); });
      };
    }
    function colorRow(key, label, hint) {
      const c = S.assColorToRgba(get()[key]);
      const pct = Math.round(c.a * 100);
      return `<div class="st-color">
        <label class="st-swatch" title="Escolher cor" style="--c:${S.rgbaCss(c)}"><input type="color" data-color="${key}" value="${S.rgbToHex(c)}"></label>
        <div class="st-color-txt"><b>${label}</b><span>${hint}</span></div>
        <input type="range" data-alpha="${key}" min="0" max="100" value="${pct}" title="Opacidade" style="--p:${pct}%">
        <span class="st-pct" data-alpha-lbl="${key}">${pct}%</span></div>`;
    }
    const numField = (k, label, v, { step = 1, min, unit } = {}) => `<div class="field"><label>${label}</label>
      <div class="st-num"><input data-k="${k}" type="number" step="${step}" ${min != null ? `min="${min}"` : ''} value="${v}">${unit ? `<span>${unit}</span>` : ''}</div></div>`;
    const section = (ic, title, body, cls = '') => `<div class="st-sec ${cls}"><div class="st-sec-head">${icon(ic, 'sm')}<span>${title}</span></div>${body}</div>`;

    let preview = null;
    function form() {
      const s = get();
      if (!s) return;
      const box = s.borderStyle === 3;
      const main = m.q('#stMain');
      main.innerHTML = `
        <div class="st-head">
          <div class="field st-name"><label>Nome do estilo</label><input data-k="name" value="${esc(s.name)}" spellcheck="false"></div>
          <div class="st-head-btns">
            <button class="btn sm" id="stTpl" title="Trocar a aparência deste estilo por um modelo pronto">${icon('wand')}Aplicar modelo</button>
            <button class="icon-btn sm" id="stDup" title="Duplicar estilo">${icon('copy')}</button>
            <button class="icon-btn sm st-danger" id="stDel" title="Excluir estilo">${icon('trash')}</button>
          </div>
        </div>
        <div class="st-preview" id="stPrev">
          <div class="st-bgs">${PREVIEW_BG.map(([c, l]) => `<button class="st-bg ${c === bg ? 'on' : ''}" data-bg="${c}" title="${l}" style="background:${c}"></button>`).join('')}</div>
        </div>
        <div class="st-grid">
          ${section('type', 'Texto', `
            <div class="st-font-row">
              <div class="field" style="flex:1"><label>Fonte</label>${fontBtnHTML(s)}</div>
              <div class="field st-size"><label>Tamanho</label><div class="st-num"><input data-k="fontsize" type="number" min="1" step="1" value="${s.fontsize}"><span>px</span></div></div>
            </div>
            <div class="st-toggles">${[['bold', 'Negrito'], ['italic', 'Itálico'], ['underline', 'Sublinhado'], ['strike', 'Riscado']].map(([k, l]) => `<button type="button" class="st-tog ${s[k] ? 'on' : ''}" data-tog="${k}" title="${l}">${icon(k === 'strike' ? 'strike' : k)}<span>${l}</span></button>`).join('')}</div>`)}
          ${section('palette', 'Cores', `
            ${colorRow('primary', 'Texto', 'Cor das letras')}
            ${colorRow('outline', box ? 'Caixa' : 'Contorno', box ? 'Faixa atrás do texto' : 'Borda em volta das letras')}
            ${colorRow('back', 'Sombra', box ? 'Sombra da caixa' : 'Sombra projetada')}`)}
          ${section('layers', 'Borda e sombra', `
            <div class="seg st-seg" data-name="borderStyle">
              <button type="button" data-v="1" class="${!box ? 'on' : ''}">${icon('outline', 'sm')}Contorno</button>
              <button type="button" data-v="3" class="${box ? 'on' : ''}">${icon('square', 'sm')}Caixa</button>
            </div>
            <div class="st-pair">
              ${numField('outlineW', box ? 'Folga da caixa' : 'Contorno', s.outlineW, { step: 0.5, min: 0, unit: 'px' })}
              ${numField('shadow', 'Sombra', s.shadow, { step: 0.5, min: 0, unit: 'px' })}
            </div>`)}
          ${section('move', 'Posição na tela', `
            <div class="st-pos">
              <div class="st-pos-l">
                <div class="st-screen" title="Clique onde a legenda deve ficar">${[7, 8, 9, 4, 5, 6, 1, 2, 3].map(n => `<button type="button" data-align="${n}" class="${s.alignment === n ? 'on' : ''}" title="${ALIGN_NAME[n]}"><i></i></button>`).join('')}</div>
                <div class="st-pos-name">${ALIGN_NAME[s.alignment] || ''}</div>
              </div>
              <div class="st-pos-side">
                <div class="st-margins">
                  ${numField('marginL', 'Esquerda', s.marginL, { unit: 'px' })}
                  ${numField('marginR', 'Direita', s.marginR, { unit: 'px' })}
                  ${numField('marginV', 'Vertical', s.marginV, { unit: 'px' })}
                </div></div>
            </div>`)}
          <details class="st-sec st-wide st-adv">
            <summary class="st-sec-head">${icon('sliders', 'sm')}<span>Ajustes finos</span><span class="note">escala, espaçamento e rotação</span>${icon('caret-down', 'sm st-caret')}</summary>
            <div class="st-quad">
              ${numField('scaleX', 'Largura', s.scaleX, { unit: '%' })}
              ${numField('scaleY', 'Altura', s.scaleY, { unit: '%' })}
              ${numField('spacing', 'Espaçamento', s.spacing, { step: 0.5, unit: 'px' })}
              ${numField('angle', 'Rotação', s.angle, { unit: '°' })}
            </div>
          </details>
        </div>`;
      if (sessionStorage.getItem('nikosubs.stAdv') === '1') main.querySelector('.st-adv').open = true;
      main.querySelector('.st-adv').addEventListener('toggle', e => sessionStorage.setItem('nikosubs.stAdv', e.target.open ? '1' : '0'));

      main.querySelectorAll('[data-k]').forEach(inp => inp.addEventListener('input', () => {
        const k = inp.dataset.k;
        if (inp.type === 'number') s[k] = Number(inp.value) || 0;
        else if (k === 'name') {
          const nv = inp.value.replace(/,/g, '').trim();
          if (!nv || work.some(o => o !== s && o.name === nv)) { inp.classList.add('bad'); return; }
          inp.classList.remove('bad'); s.name = nv; curName = nv;
          const it = m.q('.st-item.on'); if (it) { it.dataset.n = nv; it.querySelector('.st-nm').textContent = nv; }
          return;
        } else s[k] = inp.value;
        changed();
      }));
      main.querySelectorAll('[data-tog]').forEach(b => b.onclick = () => {
        const k = b.dataset.tog; s[k] = !s[k]; b.classList.toggle('on', s[k]); changed();
      });
      const setColor = key => {
        const hex = main.querySelector(`[data-color=${key}]`).value, rng = main.querySelector(`[data-alpha=${key}]`), a = Number(rng.value) / 100;
        s[key] = S.rgbaToAssColor(Object.assign(S.hexToRgb(hex), { a }));
        rng.style.setProperty('--p', rng.value + '%');
        main.querySelector(`[data-alpha-lbl=${key}]`).textContent = Math.round(a * 100) + '%';
        main.querySelector(`[data-color=${key}]`).parentElement.style.setProperty('--c', S.rgbaCss(S.assColorToRgba(s[key])));
        changed();
      };
      main.querySelectorAll('[data-color]').forEach(i => i.addEventListener('input', () => setColor(i.dataset.color)));
      main.querySelectorAll('[data-alpha]').forEach(i => i.addEventListener('input', () => setColor(i.dataset.alpha)));
      main.querySelectorAll('[data-align]').forEach(b => b.onclick = () => {
        s.alignment = Number(b.dataset.align);
        main.querySelectorAll('[data-align]').forEach(x => x.classList.toggle('on', x === b));
        main.querySelector('.st-pos-name').textContent = ALIGN_NAME[s.alignment];
        changed();
      });
      // trocar contorno ↔ caixa muda o significado dos campos (cor do contorno vira cor da caixa)
      bindSeg(main, (n, v) => { s.borderStyle = Number(v); changed(); form(); });
      main.querySelectorAll('[data-bg]').forEach(b => b.onclick = () => {
        bg = b.dataset.bg; localStorage.setItem('nikosubs.styleBg', bg);
        layoutEl.style.setProperty('--st-bg', bg);
        main.querySelectorAll('[data-bg]').forEach(x => x.classList.toggle('on', x === b));
      });
      main.querySelector('#stTpl').onclick = () => gallery('apply');
      main.querySelector('#stDup').onclick = duplicate;
      main.querySelector('#stDel').onclick = remove;
      bindFontBtn();
      preview = new window.SubRenderer(main.querySelector('#stPrev'));
      drawPreview();
    }
    function changed() { drawPreview(); refreshCurrentItem(); }
    function drawPreview() {
      const host = m.q('#stPrev');
      if (!preview || !host) return;
      const W = host.clientWidth || 600, H = host.clientHeight || 150;
      // mostra a faixa de cima, do meio ou de baixo do vídeo, conforme o alinhamento
      const s = get();
      const h = resY * (W / resX);
      const row = s.alignment >= 7 ? 0 : s.alignment >= 4 ? 1 : 2;
      const y = row === 0 ? 0 : row === 2 ? H - h : (H - h) / 2;
      preview.setRect({ x: 0, y, w: W, h }, resX, resY);
      const fake = { info: A.proj.info, styles: work, events: [{ id: -1, start: 0, end: 1e9, style: s.name, text: 'Exemplo de legenda — Ação & Emoção!\\NSegunda linha do texto', layer: 0, marginL: 0, marginR: 0, marginV: 0 }] };
      preview.invalidate();
      preview.render(fake, 10, true);
    }

    /* ---------- modelos ---------- */
    /** aplica o modelo na escala deste vídeo; nome, margens laterais e cor secundária (karaokê) ficam */
    function applyPreset(s, p) {
      const keep = { name: s.name, _orig: s._orig, marginL: s.marginL, marginR: s.marginR, marginV: s.marginV, secondary: s.secondary, encoding: s.encoding };
      Object.assign(s, S.defaultStyle(s.name), keep, { alignment: 2 });
      for (const [k, v] of Object.entries(p.s)) {
        if (k === 'fs') s.fontsize = Math.round(resY * v);
        else if (k === 'ow') s.outlineW = +(resY * v).toFixed(1);
        else if (k === 'sh') s.shadow = +(resY * v).toFixed(1);
        else if (k === 'mv') s.marginV = Math.round(resY * v);
        else s[k] = v;
      }
      return s;
    }
    function blankStyle(name) {
      const st = S.defaultStyle(name);
      st.fontsize = Math.round(resY * 0.048); st.outlineW = +(resY * 0.0025).toFixed(1); st.marginV = Math.round(resY * 0.035);
      return st;
    }
    const uniqueName = base => { let n = base, i = 1; while (work.some(s => s.name === n)) n = `${base} ${++i}`; return n; };
    function gallery(mode) {
      preview = null;
      const s = get();
      const cards = PRESETS.map((p, i) => {
        const demo = applyPreset(blankStyle('x'), p);
        return `<button class="st-card" data-p="${i}"><div class="st-mini">${styleSampleHTML(demo, 24, 'Legenda')}</div><b>${esc(p.name)}</b><span>${esc(p.desc)}</span></button>`;
      });
      if (mode === 'new') cards.unshift(`<button class="st-card" data-p="-1"><div class="st-mini">${styleSampleHTML(blankStyle('x'), 24, 'Legenda')}</div><b>Em branco</b><span>O estilo padrão, para montar do zero.</span></button>`);
      m.q('#stMain').innerHTML = `
        <div class="st-gal-head">
          <button class="icon-btn sm" id="stBack" title="Voltar">${icon('arrow-left')}</button>
          <div><h3>${mode === 'new' ? 'Novo estilo' : `Aplicar modelo em “${esc(s.name)}”`}</h3>
          <div class="note">${mode === 'new' ? 'Escolha um ponto de partida. Dá para mudar tudo depois.' : 'A aparência é trocada; o nome e as margens laterais continuam.'}</div></div>
        </div>
        <div class="st-gallery">${cards.join('')}</div>`;
      m.q('#stBack').onclick = form;
      m.qa('.st-card').forEach(b => b.onclick = () => {
        const i = Number(b.dataset.p);
        if (mode === 'new') {
          const st = blankStyle(uniqueName(i < 0 ? 'Novo' : PRESETS[i].name));
          if (i >= 0) applyPreset(st, PRESETS[i]);
          work.push(st); curName = st.name; createdHere = st;
        } else applyPreset(get(), PRESETS[i]);
        list(); form();
        m.q('.st-item.on')?.scrollIntoView({ block: 'nearest' });
      });
    }

    function duplicate() {
      const s = get(); let n = s.name + ' (cópia)', i = 1; while (work.some(x => x.name === n)) n = s.name + ` (cópia ${++i})`;
      work.push(Object.assign({}, s, { name: n, _orig: undefined })); curName = n; list(); form();
      m.q('.st-item.on')?.scrollIntoView({ block: 'nearest' });
    }
    function remove() {
      if (work.length <= 1) return toast('É preciso ter pelo menos um estilo', 'warn');
      const s = get(), n = countOf(s);
      work.splice(work.indexOf(s), 1); curName = work[0].name; list(); form();
      if (n) toast(`${n} linha(s) de “${s.name}” vão usar “${work[0].name}” ao salvar`, 'warn');
    }
    m.q('#stNew').onclick = () => gallery('new');

    function save() {
      const renames = {};
      work.forEach(s => { if (s._orig && s._orig !== s.name) renames[s._orig] = s.name; });
      const names = new Set(work.map(s => s.name));
      App.mutate('Editar estilos', () => {
        A.proj.styles = work.map(s => { const c = Object.assign({}, s); delete c._orig; return c; });
        for (const e of A.proj.events) {
          if (renames[e.style]) e.style = renames[e.style];
          else if (!names.has(e.style)) e.style = A.proj.styles[0].name;
        }
      });
      toast('Estilos salvos', 'ok');
      const created = work.find(s => s === createdHere);
      if (created && opts.onCreated) opts.onCreated(created.name);
    }
    list();
    if (opts.startNew) gallery('new'); else form();
  };

  /* =================== CONFIGURAÇÕES =================== */
  App.settingsDialog = (tab = 'aparencia') => {
    if (tab === 'atalhos') tab = 'comandos';
    const st = App.settings;
    const tabs = `<div class="tabs">${[['aparencia', 'Aparência'], ['edicao', 'Edição'], ['projeto', 'Projeto'], ['comandos', 'Comandos']].map(([k, l]) => `<button class="tab ${k === tab ? 'on' : ''}" data-tab="${k}">${l}</button>`).join('')}</div>`;
    const m = modal({ title: 'Configurações', ic: 'settings', cls: 'wide', tabs, body: '', buttons: [{ label: 'Fechar', cls: 'primary' }] });
    const T = window.Themes.THEMES;
    const pages = {
      aparencia: () => `
        <div class="field"><label>Tema</label><div class="theme-cards">${Object.entries(T).map(([k, t]) => `
          <button class="theme-card ${st.theme === k ? 'on' : ''}" data-theme="${k}" style="background:${t.panel}">
            <div class="tc-prev" style="background:${t.bg}">
              <div class="v" style="background:#000"></div>
              <div class="e" style="background:${t.panel2}"><i style="background:${t.accent};width:70%"></i><i style="background:${t.dim};width:90%"></i><i style="background:${t.dim};width:60%"></i></div>
            </div>
            <div class="tc-name" style="color:${t.text}">${t.name}${st.theme === k ? `<span style="color:${t.accent}">●</span>` : ''}</div>
          </button>`).join('')}</div></div>
        <div class="field"><label>Cor de destaque</label><div class="accent-row" style="margin:0">${App.accentRowHTML()}</div></div>
        <div class="row">
          <div class="field"><label>Arredondamento dos cantos</label><input type="range" id="sRadius" min="0" max="22" value="${st.radius}"></div>
          <div class="field"><label>Densidade da lista</label>${segHTML('density', [['compact', 'Compacta'], ['normal', 'Normal'], ['roomy', 'Espaçosa']], st.density)}</div>
          <div class="field"><label>Tamanho do texto</label>${segHTML('fontScale', [['0.9', 'P'], ['1', 'M'], ['1.1', 'G'], ['1.2', 'GG']], st.fontScale)}</div>
        </div>`,
      edicao: () => `
        <div class="row">
          <div class="field"><label>CPS de alerta</label><input type="number" data-s="cpsWarn" value="${st.cpsWarn}"></div>
          <div class="field"><label>CPS máximo</label><input type="number" data-s="cpsMax" value="${st.cpsMax}"></div>
          <div class="field"><label>Caracteres por linha</label><input type="number" data-s="maxLine" value="${st.maxLine}"></div>
        </div>
        <div class="row">
          <div class="field"><label>Duração padrão (ms)</label><input type="number" step="100" data-s="defaultDur" value="${st.defaultDur}"></div>
          <div class="field"><label>Duração mínima (ms)</label><input type="number" step="100" data-s="minDur" value="${st.minDur}"></div>
          <div class="field"><label>Antecipar início em (ms)</label><input type="number" step="10" data-s="leadIn" value="${st.leadIn}"></div>
        </div>
        <div class="field" style="gap:10px">
          <label class="switch"><input type="checkbox" data-b="snap" ${st.snap ? 'checked' : ''}><span></span>Ímã na linha do tempo (encaixar nas bordas das outras legendas)</label>
          <label class="switch"><input type="checkbox" data-b="seekOnSelect" ${st.seekOnSelect ? 'checked' : ''}><span></span>Ao selecionar uma linha, levar o vídeo até ela</label>
          <label class="switch"><input type="checkbox" data-b="nextAfterEnd" ${st.nextAfterEnd ? 'checked' : ''}><span></span>Depois de marcar o fim (O), ir para a próxima linha</label>
          <label class="switch"><input type="checkbox" data-b="showSubs" ${st.showSubs ? 'checked' : ''}><span></span>Mostrar legendas sobre o vídeo</label>
          <label class="switch"><input type="checkbox" data-b="autosave" ${st.autosave ? 'checked' : ''}><span></span>Salvar automaticamente no navegador</label>
        </div>
        <div class="row"><button class="btn sm" id="sResetLayout">Restaurar layout dos painéis</button></div>`,
      projeto: () => `
        <div class="row">
          <div class="field" style="flex:2"><label>Título</label><input id="pTitle" value="${esc(A.proj.info.Title || '')}"></div>
        </div>
        <div class="row">
          <div class="field"><label>Resolução X (PlayResX)</label><input type="number" id="pResX" value="${A.proj.info.PlayResX}"></div>
          <div class="field"><label>Resolução Y (PlayResY)</label><input type="number" id="pResY" value="${A.proj.info.PlayResY}"></div>
          <button class="btn sm" id="pFromVideo" ${App.hasMedia() && App.video.videoWidth ? '' : 'disabled'}>Usar do vídeo</button>
        </div>
        <div class="row">
          <div class="field"><label>Quebra de linha</label><select id="pWrap">
            ${[[0, 'Inteligente (linha de cima maior)'], [3, 'Inteligente (linha de baixo maior)'], [1, 'No fim da linha'], [2, 'Sem quebra automática']].map(([v, l]) => `<option value="${v}" ${Number(A.proj.info.WrapStyle) === v ? 'selected' : ''}>${l}</option>`).join('')}
          </select></div>
          <label class="check" style="padding-bottom:8px"><input type="checkbox" id="pScaled" ${A.proj.info.ScaledBorderAndShadow !== 'no' ? 'checked' : ''}> Escalar contorno e sombra</label>
        </div>
        <div class="callout">A resolução do script define o “tamanho da tela” usado pelas posições e tamanhos de fonte. Normalmente é igual à do vídeo.</div>`,
      comandos: () => `
        <div class="search cmd-search">${icon('search')}<input id="cmdSearch" placeholder="Buscar comando… (ex.: exportar srt, dividir)" spellcheck="false"></div>
        <div class="cmd-list" id="cmdList"></div>
        <div class="field"><label>Outros atalhos</label><table class="kbd-table">
          <tr><td>Lista rápida de comandos</td><td><kbd>Ctrl+K</kbd></td></tr>
          <tr><td>Negrito / itálico / sublinhado (no texto)</td><td><kbd>Ctrl+B</kbd> <kbd>Ctrl+I</kbd> <kbd>Ctrl+U</kbd></td></tr>
          <tr><td>Próxima linha (cria se for a última)</td><td><kbd>Ctrl+Enter</kbd></td></tr>
          <tr><td>Ajustar tempo no campo (±100 ms / ±1 s)</td><td><kbd>↑</kbd> <kbd>↓</kbd> <kbd>Shift</kbd></td></tr>
          <tr><td>Linha do tempo: zoom / mover</td><td><kbd>Ctrl+roda</kbd> <kbd>roda</kbd> <kbd>botão do meio</kbd></td></tr>
          <tr><td>Linha do tempo: ignorar ímã ao arrastar</td><td><kbd>Alt</kbd></td></tr></table></div>`,
    };
    function show(t) {
      tab = t;
      m.qa('.tab').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
      m.body.innerHTML = pages[t]();
      bind(t);
    }
    function bind(t) {
      const b = m.body;
      if (t === 'aparencia') {
        App.bindThemeControls(b, () => show('aparencia'));
        b.querySelector('#sRadius').addEventListener('input', e => { st.radius = Number(e.target.value); App.saveSettings(); App.applyTheme(); });
        bindSeg(b, (n, v) => { st[n] = n === 'fontScale' ? Number(v) : v; App.saveSettings(); App.applyTheme(); App.layoutStage(); });
      } else if (t === 'comandos') {
        const MENU = { arquivo: 'Arquivo', editar: 'Editar', legendas: 'Legendas', tempo: 'Tempo', ver: 'Ver', automacao: 'Automação' };
        const inp = b.querySelector('#cmdSearch'), listEl = b.querySelector('#cmdList');
        const draw = () => {
          const q = norm(inp.value.trim());
          const items = App.COMMANDS.filter(c => c.id && c.id !== 'palette' && (!q || q.split(/\s+/).every(w => norm(c.label + ' ' + (c.menu || '')).includes(w))));
          listEl.innerHTML = items.map(c => `<button class="cmd-row" data-cmd="${esc(c.id)}" title="Executar">${icon(c.icon || 'command')}<span class="cmd-name">${esc(c.label)}</span>${c.menu ? `<span class="cmd-menu">${esc(MENU[c.menu] || c.menu)}</span>` : ''}${c.keys ? `<kbd>${esc(c.keys[0])}</kbd>` : ''}</button>`).join('') || '<div class="note" style="padding:12px">Nenhum comando encontrado</div>';
          listEl.querySelectorAll('[data-cmd]').forEach(r => r.onclick = () => { const c = App.COMMANDS.find(x => x.id === r.dataset.cmd); m.close(); if (c) setTimeout(() => c.run(), 10); });
        };
        inp.addEventListener('input', draw);
        draw();
        setTimeout(() => inp.focus(), 20);
      } else if (t === 'edicao') {
        b.querySelectorAll('[data-s]').forEach(i => i.addEventListener('change', () => { st[i.dataset.s] = Number(i.value) || 0; App.saveSettings(); App.renderGrid(); App.loadEditor(); }));
        b.querySelectorAll('[data-b]').forEach(i => i.addEventListener('change', () => { st[i.dataset.b] = i.checked; App.saveSettings(); }));
        b.querySelector('#sResetLayout').onclick = () => {
          window.Dock.reset();
        };
      } else if (t === 'projeto') {
        const upd = (label, fn) => App.mutate(label, fn, { editor: false });
        b.querySelector('#pTitle').addEventListener('change', e => { upd('Título', () => { A.proj.info.Title = e.target.value; }); $('#projTitle').value = e.target.value; });
        b.querySelector('#pResX').addEventListener('change', e => upd('Resolução', () => { A.proj.info.PlayResX = Math.max(16, Number(e.target.value) || 1920); }));
        b.querySelector('#pResY').addEventListener('change', e => upd('Resolução', () => { A.proj.info.PlayResY = Math.max(16, Number(e.target.value) || 1080); }));
        b.querySelector('#pWrap').addEventListener('change', e => upd('Quebra de linha', () => { A.proj.info.WrapStyle = Number(e.target.value); }));
        b.querySelector('#pScaled').addEventListener('change', e => upd('Escala', () => { A.proj.info.ScaledBorderAndShadow = e.target.checked ? 'yes' : 'no'; }));
        b.querySelector('#pFromVideo').onclick = () => {
          upd('Resolução do vídeo', () => { A.proj.info.PlayResX = App.video.videoWidth; A.proj.info.PlayResY = App.video.videoHeight; });
          show('projeto');
        };
      }
    }
    m.qa('.tab').forEach(b => b.onclick = () => show(b.dataset.tab));
    show(tab);
  };

  /* =================== AJUSTAR TEMPOS (estilo Prime Legendas) =================== */
  App.timingDialog = () => {
    const st = App.settings;
    const T = Object.assign({ som: true, adiantar: 0, segurar: 300, buraco: 250, durMin: 700 }, st.fixTiming || {});
    const sel = App.selectedEvents().length;
    const s = App.audioState();
    const m = modal({
      title: 'Ajustar tempos das trocas', ic: 'timer',
      body: `<p class="note" style="margin-top:0">Deixa a troca de legenda acompanhar a fala: entra quando a boca abre, não fica no silêncio, segura um pouco para dar tempo de ler e não deixa buraquinhos que piscam.</p>
        <label class="check"><input type="checkbox" id="fxSom" ${T.som ? 'checked' : ''} ${s.ready ? '' : 'disabled'}> Encaixar início e fim no som da fala ${s.ready ? '' : '<span class="dim">(precisa do vídeo aberto e do áudio carregado)</span>'}</label>
        <div class="row ai-timing" style="margin-top:12px">
          <div class="field"><label>Adiantar entrada (ms)</label><input type="number" id="fxAdiantar" min="0" max="1000" step="10" value="${T.adiantar}"></div>
          <div class="field"><label>Segurar depois da fala (ms)</label><input type="number" id="fxSegurar" min="0" max="3000" step="50" value="${T.segurar}"></div>
          <div class="field"><label>Tempo mínimo na tela (ms)</label><input type="number" id="fxDurMin" min="0" max="3000" step="50" value="${T.durMin}"></div>
          <div class="field"><label>Emendar buracos menores que (ms)</label><input type="number" id="fxBuraco" min="0" max="2000" step="50" value="${T.buraco}"></div>
        </div>
        <div class="field" style="margin-top:12px"><label>Aplicar em</label>${segHTML('scope', [['all', `Todas as linhas (${A.proj.events.filter(e => !e.comment).length})`], ['sel', `Selecionadas (${sel})`]], sel > 1 ? 'sel' : 'all')}</div>
        <p class="note">Nenhuma legenda passa por cima da seguinte. Dá para desfazer com Ctrl+Z.</p>`,
      buttons: [{ label: 'Cancelar' }, { label: 'Ajustar', cls: 'primary', icon: 'timer', run: apply }],
    });
    let scope = sel > 1 ? 'sel' : 'all';
    bindSeg(m.el, (n, v) => { if (n === 'scope') scope = v; });
    function apply() {
      const num = (id, d) => { const v = Number(m.q(id).value); return isFinite(v) && v >= 0 ? v : d; };
      Object.assign(T, { som: m.q('#fxSom').checked && s.ready, adiantar: num('#fxAdiantar', 0), segurar: num('#fxSegurar', 300), durMin: num('#fxDurMin', 700), buraco: num('#fxBuraco', 250) });
      st.fixTiming = Object.assign({}, T); App.saveSettings();
      const pick = scope === 'sel' ? new Set(App.selectedEvents().map(e => e.id)) : null;
      const list = A.proj.events.filter(e => !e.comment && (!pick || pick.has(e.id))).sort((a, b) => a.start - b.start);
      if (!list.length) { toast('Nenhuma linha para ajustar', 'warn'); return; }
      const res = Timing.ajustarLinhas(list.map(e => ({ start: e.start, end: e.end })), { som: T.som, adiantar: T.adiantar, segurar: T.segurar, buraco: T.buraco, durMin: T.durMin }, T.som && A.audio ? A.audio.pcm : null);
      let changedN = 0;
      App.mutate('Ajustar tempos das trocas', () => {
        list.forEach((e, k) => {
          const r = res[k];
          if (r.start !== e.start || r.end !== e.end) changedN++;
          e.start = r.start; e.end = r.end;
        });
        A.proj.events.sort((a, b) => a.start - b.start);
      });
      toast(changedN ? `${changedN} legenda(s) com o tempo ajustado` : 'Os tempos já estavam bons', 'ok');
    }
  };

  /* =================== GERAR COM IA =================== */
  App.transcribeDialog = () => {
    if (!App.hasMedia()) {
      return modal({
        title: 'Gerar legendas com IA', ic: 'sparkles',
        body: `<div class="callout">Primeiro abra o vídeo ou áudio que você quer legendar. A IA ouve o áudio e cria as legendas com os tempos automaticamente.</div>`,
        buttons: [{ label: 'Cancelar' }, { label: 'Abrir vídeo', cls: 'primary', icon: 'film', run: () => App.runCmd('openMedia') }],
      });
    }
    const st = App.settings;
    const T = window.Transcriber;
    const presetIds = T.MODELS.map(m => m.id);
    // modelos antigos (sem tempo por palavra) viram a versão _timestamped equivalente
    if (st.aiModel && !presetIds.includes(st.aiModel) && presetIds.includes(st.aiModel.replace(/-ONNX$/, '') + '_timestamped')) st.aiModel = st.aiModel.replace(/-ONNX$/, '') + '_timestamped';
    const TM = Object.assign({ pausa: 300, estender: 500, durMin: 700, adiantar: 0, buraco: 0, som: true }, st.aiTiming || {});
    const opts = {
      size: Timing.TAMANHOS[st.aiSize] ? st.aiSize : 'trad',
      model: st.aiModel || 'onnx-community/whisper-base_timestamped', language: st.aiLang || 'pt', task: 'transcribe',
      device: st.aiDevice || 'auto', precision: st.aiPrecision || 'auto',
      mode: A.proj.events.length ? 'append' : 'replace', range: 'all',
    };
    const custom = !presetIds.includes(opts.model);
    const gpu = T.hasGPU();
    const LANGS = [['pt', 'Português'], ['en', 'Inglês'], ['es', 'Espanhol'], ['ja', 'Japonês'], ['ko', 'Coreano'], ['zh', 'Chinês'], ['fr', 'Francês'], ['de', 'Alemão'], ['it', 'Italiano'], ['ru', 'Russo'], ['auto', 'Detectar automaticamente']];
    const totalMs = () => (A.audio ? A.audio.duration * 1000 : App.duration());
    const sizeOf = m => (opts.device === 'wasm' || (opts.device === 'auto' && !gpu) ? m.mb.cpu : m.mb.gpu);
    const mbText = mb => (mb >= 1000 ? (mb / 1000).toFixed(1).replace('.', ',') + ' GB' : mb + ' MB');
    // cartão de modelo: só o nome e o tamanho; o resto (nome técnico, observação) fica no title
    const modelCards = () => T.MODELS.map(md => `<button type="button" class="ai-model ${md.id === opts.model ? 'on' : ''}" data-model="${md.id}" title="Whisper ${esc(md.name)} · ${esc(md.note)}">
        ${md.note === 'Recomendado' ? '<span class="ai-badge">Recomendado</span>' : ''}<b>${md.label}</b><span>${mbText(sizeOf(md))}</span></button>`).join('');
    const SIZE_UI = { trad: 'Até 2 linhas', '5-9': '5–9 palavras', '3-6': '3–6 palavras', '1-4': 'Até 4 palavras', '1-2': 'Até 2 palavras', '1-1': '1 palavra' };
    const chips = (name, items, val, cls = '') => `<div class="seg ai-chips ${cls}" data-name="${name}">${items.map(([v, ic, t, tip]) => `<button type="button" data-v="${v}" class="${String(v) === String(val) ? 'on' : ''}" ${tip ? `title="${tip}"` : ''}>${ic ? icon(ic, 'sm') : ''}<span>${t}</span></button>`).join('')}</div>`;
    const grp = (title, body) => `<section class="ai-grp"><div class="ai-grp-label">${title}</div>${body}</section>`;
    const has = A.proj.events.length;
    const TABS = [['modelo', 'sparkles', 'Modelo e legendas'], ['trecho', 'scissors', 'Trecho'], ['avancado', 'sliders', 'Avançado']];
    const tabsHTML = `<div class="tabs ai-tabs">${TABS.map(([k, ic, l], i) => `<button class="tab ${i ? '' : 'on'}" data-tab="${k}">${icon(ic, 'sm')}<span>${l}</span></button>`).join('')}</div>`;

    const m = modal({
      title: 'Gerar legendas com IA', ic: 'sparkles', cls: 'wide ai-modal', tabs: tabsHTML,
      body: `<div id="aiSetup" class="ai-setup">
        <div id="aiAudio"></div>
        <div class="ai-pane" data-pane="modelo">
          <div class="ai-grp-label">Modelo de IA</div>
          <div class="ai-models" id="aiModels">${modelCards()}</div>
          <div class="ai-scale"><span>Mais rápido</span><i></i><span>Mais preciso</span></div>
          ${gpu ? '' : `<div class="ai-hint warn">${icon('alert', 'sm')}Sem placa de vídeo neste navegador: prefira Rápido ou Equilibrado.</div>`}
          <div class="ai-custom">
            <button type="button" class="ai-link" id="aiCustomBtn" ${custom ? 'hidden' : ''}>${icon('plus', 'sm')}Usar outro modelo</button>
            <input id="aiCustom" ${custom ? '' : 'hidden'} placeholder="autor/nome no Hugging Face, ex.: onnx-community/whisper-small-ita-ONNX" spellcheck="false" value="${custom ? esc(opts.model) : ''}">
          </div>
          <div class="ai-two">
            ${grp('Idioma falado', `<select id="aiLang">${LANGS.map(([v, l]) => `<option value="${v}" ${v === opts.language ? 'selected' : ''}>${l}</option>`).join('')}</select>`)}
            ${grp('Resultado', chips('task', [['transcribe', '', 'Transcrever'], ['translate', '', 'Traduzir para inglês']], 'transcribe', 'two'))}
          </div>
          ${grp('Tamanho de cada legenda', chips('size', Object.keys(Timing.TAMANHOS).map(k => [k, '', SIZE_UI[k] || Timing.TAMANHOS[k].label]), opts.size, 'six'))}
        </div>
        <div class="ai-pane" data-pane="trecho" hidden>
          ${grp('O que legendar', `${chips('range', [['all', 'film', 'Vídeo inteiro'], ['cursor', 'arrow-end', 'Do cursor ao fim'], ['visible', 'eye', 'Parte visível', 'O que aparece agora na linha do tempo'], ['custom', 'scissors', 'Escolher trecho']], 'all', 'four')}
            <div class="ai-range" id="aiRangeBox" style="display:none">
              <div class="field"><label>De</label><div class="input-group"><input id="aiFrom" class="time-input" spellcheck="false"><button class="icon-btn sm" id="aiFromCur" title="Usar posição do vídeo">${icon('arrow-start')}</button></div></div>
              <div class="field"><label>Até</label><div class="input-group"><input id="aiTo" class="time-input" spellcheck="false"><button class="icon-btn sm" id="aiToCur" title="Usar posição do vídeo">${icon('arrow-end')}</button></div></div>
            </div>
            <div class="ai-range-info" id="aiRangeInfo"></div>`)}
          ${has ? grp(`Legendas que já existem (${has})`, chips('mode', [['append', '', 'Manter', 'As novas entram junto com as atuais'], ['range', '', 'Substituir no trecho', 'Apaga só as que estão no trecho escolhido'], ['replace', '', 'Substituir tudo', 'Apaga todas as legendas atuais']], 'append', 'three')) : ''}
        </div>
        <div class="ai-pane" data-pane="avancado" hidden>
          ${grp('Tempo das trocas', `<div class="ai-tm-grid">
              <div class="field"><label title="Silêncio a partir do qual a legenda sempre troca">Pausa que separa</label><div class="st-num"><input type="number" id="tmPausa" min="50" max="3000" step="50" value="${TM.pausa}"><span>ms</span></div></div>
              <div class="field"><label title="Quanto a legenda fica na tela depois que a fala acaba (sem passar da próxima)">Segurar após a fala</label><div class="st-num"><input type="number" id="tmEstender" min="0" max="3000" step="50" value="${TM.estender}"><span>ms</span></div></div>
              <div class="field"><label title="Menos que isso a legenda só pisca">Mínimo na tela</label><div class="st-num"><input type="number" id="tmDurMin" min="0" max="3000" step="50" value="${TM.durMin}"><span>ms</span></div></div>
              <div class="field"><label title="Faz a legenda aparecer um pouco antes da fala">Adiantar entrada</label><div class="st-num"><input type="number" id="tmAdiantar" min="0" max="1000" step="10" value="${TM.adiantar}"><span>ms</span></div></div>
              <div class="field"><label title="Se o espaço até a próxima for menor que isso, a legenda emenda na próxima">Emendar buracos</label><div class="st-num"><input type="number" id="tmBuraco" min="0" max="2000" step="50" value="${TM.buraco}"><span>ms</span></div></div>
            </div>
            <label class="check" title="A legenda não entra antes da boca abrir nem fica no silêncio"><input type="checkbox" id="tmSom" ${TM.som ? 'checked' : ''}> Acertar cada palavra pelo som</label>`)}
          <div class="ai-two">
            ${grp('Processar com', segHTML('device', [['auto', 'Automático'], ['webgpu', 'Placa de vídeo'], ['wasm', 'Processador']], opts.device))}
            ${grp('Precisão do modelo', `<select id="aiPrec">${[['auto', 'Automática'], ['fp32', 'fp32 (máxima, maior)'], ['fp16', 'fp16'], ['q8', 'q8 (menor)'], ['q4', 'q4 (bem menor)']].map(([v, l]) => `<option value="${v}" ${v === opts.precision ? 'selected' : ''}>${l}</option>`).join('')}</select>`)}
          </div>
        </div>
      </div>
      <div id="aiRun" style="display:none;flex-direction:column;gap:14px">
        <div><div class="prog-label"><span id="aiLoadLbl">Preparando…</span><span id="aiLoadPct"></span></div><div class="progress indet" id="aiLoadBar"><div></div></div></div>
        <div><div class="prog-label"><span id="aiStepLbl">Transcrevendo</span><span id="aiPct">0%</span></div><div class="progress" id="aiBar"><div></div></div></div>
        <div class="live-list" id="aiLive"><div class="dim">As frases aparecem aqui conforme são reconhecidas…</div></div>
      </div>`,
      buttons: [{ label: 'Cancelar', run: () => { if (running) window.Transcriber.cancel(); } }, { label: 'Começar', cls: 'primary', icon: 'sparkles', run: start, keep: true }],
      onClose: () => { offAudio(); if (running) { window.Transcriber.cancel(); running = false; } },
    });
    let running = false, waiting = false;
    const q = m.q;
    const tabsEl = m.q('.ai-tabs');
    // as abas ocupam o lugar do título: a janela já é reconhecida pelo botão que a abriu
    m.q('.modal-head h2').replaceWith(tabsEl);
    function showTab(k) {
      m.qa('.ai-tabs .tab').forEach(t => t.classList.toggle('on', t.dataset.tab === k));
      m.qa('.ai-pane').forEach(p => { p.hidden = p.dataset.pane !== k; });
    }
    m.qa('.ai-tabs .tab').forEach(t => t.onclick = () => showTab(t.dataset.tab));
    q('#aiCustomBtn').onclick = () => { q('#aiCustomBtn').hidden = true; q('#aiCustom').hidden = false; q('#aiCustom').focus(); };
    // rodapé: estado do áudio + privacidade (o texto longo fica no title do ícone)
    m.q('.modal-foot').insertAdjacentHTML('afterbegin', `<span class="left ai-foot"><span id="aiFootAudio"></span><span class="ai-priv" title="Roda no seu computador: o áudio não é enviado para nenhum servidor. Na primeira vez o modelo escolhido é baixado da internet e fica guardado no navegador.">${icon('info', 'sm')}</span></span>`);

    // estado do áudio (carregando / pronto / erro)
    function renderAudio(s) {
      const box = q('#aiAudio');
      if (!box) return;
      const foot = q('#aiFootAudio');
      if (foot) foot.innerHTML = s.ready ? `${icon('check', 'sm')}Áudio pronto · ${(s.duration / 60).toFixed(1).replace('.', ',')} min` : '';
      if (s.ready) box.innerHTML = '';
      else if (s.loading) box.innerHTML = `<div class="ai-audio"><span class="spinner" style="border-color:var(--border);border-top-color:var(--accent)"></span><span>${esc(s.label)}${s.frac != null ? ' ' + Math.round(s.frac * 100) + '%' : '…'}</span>
        <div class="progress ${s.frac == null ? 'indet' : ''}"><div style="width:${s.frac == null ? 0 : s.frac * 100}%"></div></div></div>
        <div class="note" style="margin-top:6px">Você já pode configurar; a geração começa assim que o áudio terminar de carregar.</div>`;
      else if (s.error) box.innerHTML = `<div class="callout" style="border-color:var(--danger)">Não foi possível ler o áudio deste vídeo: ${esc(s.error)}</div>`;
      else box.innerHTML = '';
      if (waiting && s.ready) { waiting = false; begin(); }
      else if (waiting && s.loading) { setLoad(`Aguardando o áudio do vídeo: ${s.label}`, s.frac); }
      else if (waiting && s.error) { waiting = false; fail(new Error(s.error)); }
      updateRangeInfo();
    }
    const offAudio = App.onAudio(renderAudio);
    renderAudio(App.audioState());

    // modelo
    function bindModels() {
      m.qa('[data-model]').forEach(b => b.onclick = () => { opts.model = b.dataset.model; q('#aiCustom').value = ''; m.qa('[data-model]').forEach(x => x.classList.toggle('on', x === b)); });
    }
    bindModels();
    q('#aiCustom').addEventListener('input', e => {
      const v = e.target.value.trim();
      m.qa('[data-model]').forEach(x => x.classList.toggle('on', !v && x.dataset.model === opts.model));
    });

    // trecho
    q('#aiFrom').value = S.msToDisplay(0);
    q('#aiTo').value = S.msToDisplay(totalMs());
    q('#aiFromCur').onclick = () => { q('#aiFrom').value = S.msToDisplay(App.getTime()); updateRangeInfo(); };
    q('#aiToCur').onclick = () => { q('#aiTo').value = S.msToDisplay(App.getTime()); updateRangeInfo(); };
    q('#aiFrom').addEventListener('input', updateRangeInfo);
    q('#aiTo').addEventListener('input', updateRangeInfo);
    function rangeMs() {
      const tot = totalMs();
      if (opts.range === 'cursor') return { start: Math.min(App.getTime(), tot), end: tot };
      if (opts.range === 'visible') { const tl = App.timeline; return { start: Math.max(0, tl.viewStart), end: Math.min(tot, tl.viewStart + tl.w * tl.msPerPx) }; }
      if (opts.range === 'custom') {
        const a = S.parseTime(q('#aiFrom').value), b = S.parseTime(q('#aiTo').value);
        return { start: isNaN(a) ? 0 : Math.max(0, a), end: isNaN(b) ? tot : Math.min(tot, b), bad: isNaN(a) || isNaN(b) || b <= a };
      }
      return { start: 0, end: tot };
    }
    function updateRangeInfo() {
      const r = rangeMs();
      const min = (r.end - r.start) / 60000;
      const el = q('#aiRangeInfo');
      if (!el) return;
      el.innerHTML = r.bad ? '<span style="color:var(--danger)">Trecho inválido: o fim precisa vir depois do início.</span>'
        : `Vai legendar de <b>${S.msToDisplay(r.start)}</b> até <b>${S.msToDisplay(r.end)}</b> (${min < 1 ? Math.round(min * 60) + ' s' : min.toFixed(1).replace('.', ',') + ' min'}).`;
    }
    bindSeg(m.el, (n, v) => {
      opts[n] = v;
      if (n === 'range') q('#aiRangeBox').style.display = v === 'custom' ? 'flex' : 'none';
      if (n === 'device') { q('#aiModels').innerHTML = modelCards(); bindModels(); }
      updateRangeInfo();
    });
    updateRangeInfo();

    function setLoad(label, frac) {
      q('#aiLoadLbl').textContent = label;
      const bar = q('#aiLoadBar');
      bar.classList.toggle('indet', frac == null);
      bar.firstElementChild.style.width = frac == null ? '' : (frac * 100).toFixed(1) + '%';
      q('#aiLoadPct').textContent = frac == null ? '' : Math.round(frac * 100) + '%';
    }
    let btnRef = null, closeRef = null, cfg = null;
    function fail(err) {
      running = false;
      console.error(err);
      setLoad('Erro: ' + err.message, null);
      q('#aiLoadBar').classList.remove('indet');
      toast('Falha ao gerar legendas: ' + err.message, 'err', 9000);
      if (btnRef) { btnRef.disabled = false; btnRef.lastChild.textContent = 'Tentar de novo'; }
      q('#aiSetup').style.display = 'flex'; q('#aiRun').style.display = 'none'; tabsEl.hidden = false;
    }
    function start(close, btn) {
      const customId = q('#aiCustom').value.trim();
      if (customId && !/^[\w.-]+\/[\w.-]+$/.test(customId)) { toast('Digite o modelo no formato autor/nome', 'warn'); return false; }
      opts.model = customId || opts.model;
      opts.language = q('#aiLang').value;
      opts.precision = q('#aiPrec').value;
      const r = rangeMs();
      if (r.bad || r.end - r.start < 300) { toast('Escolha um trecho válido', 'warn'); return false; }
      const num = (sel, d) => { const v = Number(q(sel).value); return isFinite(v) && v >= 0 ? v : d; };
      Object.assign(TM, { pausa: num('#tmPausa', 300), estender: num('#tmEstender', 500), durMin: num('#tmDurMin', 700), adiantar: num('#tmAdiantar', 0), buraco: num('#tmBuraco', 0), som: q('#tmSom').checked });
      Object.assign(st, { aiModel: opts.model, aiLang: opts.language, aiDevice: opts.device, aiPrecision: opts.precision, aiSize: opts.size, aiTiming: Object.assign({}, TM) });
      App.saveSettings();
      cfg = { range: r };
      btnRef = btn; closeRef = close;
      running = true;
      btn.disabled = true;
      q('#aiSetup').style.display = 'none'; tabsEl.hidden = true;
      q('#aiRun').style.display = 'flex';
      const s = App.audioState();
      if (s.ready) begin();
      else if (s.error) fail(new Error(s.error));
      else { waiting = true; setLoad('Aguardando o áudio do vídeo…', s.frac ?? null); q('#aiStepLbl').textContent = 'Transcrevendo (começa depois do áudio)'; }
      return false;
    }
    const files = {};
    function begin() {
      if (!running) return;
      q('#aiStepLbl').textContent = 'Transcrevendo';
      setLoad('Preparando modelo…', null);
      const t0 = Date.now();
      const r = cfg.range;
      window.Transcriber.run({
        pcm: A.audio.pcm, range: r, model: opts.model, language: opts.language, task: opts.task,
        device: opts.device, precision: opts.precision, maxLine: st.maxLine,
        timing: Object.assign({}, Timing.TAMANHOS[opts.size], TM, { label: undefined }),
        onStatus: t => setLoad(t, null),
        onLoad: p => {
          if (p.status === 'progress' && p.file) {
            files[p.file] = { loaded: p.loaded || 0, total: p.total || 0 };
            const L = Object.values(files).reduce((a, f) => a + f.loaded, 0), Tt = Object.values(files).reduce((a, f) => a + f.total, 0);
            if (Tt) { setLoad('Baixando modelo de IA', L / Tt); q('#aiLoadPct').textContent = `${(L / 1048576).toFixed(0)} / ${(Tt / 1048576).toFixed(0)} MB`; }
          } else if (p.status === 'ready') setLoad('Modelo pronto', 1);
        },
        onProgress: (d, t) => {
          const pct = t ? Math.round(d / t * 100) : 0;
          q('#aiBar > div').style.width = pct + '%';
          let eta = '';
          if (d > 0 && d < t) { const sec = (Date.now() - t0) / d * (t - d) / 1000; eta = ` · faltam ~${sec > 90 ? Math.round(sec / 60) + ' min' : Math.round(sec) + ' s'}`; }
          q('#aiPct').textContent = pct + '%' + eta;
          if (d > 0) setLoad('Modelo pronto', 1);
        },
        onPartial: evs => {
          const live = q('#aiLive');
          live.innerHTML = evs.slice(-30).map(e => `<div><span>${S.msToDisplay(e.start)}</span>${esc(e.text.replace(/\\N/g, ' '))}</div>`).join('');
          live.scrollTop = live.scrollHeight;
        },
      }).then(evs => {
        if (!running) return;
        running = false;
        if (!evs.length) { toast('Nenhuma fala reconhecida nesse trecho', 'warn'); closeRef(); return; }
        const style = (A.proj.styles[0] || {}).name || 'Default';
        App.mutate('Gerar legendas com IA', () => {
          const news = evs.map(e => S.newEvent({ start: e.start, end: e.end, text: e.text, style }));
          if (opts.mode === 'replace') A.proj.events = news;
          else {
            if (opts.mode === 'range') A.proj.events = A.proj.events.filter(e => e.start < r.start || e.start >= r.end);
            A.proj.events.push(...news);
            A.proj.events.sort((a, b) => a.start - b.start);
          }
          A.curId = news[0].id; A.sel = new Set([news[0].id]);
        });
        if (r.start === 0 && r.end >= totalMs() - 1000) App.zoomFit();
        else App.timeline.ensureVisible(r.start, Math.min(r.end, r.start + 60000));
        closeRef();
        toast(`${evs.length} legendas geradas! Revise o texto e os tempos.`, 'ok', 5000);
      }).catch(fail);
    }
  };

  /* =================== ROTEIRO + TOQUE =================== */
  function scriptToLines(text, mode, wrap, maxLine) {
    const blocks = mode === 'blocks' ? text.replace(/\r/g, '').split(/\n\s*\n/) : text.replace(/\r/g, '').split('\n');
    return blocks.map(b => b.trim()).filter(Boolean).map(b => {
      b = b.replace(/\n+/g, mode === 'blocks' ? '\\N' : ' ');
      if (wrap && !b.includes('\\N') && b.length > maxLine) {
        const mid = b.length / 2; let best = -1, bd = Infinity;
        for (let i = 0; i < b.length; i++) if (b[i] === ' ' && Math.abs(i - mid) < bd) { bd = Math.abs(i - mid); best = i; }
        if (best > 0) b = b.slice(0, best) + '\\N' + b.slice(best + 1);
      }
      return b;
    });
  }
  App.scriptDialog = () => {
    const m = modal({
      title: 'Colar roteiro', ic: 'timer', cls: 'wide',
      body: `<div class="note">Cole o texto do roteiro/letra abaixo. Depois você pode <b>sincronizar no toque</b>: o vídeo toca e você segura <kbd>J</kbd> enquanto cada frase é falada — a legenda é criada com os tempos certinhos.</div>
        <textarea id="scText" class="big" placeholder="Uma frase por linha…"></textarea>
        <div class="row" style="align-items:center">
          <div class="field" style="flex:none">${segHTML('mode', [['lines', 'Uma legenda por linha'], ['blocks', 'Separar por linha em branco']], 'lines')}</div>
          <label class="check"><input type="checkbox" id="scWrap" checked> Quebrar frases longas em 2 linhas</label>
          <span class="grow"></span><span class="note" id="scCount">0 legendas</span>
        </div>`,
      buttons: [
        { label: 'Cancelar', cls: 'left' },
        { label: 'Só adicionar (sem tempo)', run: () => addPlain() },
        { label: 'Sincronizar no toque', cls: 'primary', icon: 'timer', run: () => startSync() },
      ],
    });
    let mode = 'lines';
    bindSeg(m.el, (n, v) => { mode = v; count(); });
    const lines = () => scriptToLines(m.q('#scText').value, mode, m.q('#scWrap').checked, App.settings.maxLine);
    const count = () => { const n = lines().length; m.q('#scCount').textContent = `${n} legenda${n === 1 ? '' : 's'}`; };
    m.q('#scText').addEventListener('input', count);
    m.q('#scWrap').addEventListener('change', count);
    function addPlain() {
      const L = lines();
      if (!L.length) { toast('Cole algum texto primeiro', 'warn'); return false; }
      const style = (App.cur() || {}).style || (A.proj.styles[0] || {}).name || 'Default';
      let t = Math.round(App.getTime());
      App.mutate('Adicionar roteiro', () => {
        const news = L.map(text => { const e = S.newEvent({ start: t, end: t + App.settings.defaultDur, text, style }); t += App.settings.defaultDur; return e; });
        A.proj.events.push(...news); A.proj.events.sort((a, b) => a.start - b.start);
        A.curId = news[0].id; A.sel = new Set([news[0].id]);
      });
      toast(`${L.length} linhas adicionadas`, 'ok');
    }
    function startSync() {
      const L = lines();
      if (!L.length) { toast('Cole algum texto primeiro', 'warn'); return false; }
      if (!App.hasMedia()) toast('Dica: abra um vídeo para sincronizar ouvindo o áudio', 'warn', 5000);
      setTimeout(() => App.startTap(L), 50);
    }
  };

  App.startTap = (queue) => {
    A.tap = { queue, i: 0, down: null, made: [] };
    document.body.classList.add('tapping');
    App.updateTapUI();
    App.play();
    toast('Segure J durante cada fala. Esc para sair.', 'ok', 4000);
  };
  App.updateTapUI = () => {
    const t = A.tap; if (!t) return;
    const show = s => (s || '').replace(/\\N/g, ' / ');
    $('#tapNow').textContent = t.i < t.queue.length ? show(t.queue[t.i]) : '✓ Fim do roteiro';
    $('#tapNext').textContent = t.queue[t.i + 1] ? 'Depois: ' + show(t.queue[t.i + 1]) : '';
    $('#tapCount').textContent = `${t.i}/${t.queue.length}`;
  };
  App.tapDown = () => {
    const t = A.tap; if (!t || t.down != null || t.i >= t.queue.length) return;
    if (!App.isPlaying()) App.play();
    t.down = App.getTime();
    document.body.classList.add('tap-down');
  };
  App.tapUp = () => {
    const t = A.tap; if (!t || t.down == null) return;
    const start = Math.round(t.down), end = Math.round(Math.max(App.getTime(), t.down + 500));
    t.down = null;
    document.body.classList.remove('tap-down');
    const style = (App.cur() || {}).style || (A.proj.styles[0] || {}).name || 'Default';
    const text = t.queue[t.i];
    App.mutate('Sincronizar linha', () => { const e = S.newEvent({ start, end, text, style }); App.insertEvent(e); t.made.push(e.id); });
    t.i++;
    App.updateTapUI();
    if (t.i >= t.queue.length) { App.pause(); App.stopTap(true); }
  };
  App.tapUndo = () => {
    const t = A.tap; if (!t || !t.made.length) return;
    const id = t.made.pop();
    const e = App.ev(id);
    App.mutate('Desfazer toque', () => { A.proj.events = A.proj.events.filter(x => x.id !== id); A.curId = null; A.sel = new Set(); });
    t.i--;
    if (e) App.seek(Math.max(0, e.start - 1500), true);
    App.updateTapUI();
  };
  App.stopTap = (done) => {
    const t = A.tap; if (!t) return;
    A.tap = null;
    document.body.classList.remove('tapping', 'tap-down');
    const rest = t.queue.slice(t.i);
    if (done) toast(`Sincronização concluída: ${t.made.length} legendas`, 'ok', 4000);
    else if (rest.length) {
      toast(`${rest.length} linha(s) do roteiro não foram sincronizadas`, 'warn', 9000, {
        label: 'Continuar depois', run: () => App.startTap(rest),
      });
    }
  };
  const tapBtn = $('#tapBtn');
  tapBtn.addEventListener('mousedown', e => { e.preventDefault(); App.tapDown(); });
  tapBtn.addEventListener('mouseup', () => App.tapUp());
  tapBtn.addEventListener('mouseleave', () => App.tapUp());
  tapBtn.addEventListener('touchstart', e => { e.preventDefault(); App.tapDown(); }, { passive: false });
  tapBtn.addEventListener('touchend', e => { e.preventDefault(); App.tapUp(); });
  $('#tapClose').addEventListener('click', () => App.stopTap());

  /* =================== PALETA DE COMANDOS =================== */
  const norm = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  App.palette = () => {
    const back = document.createElement('div');
    back.className = 'modal-back';
    back.innerHTML = `<div class="modal palette"><input placeholder="O que você quer fazer?  (ex.: exportar srt, tema, dividir…)" spellcheck="false"><div class="palette-list"></div></div>`;
    $('#modalRoot').appendChild(back);
    const input = back.querySelector('input'), listEl = back.querySelector('.palette-list');
    let items = [], hl = 0;
    const close = () => { back.remove(); window.removeEventListener('keydown', key, true); };
    function render() {
      const q = norm(input.value.trim());
      items = App.COMMANDS.filter(c => c.id && (!q || q.split(/\s+/).every(w => norm(c.label + ' ' + (c.menu || '')).includes(w))));
      hl = Math.min(hl, Math.max(0, items.length - 1));
      listEl.innerHTML = items.map((c, i) => `<button class="mi ${i === hl ? 'hl' : ''}" data-i="${i}">${icon(c.icon || 'command')}<span>${esc(c.label)}</span>${c.keys ? `<span class="k">${esc(c.keys[0])}</span>` : ''}</button>`).join('') || '<div class="note" style="padding:12px">Nenhum comando encontrado</div>';
      listEl.querySelectorAll('[data-i]').forEach(b => { b.onclick = () => run(Number(b.dataset.i)); b.onmousemove = () => { if (hl !== Number(b.dataset.i)) { hl = Number(b.dataset.i); render(); } }; });
      const h = listEl.querySelector('.hl'); if (h) h.scrollIntoView({ block: 'nearest' });
    }
    function run(i) { const c = items[i]; close(); if (c) setTimeout(() => c.run(), 10); }
    function key(e) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); hl = Math.min(items.length - 1, hl + 1); render(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); hl = Math.max(0, hl - 1); render(); }
      else if (e.key === 'Enter') { e.preventDefault(); run(hl); }
    }
    window.addEventListener('keydown', key, true);
    back.addEventListener('mousedown', e => { if (e.target === back) close(); });
    input.addEventListener('input', () => { hl = 0; render(); });
    render();
    setTimeout(() => input.focus(), 20);
  };
})();
