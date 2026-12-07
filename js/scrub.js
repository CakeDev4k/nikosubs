/* =========================================================
   scrub.js — arrastar para a esquerda/direita muda o valor
   Vale para todo campo numérico (type=number) e para os campos de tempo
   (.time-input), inclusive os que aparecem depois (janelas de estilo etc.):
   - arrastar: muda o valor ao vivo; Shift = 10× mais rápido, Alt = 10× mais fino;
   - clicar sem arrastar: edita normalmente (o campo ganha foco e seleciona o texto);
   - com o campo já em foco, o mouse volta a selecionar texto como sempre.
   Durante o arraste o campo recebe 'input' (prévia ao vivo); ao soltar, 'change'.
   Os campos de tempo também recebem 'change' durante o arraste, porque é o único
   evento que eles escutam — o desfazer agrupa esses passos em um só.
   ========================================================= */
(function () {
  'use strict';
  const S = window.App.S;
  const THRESH = 3;      // px antes de virar arraste (abaixo disso é clique)
  const PX_NUM = 4;      // px por passo nos campos numéricos
  const MS_PX = 10;      // ms por px nos campos de tempo

  const isTime = el => el.classList.contains('time-input');
  const target = el => el && el.tagName === 'INPUT' && (el.type === 'number' || isTime(el)) && !el.disabled && !el.readOnly ? el : null;
  const decimals = n => { const s = String(n); return s.includes('e-') ? Number(s.split('e-')[1]) : (s.split('.')[1] || '').length; };

  let drag = null;
  document.addEventListener('pointerdown', e => {
    const el = target(e.target);
    if (!el || e.button !== 0 || document.activeElement === el) return;
    e.preventDefault(); // sem foco ainda: decide no soltar se foi clique ou arraste
    const start = isTime(el) ? S.parseTime(el.value) : parseFloat(el.value);
    drag = { el, id: e.pointerId, x0: e.clientX, start: isNaN(start) ? 0 : start, moved: false, last: el.value };
    try { el.setPointerCapture(e.pointerId); } catch (err) { }
  }, true);

  document.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x0;
    if (!drag.moved) {
      if (Math.abs(dx) < THRESH) return;
      drag.moved = true;
      document.body.classList.add('scrubbing');
    }
    const el = drag.el, mult = e.shiftKey ? 10 : e.altKey ? 0.1 : 1;
    let text;
    if (isTime(el)) {
      text = S.msToDisplay(Math.max(0, Math.round((drag.start + dx * MS_PX * mult) / 10) * 10));
    } else {
      const step = parseFloat(el.step) > 0 ? parseFloat(el.step) : 1;
      const inc = step * mult, dec = Math.max(decimals(step), decimals(inc));
      let v = drag.start + Math.trunc(dx / PX_NUM) * inc;
      const min = parseFloat(el.min), max = parseFloat(el.max);
      if (!isNaN(min)) v = Math.max(min, v);
      if (!isNaN(max)) v = Math.min(max, v);
      text = v.toFixed(dec).replace(/\.0+$/, '');
    }
    if (text === drag.last) return;
    drag.last = text;
    el.value = text;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    if (isTime(el)) el.dispatchEvent(new Event('change', { bubbles: true }));
  }, true);

  function end(e) {
    if (!drag || (e && e.pointerId !== drag.id)) return;
    const d = drag; drag = null;
    document.body.classList.remove('scrubbing');
    try { d.el.releasePointerCapture(d.id); } catch (err) { }
    if (d.moved) { if (!isTime(d.el)) d.el.dispatchEvent(new Event('change', { bubbles: true })); }
    else { d.el.focus(); d.el.select(); } // foi só um clique: editar digitando
  }
  document.addEventListener('pointerup', end, true);
  document.addEventListener('pointercancel', end, true);
})();
