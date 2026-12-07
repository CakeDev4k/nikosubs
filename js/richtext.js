/* =========================================================
   richtext.js — mostrar o texto .ass com a formatação aplicada
   Três jeitos de ver o mesmo texto (configuração "textView"):
   - 'styled': negrito/itálico/sublinhado/riscado/cor aplicados, tags escondidas;
   - 'tags':   o texto cru, com as tags ({\b1}…) à vista, em destaque;
   - 'plain':  só o texto, sem tags e sem formatação.
   O texto salvo é sempre o mesmo: isto só muda o que se vê.
   ========================================================= */
(function () {
  'use strict';
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  const fresh = () => ({ b: false, i: false, u: false, s: false, c: null });

  /** aplica um bloco de tags ("{\b1\i1}") ao estado de formatação */
  function applyTags(st, block) {
    const body = block.replace(/^\{|\}$/g, '');
    const re = /\\(?:(b)(\d+)|(i|u|s)([01])|1?c&H([0-9A-Fa-f]{1,8})&?|1?c(?=\\|$)|(r)[^\\]*)/g;
    let m;
    while ((m = re.exec(body))) {
      if (m[1]) st.b = Number(m[2]) !== 0;
      else if (m[3]) st[m[3]] = m[4] === '1';
      else if (m[5]) {
        // ASS guarda a cor como &HBBGGRR& (ou AABBGGRR): os 6 últimos dígitos são a cor
        const h = m[5].padStart(6, '0').slice(-6);
        st.c = '#' + h.slice(4, 6) + h.slice(2, 4) + h.slice(0, 2);
      } else if (m[6]) Object.assign(st, fresh());
      else st.c = null; // \c sem valor volta à cor do estilo
    }
    return st;
  }

  function styleOf(st) {
    let css = '';
    if (st.b) css += 'font-weight:700;';
    if (st.i) css += 'font-style:italic;';
    const deco = (st.u ? ' underline' : '') + (st.s ? ' line-through' : '');
    if (deco) css += 'text-decoration:' + deco.trim() + ';';
    if (st.c) css += 'color:' + st.c + ';';
    return css;
  }

  const textPart = (t, br) => esc(t.replace(/\\h/g, '\u00a0').replace(/\\n/g, ' '))
    .replace(/\\N|\n/g, br === 'mark' ? '<span class="br">⏎</span>' : br === 'space' ? ' ' : '<br>');

  /**
   * HTML de um texto .ass no modo pedido.
   * br: 'br' (quebra de verdade), 'mark' (⏎ numa linha só) ou 'space'.
   */
  function html(raw, mode = 'styled', br = 'br') {
    const parts = String(raw || '').split(/(\{[^}]*\})/);
    let out = '';
    const st = fresh();
    for (const p of parts) {
      if (!p) continue;
      if (p[0] === '{' && p[p.length - 1] === '}') {
        if (mode === 'tags') out += `<span class="tag">${esc(p)}</span>`;
        else if (mode === 'styled') applyTags(st, p);
        continue;
      }
      const css = mode === 'styled' ? styleOf(st) : '';
      out += css ? `<span style="${css}">${textPart(p, br)}</span>` : textPart(p, br);
    }
    return out;
  }

  window.RichText = { fresh, applyTags, styleOf, html, esc };
})();
