/* =========================================================
   render.js — renderizador ASS simplificado (HTML/CSS) para a prévia
   Suporta: \b \i \u \s \fn \fs \c \1c \3c \4c \alpha \1a \3a \4a
            \bord \shad \fscx \fscy \fsp \an \a \pos \move \fad \frz \r \q \p
   ========================================================= */
(function (global) {
  'use strict';
  const S = global.Subs;
  const FONT_K = 0.86; // aproxima o tamanho de fonte ASS em CSS

  const LEGACY_A = { 1: 1, 2: 2, 3: 3, 5: 7, 6: 8, 7: 9, 9: 4, 10: 5, 11: 6 };

  function styleState(st) {
    return {
      font: st.fontname, size: st.fontsize, bold: st.bold, italic: st.italic, underline: st.underline, strike: st.strike,
      c1: S.assColorToRgba(st.primary), c3: S.assColorToRgba(st.outline), c4: S.assColorToRgba(st.back),
      bord: st.outlineW, shad: st.shadow, sx: st.scaleX, sy: st.scaleY, sp: st.spacing,
    };
  }

  function parseArgs(s) {
    return s.replace(/^\(|\)$/g, '').split(',').map(x => x.trim());
  }

  /** Converte o texto de um evento em { runs:[{text,state}], line:{an,pos,move,fad,frz,q} } */
  function layout(ev, proj) {
    const styles = proj.styles;
    const baseStyle = styles.find(s => s.name === ev.style) || styles[0] || S.defaultStyle();
    let st = styleState(baseStyle);
    const line = { an: baseStyle.alignment, pos: null, move: null, fad: null, frz: baseStyle.angle || 0, q: proj.info.WrapStyle || 0, style: baseStyle, box: baseStyle.borderStyle === 3 };
    const runs = [];
    let drawing = false;
    const re = /\{([^}]*)\}|([^{]+)|(\{)/g;
    let m;
    const text = ev.text;
    while ((m = re.exec(text))) {
      if (m[1] != null) {
        const tagRe = /\\(\d?[a-z]+)(\([^)]*\)?|[^\\]*)/gi;
        let t;
        while ((t = tagRe.exec(m[1]))) {
          const rawName = t[1];
          let name = rawName.toLowerCase();
          let arg = (t[2] || '').trim();
          // \fnNomeDaFonte e \rNomeDoEstilo: o nome vem colado na tag
          if (/^fn./i.test(rawName)) { arg = (rawName.slice(2) + (t[2] || '')).trim(); name = 'fn'; }
          else if (/^r./i.test(rawName)) { arg = (rawName.slice(1) + (t[2] || '')).trim(); name = 'r'; }
          const num = parseFloat(arg);
          switch (name) {
            case 'b': st.bold = arg === '' ? baseStyle.bold : (num === 1 || num >= 500); break;
            case 'i': st.italic = arg === '' ? baseStyle.italic : num === 1; break;
            case 'u': st.underline = arg === '' ? baseStyle.underline : num === 1; break;
            case 's': st.strike = arg === '' ? baseStyle.strike : num === 1; break;
            case 'fn': st.font = arg || baseStyle.fontname; break;
            case 'fs': if (!isNaN(num)) st.size = /^[+-]/.test(arg) ? st.size * (1 + num / 10) : num; else st.size = baseStyle.fontsize; break;
            case 'fscx': st.sx = isNaN(num) ? baseStyle.scaleX : num; break;
            case 'fscy': st.sy = isNaN(num) ? baseStyle.scaleY : num; break;
            case 'fsp': st.sp = isNaN(num) ? baseStyle.spacing : num; break;
            case 'bord': case 'xbord': case 'ybord': st.bord = isNaN(num) ? baseStyle.outlineW : num; break;
            case 'shad': case 'xshad': case 'yshad': st.shad = isNaN(num) ? baseStyle.shadow : num; break;
            case 'c': case '1c': st.c1 = arg ? Object.assign(S.overrideColorToRgb(arg), { a: st.c1.a }) : S.assColorToRgba(baseStyle.primary); break;
            case '3c': st.c3 = arg ? Object.assign(S.overrideColorToRgb(arg), { a: st.c3.a }) : S.assColorToRgba(baseStyle.outline); break;
            case '4c': st.c4 = arg ? Object.assign(S.overrideColorToRgb(arg), { a: st.c4.a }) : S.assColorToRgba(baseStyle.back); break;
            case '2c': break;
            case 'alpha': {
              const a = alphaVal(arg);
              st.c1 = { ...st.c1, a }; st.c3 = { ...st.c3, a }; st.c4 = { ...st.c4, a: Math.min(a, st.c4.a) };
              break;
            }
            case '1a': st.c1 = { ...st.c1, a: alphaVal(arg) }; break;
            case '3a': st.c3 = { ...st.c3, a: alphaVal(arg) }; break;
            case '4a': st.c4 = { ...st.c4, a: alphaVal(arg) }; break;
            case 'an': if (num >= 1 && num <= 9) line.an = num; break;
            case 'a': if (LEGACY_A[num]) line.an = LEGACY_A[num]; break;
            case 'pos': { const a = parseArgs(arg).map(Number); if (a.length >= 2 && !line.pos) line.pos = { x: a[0], y: a[1] }; break; }
            case 'move': {
              const a = parseArgs(arg).map(Number);
              if (a.length >= 4 && !line.move) line.move = { x1: a[0], y1: a[1], x2: a[2], y2: a[3], t1: a[4] || 0, t2: a[5] || 0 };
              break;
            }
            case 'fad': { const a = parseArgs(arg).map(Number); if (a.length >= 2) line.fad = { t1: a[0], t2: a[1] }; break; }
            case 'fade': {
              const a = parseArgs(arg).map(Number);
              if (a.length >= 7) line.fad = { t1: a[4] - a[3], t2: a[6] - a[5] };
              break;
            }
            case 'frz': case 'fr': line.frz = isNaN(num) ? 0 : num; break;
            case 'q': line.q = num; break;
            case 'p': drawing = num > 0; break;
            case 'r': {
              const ns = arg ? styles.find(s => s.name === arg) : baseStyle;
              st = styleState(ns || baseStyle);
              break;
            }
            default: break; // \k, \blur, \be, \t, \clip etc. são ignorados na prévia
          }
        }
      } else {
        const raw = m[2] != null ? m[2] : m[3];
        if (drawing) continue;
        runs.push({ text: raw, st: { ...st, c1: { ...st.c1 }, c3: { ...st.c3 }, c4: { ...st.c4 } } });
      }
    }
    return { runs, line };
  }

  function alphaVal(arg) {
    const s = String(arg).replace(/&H/i, '').replace(/&/g, '');
    const v = parseInt(s || '0', 16);
    return 1 - (isNaN(v) ? 0 : Math.min(255, v)) / 255;
  }

  function esc(s) {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function runHTML(run, box) {
    const s = run.st;
    let txt = esc(run.text)
      .replace(/\\N/g, '<br>')
      .replace(/\\n/g, ' ')
      .replace(/\\h/g, '&nbsp;');
    const css = [
      `font-family:"${s.font}",Arial,sans-serif`,
      `font-size:${(s.size * FONT_K).toFixed(2)}px`,
      `font-weight:${s.bold ? 700 : 400}`,
      `font-style:${s.italic ? 'italic' : 'normal'}`,
      `color:${S.rgbaCss(s.c1)}`,
    ];
    const deco = [s.underline && 'underline', s.strike && 'line-through'].filter(Boolean).join(' ');
    if (deco) css.push(`text-decoration:${deco}`);
    if (s.sp) css.push(`letter-spacing:${s.sp}px`);
    if (!box && s.bord > 0) css.push(`-webkit-text-stroke:${(s.bord * 2).toFixed(2)}px ${S.rgbaCss(s.c3)}`);
    if (!box && s.shad > 0) css.push(`text-shadow:${s.shad}px ${s.shad}px 0 ${S.rgbaCss(s.c4)}`);
    if (box) css.push(`background:${S.rgbaCss(s.c3)};padding:0 ${s.bord}px;box-decoration-break:clone;-webkit-box-decoration-break:clone`);
    if (s.sx !== 100 || s.sy !== 100) {
      css.push(`display:inline-block;transform:scale(${s.sx / 100},${s.sy / 100});transform-origin:center bottom`);
      txt = txt.replace(/ /g, '&nbsp;');
    }
    return `<span style='${css.join(';')}'>${txt}</span>`;
  }

  class Renderer {
    constructor(host) {
      this.host = host;
      this.layer = document.createElement('div');
      this.layer.className = 'sub-layer';
      this.canvas = document.createElement('div');
      this.canvas.className = 'sub-canvas';
      this.layer.appendChild(this.canvas);
      host.appendChild(this.layer);
      this.key = '';
      this.dyn = [];
      this.anchors = {};
    }

    /** rect: {x,y,w,h} relativo ao host */
    setRect(rect, resX, resY) {
      const L = this.layer.style;
      L.left = rect.x + 'px'; L.top = rect.y + 'px'; L.width = rect.w + 'px'; L.height = rect.h + 'px';
      const C = this.canvas.style;
      C.width = resX + 'px'; C.height = resY + 'px';
      C.transform = `scale(${rect.w / resX}, ${rect.h / resY})`;
    }

    render(proj, t, visible = true) {
      if (!visible) { if (this.key) { this.canvas.innerHTML = ''; this.key = ''; } return; }
      const active = proj.events.filter(e => !e.comment && e.start <= t && e.end > t && e.text);
      active.sort((a, b) => a.layer - b.layer || a.start - b.start);
      const key = active.map(e => e.id + ':' + e.start + ':' + e.end + ':' + e.style + ':' + e.text + ':' + e.marginL + e.marginR + e.marginV).join('|') + '#' + proj.styles.length + JSON.stringify(proj.info.PlayResX) + this.styleVersion;
      if (key !== this.key) { this.build(proj, active); this.key = key; }
      this.update(t, proj);
    }

    invalidate() { this.key = ''; this.styleVersion = (this.styleVersion || 0) + 1; }

    build(proj, active) {
      const resX = proj.info.PlayResX, resY = proj.info.PlayResY;
      this.canvas.innerHTML = '';
      this.dyn = [];
      const anchors = {};
      for (const ev of active) {
        const { runs, line } = layout(ev, proj);
        if (!runs.length) continue;
        const st = line.style;
        const mL = ev.marginL || st.marginL, mR = ev.marginR || st.marginR, mV = ev.marginV || st.marginV;
        const el = document.createElement('div');
        el.className = 'sub-line';
        const col = (line.an - 1) % 3; // 0 esq, 1 centro, 2 dir
        const row = line.an >= 7 ? 0 : line.an >= 4 ? 1 : 2; // 0 topo, 1 meio, 2 baixo
        el.style.textAlign = ['left', 'center', 'right'][col];
        el.style.whiteSpace = line.q === 2 ? 'pre' : 'pre-wrap';
        if (line.q !== 2) el.style.textWrap = 'balance';
        el.innerHTML = runs.map(r => runHTML(r, line.box)).join('');
        if (line.pos || line.move) {
          el.classList.add('abs');
          el.style.maxWidth = (resX - mL - mR) + 'px';
          const tx = [0, -50, -100][col], ty = [0, -50, -100][row];
          this.canvas.appendChild(el);
          this.dyn.push({ el, ev, line, tx, ty });
        } else {
          const k = line.an;
          let a = anchors[k];
          if (!a) {
            a = document.createElement('div');
            a.className = 'sub-anchor';
            const s = a.style;
            s.left = mL + 'px'; s.right = mR + 'px';
            if (row === 0) { s.top = mV + 'px'; s.flexDirection = 'column'; }
            else if (row === 2) { s.bottom = mV + 'px'; s.flexDirection = 'column-reverse'; }
            else { s.top = '50%'; s.transform = 'translateY(-50%)'; s.flexDirection = 'column'; }
            s.alignItems = ['flex-start', 'center', 'flex-end'][col];
            anchors[k] = a;
            this.canvas.appendChild(a);
          }
          if (ev.marginL || ev.marginR) { el.style.marginLeft = (ev.marginL ? ev.marginL - st.marginL : 0) + 'px'; el.style.marginRight = (ev.marginR ? ev.marginR - st.marginR : 0) + 'px'; }
          if (line.frz) el.style.transform = `rotate(${-line.frz}deg)`;
          a.appendChild(el);
          this.dyn.push({ el, ev, line, anchored: true });
        }
      }
    }

    update(t) {
      for (const d of this.dyn) {
        const { el, ev, line } = d;
        const rel = t - ev.start, dur = ev.end - ev.start;
        let op = 1;
        if (line.fad) {
          if (line.fad.t1 > 0 && rel < line.fad.t1) op = rel / line.fad.t1;
          else if (line.fad.t2 > 0 && rel > dur - line.fad.t2) op = (dur - rel) / line.fad.t2;
        }
        el.style.opacity = Math.max(0, Math.min(1, op));
        if (d.anchored) continue;
        let x, y;
        if (line.move) {
          const mv = line.move;
          let t1 = mv.t1, t2 = mv.t2;
          if (!t1 && !t2) { t1 = 0; t2 = dur; }
          const k = rel <= t1 ? 0 : rel >= t2 ? 1 : (rel - t1) / (t2 - t1);
          x = mv.x1 + (mv.x2 - mv.x1) * k; y = mv.y1 + (mv.y2 - mv.y1) * k;
        } else { x = line.pos.x; y = line.pos.y; }
        el.style.left = x + 'px'; el.style.top = y + 'px';
        el.style.transformOrigin = `${-d.tx}% ${-d.ty}%`;
        el.style.transform = `translate(${d.tx}%, ${d.ty}%)` + (line.frz ? ` rotate(${-line.frz}deg)` : '');
      }
    }
  }

  global.SubRenderer = Renderer;
})(window);
