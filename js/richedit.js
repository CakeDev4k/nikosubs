/* =========================================================
   richedit.js — "Linha atual" mostrando o texto já formatado
   O <textarea id="edText"> continua sendo a fonte da verdade (o app inteiro lê e
   escreve nele). Nos modos 'styled' e 'plain' ele fica invisível e este campo
   editável aparece por cima, sempre desenhado a partir do texto cru:
   - cada tag ({\b1}…) vira um pedaço invisível e intocável, que guarda o texto
     original — por isso nada se perde ao editar em volta dela;
   - toda edição (digitar, apagar, colar, Enter) é aplicada no texto cru e o campo é
     redesenhado; a posição do cursor é traduzida entre os dois lados;
   - Ctrl+B/I/U, Ctrl+Enter e os botões de formatação usam o caminho do textarea,
     com a seleção copiada para ele antes.
   No modo 'tags' o textarea aparece como sempre foi.
   ========================================================= */
(function () {
  'use strict';
  const App = window.App, RT = window.RichText, esc = RT.esc;
  const ta = document.getElementById('edText');
  const wrap = ta.closest('.ed-text-wrap');
  const rich = document.createElement('div');
  rich.className = 'ed-rich';
  rich.contentEditable = 'true';
  rich.spellcheck = true;
  rich.dataset.placeholder = ta.placeholder;
  wrap.appendChild(rich);

  const mode = () => App.settings.textView || 'styled';
  const active = () => mode() !== 'tags';

  /* ---------- texto cru → HTML editável ---------- */
  function render(raw) {
    const m = mode();
    const st = RT.fresh();
    let html = '';
    for (const p of String(raw).split(/(\{[^}]*\}|\\h|\\n|\n)/)) {
      if (!p) continue;
      if (p === '\n') { html += '<br>'; continue; }
      if (p === '\\h' || p === '\\n') { html += `<span class="rt-esc" contenteditable="false" data-raw="${esc(p)}">${p === '\\h' ? '&nbsp;' : ' '}</span>`; continue; }
      if (p[0] === '{' && p[p.length - 1] === '}') {
        if (m === 'styled') RT.applyTags(st, p);
        html += `<span class="rt-tag" contenteditable="false" data-raw="${esc(p)}"></span>`;
        continue;
      }
      const css = m === 'styled' ? RT.styleOf(st) : '';
      html += css ? `<span style="${css}">${esc(p)}</span>` : esc(p);
    }
    // o <br> final deixa o cursor aparecer numa linha nova vazia; não conta no texto
    rich.innerHTML = html + '<br data-end="1">';
    rich.classList.toggle('empty', !raw);
  }

  /* ---------- HTML editável → texto cru ---------- */
  function serialize(node) {
    let out = '';
    for (const n of node.childNodes) {
      if (n.nodeType === 3) out += n.data.replace(/ /g, ' ');
      else if (n.nodeType !== 1) continue;
      else if (n.dataset && n.dataset.raw != null) out += n.dataset.raw;
      else if (n.tagName === 'BR') out += n.dataset.end ? '' : '\n';
      else if (n.tagName === 'DIV' || n.tagName === 'P') out += (out ? '\n' : '') + serialize(n);
      else out += serialize(n);
    }
    return out;
  }

  /** posição no texto cru de um ponto do campo */
  function rawAt(node, off) {
    const r = document.createRange();
    r.setStart(rich, 0);
    try { r.setEnd(node, off); } catch (e) { return serialize(rich).length; }
    return serialize(r.cloneContents()).length;
  }
  function rawSel() {
    const s = getSelection();
    if (!s.rangeCount || !rich.contains(s.anchorNode)) return null;
    const r = s.getRangeAt(0);
    const a = rawAt(r.startContainer, r.startOffset), b = r.collapsed ? a : rawAt(r.endContainer, r.endOffset);
    return [a, b];
  }

  /** ponto do campo para uma posição do texto cru */
  function domAt(pos) {
    let acc = 0;
    const walk = n => {
      for (const c of n.childNodes) {
        if (c.nodeType === 3) {
          const len = c.data.length;
          if (pos <= acc + len) return [c, Math.max(0, pos - acc)];
          acc += len;
        } else if (c.nodeType === 1) {
          if (c.dataset.raw != null) {
            const len = c.dataset.raw.length;
            if (pos <= acc) return [c.parentNode, [...c.parentNode.childNodes].indexOf(c)];
            if (pos < acc + len) return [c.parentNode, [...c.parentNode.childNodes].indexOf(c) + 1];
            acc += len;
          } else if (c.tagName === 'BR') {
            if (c.dataset.end || pos <= acc) return [c.parentNode, [...c.parentNode.childNodes].indexOf(c)];
            acc += 1;
          } else { const r = walk(c); if (r) return r; }
        }
      }
      return null;
    };
    return walk(rich) || [rich, Math.max(0, rich.childNodes.length - 1)];
  }
  function setCaret(a, b = a) {
    const s = getSelection(), r = document.createRange();
    const [n1, o1] = domAt(a);
    r.setStart(n1, o1);
    if (b !== a) { const [n2, o2] = domAt(b); r.setEnd(n2, o2); }
    s.removeAllRanges(); s.addRange(r);
  }

  /* ---------- sincronia com o textarea ---------- */
  let shown = null, lastSel = [0, 0];
  function syncFromTa(force) {
    if (!active()) return;
    if (!force && ta.value === shown) return;
    shown = ta.value;
    const focused = document.activeElement === rich;
    render(shown);
    if (focused) { lastSel = [ta.selectionStart, ta.selectionEnd]; setCaret(lastSel[0], lastSel[1]); }
  }
  /** copia a seleção do campo para o textarea (para os comandos que leem dele) */
  function pushSel() {
    const s = rawSel();
    if (!s) return;
    lastSel = s;
    try { ta.setSelectionRange(s[0], s[1]); } catch (e) { }
  }
  /** grava um texto cru novo como se tivesse sido digitado no textarea */
  function commit(raw, a, b = a) {
    ta.value = raw;
    try { ta.setSelectionRange(a, b); } catch (e) { }
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    shown = raw;
    render(raw);
    lastSel = [a, b];
    setCaret(a, b);
  }
  // apagar uma seleção não leva junto as tags que estavam dentro dela: o negrito
  // aberto antes continua sendo fechado depois
  const keepTags = s => (s.match(/\{[^}]*\}/g) || []).join('');

  /** caractere visível antes/depois de uma posição do texto cru, pulando tags */
  const isEsc = s => s === '\\h' || s === '\\n';
  function prevChar(raw, i) {
    while (i > 0 && raw[i - 1] === '}') { const o = raw.lastIndexOf('{', i - 1); if (o < 0) break; i = o; }
    if (i <= 0) return null;
    const n = isEsc(raw.slice(i - 2, i)) ? 2 : 1;
    return { start: i - n, end: i, ch: n === 2 ? ' ' : raw[i - 1] };
  }
  function nextChar(raw, i) {
    while (i < raw.length && raw[i] === '{') { const c = raw.indexOf('}', i); if (c < 0) break; i = c + 1; }
    if (i >= raw.length) return null;
    const n = isEsc(raw.slice(i, i + 2)) ? 2 : 1;
    return { start: i, end: i + n, ch: n === 2 ? ' ' : raw[i] };
  }

  rich.addEventListener('beforeinput', e => {
    if (e.isComposing || /Composition/.test(e.inputType)) return; // acentos/IME: deixa o navegador
    const sel = rawSel();
    if (!sel) return;
    const raw = serialize(rich);
    let [a, b] = sel;
    const t = e.inputType;
    const put = txt => { e.preventDefault(); const mid = keepTags(raw.slice(a, b)); commit(raw.slice(0, a) + mid + txt + raw.slice(b), a + mid.length + txt.length); };
    if (t === 'insertText' || t === 'insertReplacementText') return put((e.data != null ? e.data : (e.dataTransfer && e.dataTransfer.getData('text/plain')) || '').replace(/\r?\n/g, '\n'));
    if (t === 'insertParagraph' || t === 'insertLineBreak') return put('\n');
    if (t === 'insertFromPaste' || t === 'insertFromDrop') return put(((e.dataTransfer && e.dataTransfer.getData('text/plain')) || '').replace(/\r\n?/g, '\n'));
    if (t.startsWith('delete')) {
      e.preventDefault();
      if (a !== b) { const mid = keepTags(raw.slice(a, b)); return commit(raw.slice(0, a) + mid + raw.slice(b), a + mid.length); }
      // sem seleção: apaga um caractere visível, pulando as tags invisíveis
      const back = !/Forward/.test(t);
      let lo = a, hi = a, c;
      if (/Word|Line/.test(t)) {
        // palavra inteira: os espaços colados ao cursor e depois a palavra
        const nx = back ? x => prevChar(raw, x) : x => nextChar(raw, x);
        let p = a;
        while ((c = nx(p)) && /\s/.test(c.ch)) p = back ? c.start : c.end;
        while ((c = nx(p)) && !/\s/.test(c.ch)) p = back ? c.start : c.end;
        if (back) lo = p; else hi = p;
      } else {
        c = back ? prevChar(raw, a) : nextChar(raw, a);
        if (!c) return;
        // só o caractere: as tags invisíveis entre ele e o cursor ficam onde estão
        return commit(raw.slice(0, c.start) + raw.slice(c.end), back ? c.start : a);
      }
      if (lo === hi) return;
      const mid = keepTags(raw.slice(lo, hi));
      return commit(raw.slice(0, lo) + mid + raw.slice(hi), back ? lo + mid.length : a);
    }
    // formatação nativa do navegador (formatBold etc.) e o resto: não deixa mexer no HTML
    if (t.startsWith('format') || t.startsWith('history')) e.preventDefault();
  });
  // depois de acento/IME o navegador já mexeu no campo: lê de volta e redesenha
  rich.addEventListener('compositionend', () => {
    const s = rawSel(), raw = serialize(rich);
    if (s) commit(raw, s[0], s[1]);
  });
  rich.addEventListener('input', e => {
    if (e.isComposing) return;
    const raw = serialize(rich);
    if (raw !== shown) { const s = rawSel() || [raw.length, raw.length]; commit(raw, s[0], s[1]); }
  });

  document.addEventListener('selectionchange', () => { if (document.activeElement === rich) pushSel(); });

  rich.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey) {
      const k = e.key.toLowerCase();
      // atalhos do textarea (negrito, itálico, sublinhado, próxima linha) passam por ele
      if (!e.shiftKey && (k === 'b' || k === 'i' || k === 'u' || e.key === 'Enter')) {
        e.preventDefault(); e.stopPropagation();
        pushSel();
        ta.dispatchEvent(new KeyboardEvent('keydown', { key: e.key, ctrlKey: e.ctrlKey, metaKey: e.metaKey, bubbles: true, cancelable: true }));
        syncFromTa(true);
      }
    }
  });

  // quem manda o foco para o textarea (nova linha, Ctrl+Enter, botões) cai aqui
  ta.addEventListener('focus', () => {
    if (!active()) return;
    const a = ta.selectionStart, b = ta.selectionEnd;
    rich.focus({ preventScroll: true });
    shown = null; syncFromTa(true);
    lastSel = [a, b];
    setCaret(a, b);
  });

  // o app troca o texto do textarea em muitos lugares (trocar de linha, desfazer,
  // botões de formatação); conferir a cada quadro é mais seguro do que lembrar de
  // avisar em cada um deles, e custa só uma comparação de texto
  (function loop() {
    if (active()) {
      if (ta.value !== shown) syncFromTa(false);
      else if (document.activeElement === rich && (ta.selectionStart !== lastSel[0] || ta.selectionEnd !== lastSel[1])) {
        lastSel = [ta.selectionStart, ta.selectionEnd];
        setCaret(lastSel[0], lastSel[1]);
      }
    }
    requestAnimationFrame(loop);
  })();

  function apply() {
    const on = active();
    wrap.classList.toggle('rich', on);
    wrap.classList.toggle('rich-styled', mode() === 'styled');
    if (on) { shown = null; syncFromTa(true); }
  }
  apply();
  window.RichEdit = { apply };
})();
