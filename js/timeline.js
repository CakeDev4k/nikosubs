/* =========================================================
   timeline.js — linha do tempo com forma de onda e blocos de legenda
   ========================================================= */
(function (global) {
  'use strict';

  const RULER_H = 22;
  const SCROLL_H = 10;
  const EDGE = 7;
  const PEAKS_PER_SEC = 200;
  const FFT_N = 512, HOP = 160, NB = 112; // espectro: 10 ms por coluna, 112 faixas (50 Hz – 8 kHz)

  function cssVar(name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }
  function fmtRuler(ms, step) {
    const s = ms / 1000;
    const m = Math.floor(s / 60), ss = s - m * 60;
    if (step < 1000) return `${m}:${ss.toFixed(1).padStart(4, '0')}`;
    return `${m}:${String(Math.floor(ss)).padStart(2, '0')}`;
  }

  class Timeline {
    constructor(host, api) {
      this.host = host;
      this.api = api;
      this.canvas = document.createElement('canvas');
      this.canvas.className = 'tl-canvas';
      host.appendChild(this.canvas);
      this.ctx = this.canvas.getContext('2d');
      this.viewStart = 0;
      this.msPerPx = 10; // zoom
      this.peaks = null; // Float32Array [min,max,min,max...]
      this.duration = 0;
      this.time = 0;
      this.dirty = true;
      this.drag = null;
      this.hover = null;
      this.follow = true;
      this.mode = 'wave';      // 'wave' | 'spec' | 'blocks'
      this.cuts = false;       // linhas de corte em cada início/fim
      this.showText = true;
      this.loading = null;     // { label, frac }
      this.pcm = null;
      this.spec = null;
      this.colors = {};
      this.readColors();
      new ResizeObserver(() => this.resize()).observe(host);
      this.bind();
      this.resize();
      const loop = () => { if (this.dirty) { this.dirty = false; this.draw(); } requestAnimationFrame(loop); };
      requestAnimationFrame(loop);
      this.ready = true;
    }

    readColors() {
      this.colors = {
        bg: cssVar('--wave-bg') || '#0a1016', wave: cssVar('--wave') || '#00a8e1', text: cssVar('--text'), dim: cssVar('--dim'),
        accent: cssVar('--accent'), border: cssVar('--border'), panel: cssVar('--panel-2'), warn: cssVar('--warn'), danger: cssVar('--danger'),
        ok: cssVar('--ok'),
      };
      this.lut = null; this.specKey = '';
      this.dirty = true;
    }

    resize() {
      const r = this.host.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      const w = Math.max(10, r.width), h = Math.max(10, r.height);
      const cw = Math.round(w * dpr), ch = Math.round(h * dpr);
      if (cw === this.canvas.width && ch === this.canvas.height && w === this.w && h === this.h) return;
      this.w = w; this.h = h;
      this.canvas.width = cw; this.canvas.height = ch;
      this.canvas.style.width = w + 'px'; this.canvas.style.height = h + 'px';
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      // mudar o tamanho do canvas apaga o desenho; esperar o próximo quadro para
      // redesenhar deixava um quadro vazio a cada passo do arraste do divisor (piscava).
      // O ResizeObserver roda antes da pintura, então desenhar aqui não deixa buraco.
      if (this.ready) { this.dirty = false; this.draw(); } else this.dirty = true;
    }

    /* ---------- dados ---------- */
    /** áudio mono (Float32Array) para forma de onda e espectro */
    setPCM(pcm, sampleRate) {
      this.spec = null; this.specKey = '';
      if (!pcm) { this.peaks = null; this.pcm = null; this.dirty = true; return; }
      this.pcm = pcm; this.sr = sampleRate;
      this.peaks = global.MediaAudio.peaksOf(pcm, sampleRate, PEAKS_PER_SEC);
      let mx = 0.0001; for (let i = 1; i < this.peaks.length; i += 2) if (this.peaks[i] > mx) mx = this.peaks[i];
      this.duration = Math.max(this.duration, pcm.length / sampleRate * 1000);
      this.dirty = true;
    }
    setLoading(label, frac) { this.loading = label ? { label, frac } : null; this.dirty = true; }
    setMode(m) { this.mode = m; this.specKey = ''; this.dirty = true; }
    setDuration(ms) { if (ms && isFinite(ms)) { this.duration = ms; this.dirty = true; } }
    setTime(ms, playing) {
      this.time = ms;
      if (playing && this.follow && !this.drag) {
        const viewW = this.w * this.msPerPx;
        if (ms > this.viewStart + viewW * 0.92 || ms < this.viewStart) this.viewStart = Math.max(0, ms - viewW * 0.08);
      }
      this.dirty = true;
    }
    totalMs() {
      const evs = this.api.events();
      const lastEnd = evs.reduce((m, e) => Math.max(m, e.end), 0);
      return Math.max(this.duration, lastEnd + 2000, 10000);
    }

    /* ---------- conversões ---------- */
    x2t(x) { return this.viewStart + x * this.msPerPx; }
    t2x(t) { return (t - this.viewStart) / this.msPerPx; }
    clampView() {
      const max = Math.max(0, this.totalMs() - this.w * this.msPerPx * 0.5);
      this.viewStart = Math.max(0, Math.min(this.viewStart, max));
    }
    zoom(factor, anchorX = this.w / 2) {
      const t = this.x2t(anchorX);
      this.msPerPx = Math.max(0.5, Math.min(400, this.msPerPx * factor));
      this.viewStart = t - anchorX * this.msPerPx;
      this.clampView();
      this.dirty = true;
    }
    ensureVisible(s, e) {
      const viewW = this.w * this.msPerPx;
      if (e - s > viewW * 0.9) { this.msPerPx = Math.min(400, (e - s) / (this.w * 0.8)); }
      const vw = this.w * this.msPerPx;
      if (s < this.viewStart || e > this.viewStart + vw) this.viewStart = Math.max(0, s - (vw - (e - s)) / 2);
      this.dirty = true;
    }

    /* ---------- lanes para sobreposição ---------- */
    lanes(evs) {
      const sorted = evs.filter(e => !e.comment).slice().sort((a, b) => a.start - b.start);
      const ends = [];
      const map = new Map();
      for (const e of sorted) {
        let lane = ends.findIndex(t => t <= e.start);
        if (lane < 0) { lane = ends.length; ends.push(0); }
        ends[lane] = e.end;
        map.set(e.id, lane);
      }
      return { map, count: Math.max(1, Math.min(4, ends.length)) };
    }

    blockRect(e, lanes) {
      const top = RULER_H + 4, bottom = this.h - SCROLL_H - 4;
      const lane = Math.min(lanes.map.get(e.id) || 0, lanes.count - 1);
      const lh = (bottom - top) / lanes.count;
      return { x: this.t2x(e.start), y: top + lane * lh, w: (e.end - e.start) / this.msPerPx, h: lh - 2 };
    }

    hit(x, y) {
      if (y < RULER_H) return { zone: 'ruler' };
      if (y > this.h - SCROLL_H) return { zone: 'scroll' };
      const evs = this.api.events();
      const lanes = this.lanes(evs);
      const sel = this.api.selected();
      // prioriza selecionados
      const cands = evs.filter(e => !e.comment).sort((a, b) => (sel.has(b.id) ? 1 : 0) - (sel.has(a.id) ? 1 : 0));
      for (const e of cands) {
        const r = this.blockRect(e, lanes);
        if (x >= r.x - EDGE && x <= r.x + r.w + EDGE && y >= r.y && y <= r.y + r.h) {
          if (Math.abs(x - r.x) <= EDGE && r.w > 4) return { zone: 'start', ev: e };
          if (Math.abs(x - (r.x + r.w)) <= EDGE) return { zone: 'end', ev: e };
          if (x >= r.x && x <= r.x + r.w) return { zone: 'body', ev: e };
        }
      }
      return { zone: 'empty' };
    }

    snap(t, excludeId, alt) {
      if (alt) return t;
      const th = 8 * this.msPerPx;
      let best = t, bd = th;
      const consider = v => { const d = Math.abs(v - t); if (d < bd) { bd = d; best = v; } };
      consider(this.time);
      for (const e of this.api.events()) {
        if (e.id === excludeId || e.comment) continue;
        if (Math.abs(e.start - t) < th * 3 || Math.abs(e.end - t) < th * 3) { consider(e.start); consider(e.end); }
      }
      return Math.round(best / 10) * 10;
    }

    /* ---------- eventos de mouse ---------- */
    bind() {
      const c = this.canvas;
      const pos = ev => { const r = c.getBoundingClientRect(); return { x: ev.clientX - r.left, y: ev.clientY - r.top }; };

      c.addEventListener('mousedown', ev => {
        if (ev.button === 2) return;
        const p = pos(ev);
        // botão do meio (roda): clicar e arrastar move a linha do tempo
        if (ev.button === 1) {
          this.drag = { type: 'pan', x0: p.x, v0: this.viewStart };
          this.follow = false; clearTimeout(this._ft);
          c.style.cursor = 'grabbing';
          ev.preventDefault();
          return;
        }
        const h = this.hit(p.x, p.y);
        const t = this.x2t(p.x);
        if (h.zone === 'scroll') {
          const total = this.totalMs();
          const vw = this.w * this.msPerPx;
          const tt = (p.x / this.w) * total;
          this.viewStart = tt - vw / 2; this.clampView();
          this.drag = { type: 'scroll' };
        } else if (h.zone === 'ruler') {
          this.api.seek(Math.max(0, t));
          this.drag = { type: 'seek' };
        } else if (h.zone === 'start' || h.zone === 'end') {
          this.api.select(h.ev.id, ev);
          this.drag = { type: h.zone, ev: h.ev, orig: { start: h.ev.start, end: h.ev.end }, x0: p.x, moved: false };
        } else if (h.zone === 'body') {
          this.api.select(h.ev.id, ev);
          this.drag = { type: 'move', ev: h.ev, orig: { start: h.ev.start, end: h.ev.end }, t0: t, x0: p.x, moved: false };
        } else {
          this.drag = { type: 'create', t0: Math.max(0, t), x0: p.x, moved: false };
        }
        this.dirty = true;
        ev.preventDefault();
      });

      window.addEventListener('mousemove', ev => {
        const p = pos(ev);
        const d = this.drag;
        if (!d) {
          if (ev.target !== c) return;
          const h = this.hit(p.x, p.y);
          c.style.cursor = h.zone === 'start' || h.zone === 'end' ? 'ew-resize' : h.zone === 'body' ? 'grab' : h.zone === 'ruler' || h.zone === 'scroll' ? 'pointer' : 'crosshair';
          const hv = { x: p.x, id: h.ev ? h.ev.id : null };
          if (!this.hover || this.hover.x !== hv.x) { this.hover = hv; this.dirty = true; }
          return;
        }
        const t = this.x2t(p.x);
        if (Math.abs(p.x - (d.x0 ?? p.x)) > 3) d.moved = true;
        if (d.type === 'pan') {
          this.viewStart = d.v0 - (p.x - d.x0) * this.msPerPx; this.clampView();
          this.dirty = true;
          return;
        }
        if (d.type === 'scroll') {
          const total = this.totalMs(); const vw = this.w * this.msPerPx;
          this.viewStart = (p.x / this.w) * total - vw / 2; this.clampView();
        } else if (d.type === 'seek') {
          this.api.seek(Math.max(0, t));
        } else if (d.type === 'start' && d.moved) {
          const s = Math.min(this.snap(t, d.ev.id, ev.altKey), d.ev.end - 10);
          this.api.change(d.ev, { start: Math.max(0, s), end: d.ev.end }, false);
        } else if (d.type === 'end' && d.moved) {
          const e = Math.max(this.snap(t, d.ev.id, ev.altKey), d.ev.start + 10);
          this.api.change(d.ev, { start: d.ev.start, end: e }, false);
        } else if (d.type === 'move' && d.moved) {
          let s = d.orig.start + (t - d.t0);
          const len = d.orig.end - d.orig.start;
          const ss = this.snap(s, d.ev.id, ev.altKey), se = this.snap(s + len, d.ev.id, ev.altKey);
          if (ss !== s) s = ss; else if (se !== s + len) s = se - len;
          s = Math.max(0, Math.round(s / 10) * 10);
          this.api.change(d.ev, { start: s, end: s + len }, false);
          c.style.cursor = 'grabbing';
        } else if (d.type === 'create') {
          d.t1 = Math.max(0, t);
        }
        // auto-rolagem nas bordas
        if (d.type !== 'scroll' && d.type !== 'seek') {
          if (p.x > this.w - 20) this.viewStart += 8 * this.msPerPx;
          else if (p.x < 20) this.viewStart -= 8 * this.msPerPx;
          this.clampView();
        }
        this.dirty = true;
      });

      window.addEventListener('mouseup', ev => {
        const d = this.drag;
        if (!d) return;
        this.drag = null;
        if (d.type === 'pan') { c.style.cursor = ''; this._ft = setTimeout(() => this.follow = true, 2500); return; }
        if ((d.type === 'start' || d.type === 'end' || d.type === 'move') && d.moved) {
          this.api.change(d.ev, { start: d.ev.start, end: d.ev.end }, true, d.orig);
        } else if (d.type === 'create') {
          if (d.moved && d.t1 != null && Math.abs(d.t1 - d.t0) > 100) {
            const s = Math.min(d.t0, d.t1), e = Math.max(d.t0, d.t1);
            this.api.createRange(this.snap(s, null, ev.altKey), this.snap(e, null, ev.altKey));
          } else {
            this.api.seek(d.t0);
          }
        } else if (d.type === 'move' && !d.moved) {
          // clique simples num bloco: leva o vídeo até o início dele
          this.api.seek(d.ev.start, true);
        }
        this.dirty = true;
      });

      c.addEventListener('dblclick', ev => {
        const p = pos(ev);
        const h = this.hit(p.x, p.y);
        if (h.ev) this.api.playEvent(h.ev);
      });

      c.addEventListener('contextmenu', ev => {
        ev.preventDefault();
        const p = pos(ev);
        const h = this.hit(p.x, p.y);
        this.api.contextMenu(ev, h.ev || null, this.x2t(p.x));
      });

      // sem a rolagem automática do navegador no clique do meio
      c.addEventListener('auxclick', ev => { if (ev.button === 1) ev.preventDefault(); });

      c.addEventListener('mouseleave', () => { this.hover = null; this.dirty = true; });

      c.addEventListener('wheel', ev => {
        ev.preventDefault();
        const p = pos(ev);
        if (ev.ctrlKey || ev.metaKey) this.zoom(ev.deltaY > 0 ? 1.18 : 1 / 1.18, p.x);
        else {
          // roda para cima/baixo ou para os lados move no tempo (linhas e páginas viram pixels)
          let d = Math.abs(ev.deltaX) > Math.abs(ev.deltaY) ? ev.deltaX : ev.deltaY;
          if (ev.deltaMode === 1) d *= 40; else if (ev.deltaMode === 2) d *= this.w;
          this.viewStart += d * this.msPerPx * 0.8;
          this.clampView();
          this.follow = false;
          clearTimeout(this._ft); this._ft = setTimeout(() => this.follow = true, 2500);
        }
        this.dirty = true;
      }, { passive: false });
    }

    /* ---------- desenho ---------- */
    draw() {
      const ctx = this.ctx, w = this.w, h = this.h, C = this.colors;
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = C.bg; ctx.fillRect(0, 0, w, h);

      const waveTop = RULER_H, waveBot = h - SCROLL_H;
      const mid = (waveTop + waveBot) / 2, amp = (waveBot - waveTop) / 2 - 2;

      // forma de onda / espectro
      if (this.mode === 'spec' && this.pcm) {
        this.drawSpec(ctx, waveTop, waveBot - waveTop);
      } else if (this.mode === 'blocks') {
        ctx.strokeStyle = C.border; ctx.globalAlpha = 0.5;
        ctx.beginPath(); ctx.moveTo(0, mid + 0.5); ctx.lineTo(w, mid + 0.5); ctx.stroke();
        ctx.globalAlpha = 1;
      } else if (this.peaks) {
        ctx.fillStyle = C.wave; ctx.globalAlpha = 0.55;
        const p = this.peaks, n = p.length / 2;
        const ppm = PEAKS_PER_SEC / 1000;
        ctx.beginPath();
        for (let x = 0; x < w; x++) {
          const i0 = Math.floor(this.x2t(x) * ppm), i1 = Math.max(i0 + 1, Math.floor(this.x2t(x + 1) * ppm));
          if (i0 >= n || i1 <= 0) continue;
          let mn = 0, mx = 0;
          for (let i = Math.max(0, i0); i < Math.min(n, i1); i++) { if (p[i * 2] < mn) mn = p[i * 2]; if (p[i * 2 + 1] > mx) mx = p[i * 2 + 1]; }
          ctx.rect(x, mid - mx * amp, 1, Math.max(1, (mx - mn) * amp));
        }
        ctx.fill();
        ctx.globalAlpha = 1;
      } else {
        ctx.strokeStyle = C.border; ctx.globalAlpha = 0.7;
        ctx.beginPath(); ctx.moveTo(0, mid + 0.5); ctx.lineTo(w, mid + 0.5); ctx.stroke();
        ctx.globalAlpha = 1;
      }

      // carregando o áudio
      if (this.loading && !this.peaks) {
        const L = this.loading, bw = Math.min(320, w - 40), bx = (w - bw) / 2, by = mid + 6;
        ctx.fillStyle = C.text; ctx.globalAlpha = 0.85; ctx.font = '12px Inter, system-ui, sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
        ctx.fillText(L.label + (L.frac != null ? ` ${Math.round(L.frac * 100)}%` : '…'), w / 2, mid - 4);
        ctx.textAlign = 'left';
        ctx.globalAlpha = 1; ctx.fillStyle = C.panel; roundRect(ctx, bx, by, bw, 4, 2); ctx.fill();
        ctx.fillStyle = C.accent;
        if (L.frac != null) { roundRect(ctx, bx, by, Math.max(4, bw * L.frac), 4, 2); ctx.fill(); }
        else { const ph = (performance.now() / 1200) % 1; roundRect(ctx, bx + (bw - bw * 0.3) * ph, by, bw * 0.3, 4, 2); ctx.fill(); this.dirty = true; }
      }

      // régua
      ctx.fillStyle = C.panel; ctx.fillRect(0, 0, w, RULER_H);
      const steps = [100, 250, 500, 1000, 2000, 5000, 10000, 15000, 30000, 60000, 120000, 300000, 600000];
      const step = steps.find(s => s / this.msPerPx >= 70) || 600000;
      const t0 = Math.floor(this.viewStart / step) * step;
      ctx.font = '11px Inter, system-ui, sans-serif';
      ctx.textBaseline = 'middle';
      for (let t = t0; t < this.x2t(w); t += step) {
        const x = Math.round(this.t2x(t)) + 0.5;
        ctx.strokeStyle = C.dim; ctx.globalAlpha = 0.5;
        ctx.beginPath(); ctx.moveTo(x, RULER_H - 8); ctx.lineTo(x, RULER_H); ctx.stroke();
        ctx.globalAlpha = 0.08; ctx.beginPath(); ctx.moveTo(x, RULER_H); ctx.lineTo(x, waveBot); ctx.stroke();
        ctx.globalAlpha = 0.85; ctx.fillStyle = C.dim;
        ctx.fillText(fmtRuler(t, step), x + 4, RULER_H / 2 - 1);
        // subdivisões
        ctx.globalAlpha = 0.35;
        for (let k = 1; k < 5; k++) {
          const xx = Math.round(this.t2x(t + step * k / 5)) + 0.5;
          ctx.beginPath(); ctx.moveTo(xx, RULER_H - 4); ctx.lineTo(xx, RULER_H); ctx.stroke();
        }
      }
      ctx.globalAlpha = 1;

      // blocos
      const evs = this.api.events();
      const sel = this.api.selected();
      const cur = this.api.current();
      const lanes = this.lanes(evs);
      const vEnd = this.x2t(w);
      ctx.font = '12px Inter, system-ui, sans-serif';
      const blocksOnly = this.mode === 'blocks';
      for (const e of evs) {
        if (e.comment || e.end < this.viewStart || e.start > vEnd) continue;
        const r = this.blockRect(e, lanes);
        const isSel = sel.has(e.id), isCur = cur && cur.id === e.id;
        const rad = Math.min(6, r.w / 2);
        const col = this.api.colorOf ? this.api.colorOf(e) : null;
        ctx.globalAlpha = col ? (isSel ? 0.55 : 0.32) : (isSel ? 0.32 : blocksOnly ? 0.22 : 0.16);
        ctx.fillStyle = col || (isSel ? C.accent : C.text);
        roundRect(ctx, r.x, r.y, Math.max(2, r.w), r.h, rad); ctx.fill();
        ctx.globalAlpha = 1;
        ctx.lineWidth = isCur ? 2 : 1;
        ctx.strokeStyle = isSel ? C.accent : (col || C.dim);
        roundRect(ctx, r.x + 0.5, r.y + 0.5, Math.max(1, r.w - 1), r.h - 1, rad); ctx.stroke();
        // alças
        if (isSel) {
          ctx.fillStyle = C.accent;
          ctx.fillRect(r.x, r.y + r.h / 2 - 10, 3, 20);
          ctx.fillRect(r.x + r.w - 3, r.y + r.h / 2 - 10, 3, 20);
        }
        if (this.showText && r.w > 30) {
          ctx.save();
          ctx.beginPath(); ctx.rect(r.x + 6, r.y, r.w - 12, r.h); ctx.clip();
          ctx.fillStyle = C.text; ctx.globalAlpha = isSel ? 1 : 0.85;
          const plain = global.Subs.stripTags(e.text);
          if (blocksOnly) {
            const lines = wrapLines(ctx, plain || '(vazio)', r.w - 14, Math.max(1, Math.floor((r.h - 6) / 15)));
            lines.forEach((ln, i) => ctx.fillText(ln, r.x + 7, r.y + 11 + i * 15));
          } else {
            ctx.fillText(plain.replace(/\n/g, ' ⏎ ') || '(vazio)', r.x + 7, r.y + Math.min(r.h / 2, 14));
          }
          ctx.restore();
        }
      }
      // linhas de corte
      if (this.cuts) {
        ctx.lineWidth = 1;
        for (const e of evs) {
          if (e.comment || e.end < this.viewStart || e.start > vEnd) continue;
          const xs = Math.round(this.t2x(e.start)) + 0.5, xe = Math.round(this.t2x(e.end)) + 0.5;
          ctx.strokeStyle = C.accent; ctx.globalAlpha = 0.75;
          ctx.beginPath(); ctx.moveTo(xs, RULER_H); ctx.lineTo(xs, waveBot); ctx.stroke();
          ctx.strokeStyle = C.warn; ctx.globalAlpha = 0.6; ctx.setLineDash([3, 3]);
          ctx.beginPath(); ctx.moveTo(xe, RULER_H); ctx.lineTo(xe, waveBot); ctx.stroke();
          ctx.setLineDash([]);
        }
      }
      ctx.globalAlpha = 1;

      // faixa sendo criada
      const d = this.drag;
      if (d && d.type === 'create' && d.moved && d.t1 != null) {
        const x0 = this.t2x(Math.min(d.t0, d.t1)), x1 = this.t2x(Math.max(d.t0, d.t1));
        ctx.fillStyle = C.accent; ctx.globalAlpha = 0.25;
        ctx.fillRect(x0, waveTop, x1 - x0, waveBot - waveTop);
        ctx.globalAlpha = 1; ctx.strokeStyle = C.accent; ctx.setLineDash([4, 4]);
        ctx.strokeRect(x0 + 0.5, waveTop + 0.5, x1 - x0 - 1, waveBot - waveTop - 1); ctx.setLineDash([]);
        ctx.fillStyle = C.text;
        ctx.fillText(((Math.abs(d.t1 - d.t0)) / 1000).toFixed(2) + 's', x0 + 6, waveBot - 12);
      }

      // cursor do mouse
      if (this.hover && !this.drag) {
        ctx.strokeStyle = C.text; ctx.globalAlpha = 0.25;
        ctx.beginPath(); ctx.moveTo(this.hover.x + 0.5, RULER_H); ctx.lineTo(this.hover.x + 0.5, waveBot); ctx.stroke();
        ctx.globalAlpha = 1;
      }

      // cabeça de reprodução
      const px = Math.round(this.t2x(this.time)) + 0.5;
      if (px >= -2 && px <= w + 2) {
        ctx.strokeStyle = C.danger; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(px, 0); ctx.lineTo(px, waveBot); ctx.stroke();
        ctx.fillStyle = C.danger;
        ctx.beginPath(); ctx.moveTo(px - 6, 0); ctx.lineTo(px + 6, 0); ctx.lineTo(px, 8); ctx.closePath(); ctx.fill();
        ctx.lineWidth = 1;
      }

      // barra de rolagem / minimapa
      const total = this.totalMs();
      ctx.fillStyle = C.panel; ctx.fillRect(0, h - SCROLL_H, w, SCROLL_H);
      ctx.fillStyle = C.dim; ctx.globalAlpha = 0.35;
      for (const e of evs) { if (!e.comment) ctx.fillRect((e.start / total) * w, h - SCROLL_H + 6, Math.max(1, ((e.end - e.start) / total) * w), 3); }
      ctx.globalAlpha = 0.5; ctx.fillStyle = C.accent;
      const vx = (this.viewStart / total) * w, vw = Math.max(12, (w * this.msPerPx / total) * w);
      roundRect(ctx, vx, h - SCROLL_H + 1, vw, SCROLL_H - 2, 4); ctx.fill();
      ctx.globalAlpha = 1;
      ctx.fillStyle = C.danger; ctx.fillRect((this.time / total) * w, h - SCROLL_H, 2, SCROLL_H);
    }
  }

  /* ---------- espectro ---------- */
  Timeline.prototype.initSpec = function () {
    if (this.spec || !this.pcm) return this.spec;
    const cols = Math.ceil(this.pcm.length / HOP);
    const win = new Float32Array(FFT_N); for (let i = 0; i < FFT_N; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (FFT_N - 1));
    const bits = Math.log2(FFT_N), rev = new Uint16Array(FFT_N);
    for (let i = 0; i < FFT_N; i++) { let r = 0; for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b); rev[i] = r; }
    const cos = new Float32Array(FFT_N / 2), sin = new Float32Array(FFT_N / 2);
    for (let k = 0; k < FFT_N / 2; k++) { cos[k] = Math.cos(2 * Math.PI * k / FFT_N); sin[k] = Math.sin(2 * Math.PI * k / FFT_N); }
    const binHz = this.sr / FFT_N, r0 = new Uint16Array(NB), r1 = new Uint16Array(NB), top = Math.min(8000, this.sr / 2);
    for (let r = 0; r < NB; r++) {
      const f0 = 50 * Math.pow(top / 50, r / NB), f1 = 50 * Math.pow(top / 50, (r + 1) / NB);
      r0[r] = Math.max(1, Math.floor(f0 / binHz)); r1[r] = Math.min(FFT_N / 2, Math.max(r0[r] + 1, Math.ceil(f1 / binHz)));
    }
    let mx = 0.0001; const p = this.pcm; for (let i = 0; i < p.length; i += 7) { const v = Math.abs(p[i]); if (v > mx) mx = v; }
    this.spec = { cols, data: new Uint8Array(cols * NB), done: new Uint8Array(cols), win, rev, cos, sin, r0, r1,
      re: new Float32Array(FFT_N), im: new Float32Array(FFT_N), pw: new Float32Array(FFT_N / 2 + 1), gain: 20 * Math.log10(1 / mx) };
    return this.spec;
  };
  Timeline.prototype.specCol = function (c) {
    const S = this.spec;
    if (S.done[c]) return;
    S.done[c] = 1;
    const p = this.pcm, start = c * HOP - FFT_N / 2, re = S.re, im = S.im;
    for (let i = 0; i < FFT_N; i++) { const j = start + i; re[S.rev[i]] = (j >= 0 && j < p.length ? p[j] : 0) * S.win[i]; im[S.rev[i]] = 0; }
    for (let size = 2; size <= FFT_N; size <<= 1) {
      const half = size >> 1, step = FFT_N / size;
      for (let i = 0; i < FFT_N; i += size) {
        for (let j = 0; j < half; j++) {
          const k = j * step, a = i + j, b = a + half;
          const tr = re[b] * S.cos[k] + im[b] * S.sin[k], ti = im[b] * S.cos[k] - re[b] * S.sin[k];
          re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
        }
      }
    }
    for (let b = 0; b <= FFT_N / 2; b++) S.pw[b] = re[b] * re[b] + im[b] * im[b];
    const base = c * NB;
    for (let r = 0; r < NB; r++) {
      let m = 0; for (let b = S.r0[r]; b < S.r1[r]; b++) if (S.pw[b] > m) m = S.pw[b];
      const db = 10 * Math.log10(m + 1e-12) + S.gain;
      S.data[base + r] = Math.max(0, Math.min(255, Math.round((db + 25) / 70 * 255)));
    }
  };
  Timeline.prototype.buildLut = function () {
    const C = this.colors;
    const hex = h => { h = (h || '#000').trim().replace('#', ''); if (h.length === 3) h = h.split('').map(x => x + x).join(''); return [parseInt(h.slice(0, 2), 16) || 0, parseInt(h.slice(2, 4), 16) || 0, parseInt(h.slice(4, 6), 16) || 0]; };
    const stops = [[0, hex(C.bg)], [0.35, hex(C.wave).map((v, i) => Math.round(v * 0.45 + hex(C.bg)[i] * 0.55))], [0.62, hex(C.wave)], [0.85, [255, 214, 110]], [1, [255, 255, 255]]];
    const lut = new Uint8ClampedArray(256 * 4);
    for (let i = 0; i < 256; i++) {
      const t = i / 255; let k = 0; while (k < stops.length - 2 && t > stops[k + 1][0]) k++;
      const [ta, ca] = stops[k], [tb, cb] = stops[k + 1], f = (t - ta) / (tb - ta);
      for (let c = 0; c < 3; c++) lut[i * 4 + c] = ca[c] + (cb[c] - ca[c]) * f;
      lut[i * 4 + 3] = 255;
    }
    this.lut = lut;
  };
  Timeline.prototype.drawSpec = function (ctx, y0, bandH) {
    const S = this.initSpec(); if (!S) return;
    if (!this.lut) this.buildLut();
    const W = Math.max(1, Math.floor(this.w)), H = Math.max(1, Math.floor(bandH));
    const key = [this.viewStart, this.msPerPx, W, H].join('|');
    if (!this.specCan) this.specCan = document.createElement('canvas');
    const can = this.specCan;
    if (key !== this.specKey) {
      if (can.width !== W || can.height !== H) { can.width = W; can.height = H; this.specImg = null; }
      const cx = can.getContext('2d');
      const img = this.specImg || (this.specImg = cx.createImageData(W, H));
      const d = img.data, lut = this.lut, rowOf = new Uint16Array(H);
      for (let y = 0; y < H; y++) rowOf[y] = NB - 1 - Math.min(NB - 1, Math.floor(y * NB / H));
      const colMs = HOP / this.sr * 1000;
      for (let x = 0; x < W; x++) {
        const c = Math.floor(this.x2t(x + 0.5) / colMs);
        const inside = c >= 0 && c < S.cols;
        if (inside) this.specCol(c);
        for (let y = 0; y < H; y++) {
          const v = inside ? S.data[c * NB + rowOf[y]] : 0, o = (y * W + x) * 4;
          d[o] = lut[v * 4]; d[o + 1] = lut[v * 4 + 1]; d[o + 2] = lut[v * 4 + 2]; d[o + 3] = 255;
        }
      }
      cx.putImageData(img, 0, 0);
      this.specKey = key;
    }
    ctx.drawImage(can, 0, y0, this.w, bandH);
  };

  function wrapLines(ctx, text, maxW, maxLines) {
    const out = [];
    for (const para of text.split('\n')) {
      let line = '';
      for (const w of para.split(/\s+/)) {
        const t = line ? line + ' ' + w : w;
        if (ctx.measureText(t).width > maxW && line) { out.push(line); line = w; } else line = t;
      }
      out.push(line);
    }
    if (out.length > maxLines) { const cut = out.slice(0, maxLines); cut[maxLines - 1] += '…'; return cut; }
    return out;
  }

  function roundRect(ctx, x, y, w, h, r) {
    r = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }

  global.Timeline = Timeline;
})(window);
