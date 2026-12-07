/* =========================================================
   timing.js — tempo das legendas no estilo Prime Legendas
   - voz(): onde há fala no áudio (limiar local, quadros de 10 ms)
   - refinar(): corrige as bordas das palavras do Whisper pelo som
   - quebrar(): divide as palavras em legendas (programação dinâmica:
     não termina em "de", não separa "mostrar | você", respeita pausas,
     duração mínima/máxima e limite de letras)
   - estender()/tempos(): segura a legenda, adianta a entrada, fecha buracos
   - ajustarLinhas(): aplica o mesmo acabamento em legendas que já existem
   Tempos das palavras em segundos; das legendas do editor em ms.
   ========================================================= */
(function (global) {
  'use strict';
  const SR = 16000, PASSO = 0.01, H = 160;
  const PAD_I = 0.02, PAD_F = 0.04;

  /* ---------------- voz no áudio ---------------- */
  function pct(arr, p) {
    const a = Float32Array.from(arr).sort();
    if (!a.length) return 0;
    return a[Math.min(a.length - 1, Math.max(0, Math.round((a.length - 1) * p / 100)))];
  }
  function fecha(v, maxQ, valorBuraco) {
    const n = v.length;
    let k = 0;
    while (k < n) {
      if (v[k] !== valorBuraco) {
        let j = k;
        while (j < n && v[j] !== valorBuraco) j++;
        if (k > 0 && j < n && j - k <= maxQ) for (let x = k; x < j; x++) v[x] = valorBuraco;
        k = j;
      } else k++;
    }
  }
  /** Uint8Array (1 = voz) por quadro de 10 ms, ou null se o som não separa fala de pausa. */
  function voz(pcm) {
    if (!pcm) return null;
    const n = Math.floor(pcm.length / H);
    if (n < 20) return null;
    const db = new Float32Array(n);
    for (let q = 0; q < n; q++) {
      let s = 0;
      for (let k = q * H, e = k + H; k < e; k++) s += pcm[k] * pcm[k];
      db[q] = 10 * Math.log10(s / H + 1e-10);
    }
    // percentis com amostragem (arquivo de 40 min = 240 mil quadros)
    const passo = Math.max(1, Math.floor(n / 20000)), amostra = [];
    for (let q = 0; q < n; q += passo) amostra.push(db[q]);
    const piso = pct(amostra, 10);
    if (pct(amostra, 95) - piso < 12) return null; // música por baixo ou ruído alto
    const bloco = 100, viz = 4, tops = [];
    for (let k = 0; k < n; k += bloco) tops.push(pct(db.subarray(k, Math.min(n, k + bloco)), 95));
    const v = new Uint8Array(n);
    for (let b = 0; b < tops.length; b++) {
      let top = -Infinity;
      for (let x = Math.max(0, b - viz); x <= Math.min(tops.length - 1, b + viz); x++) top = Math.max(top, tops[x]);
      const lim = Math.min(piso + Math.max(6, 0.35 * (top - piso)), top - 6);
      for (let q = b * bloco, e = Math.min(n, q + bloco); q < e; q++) v[q] = db[q] > lim ? 1 : 0;
    }
    fecha(v, 3, 1); // oclusiva ("p", "t") no meio da palavra
    fecha(v, 2, 0); // clique solto
    return v;
  }

  /* ---------------- bordas das palavras pelo som ---------------- */
  const RESPIRO_MIN = 5, RESPIRO_ANTES = 0.25;
  function respiroNoComeco(v, a, b, antF, i) {
    if (i - antF > 0.08) return null;
    const lim = Math.min(b, a + Math.floor(RESPIRO_ANTES / PASSO) + 1, a + Math.floor((b - a) / 2) + 1);
    let j = a;
    while (j < lim && v[j]) j++;
    if (j >= lim) return null;
    let g = j;
    while (g < b && !v[g]) g++;
    if (g - j < RESPIRO_MIN || b - g < 4) return null;
    return [j, g];
  }
  /** ps: [{t, i, f}] em s — corrige só bordas que encostam em silêncio de verdade. */
  function refinar(ps, v) {
    if (!v || !ps.length) return ps;
    const n = v.length;
    const q = s => Math.min(n - 1, Math.max(0, Math.round(s / PASSO)));
    let antF = 0;
    for (let k = 0; k < ps.length; k++) {
      const p = ps[k], i = p.i, f = p.f;
      const proxI = k + 1 < ps.length ? ps[k + 1].i : n * PASSO;
      const a = q(i), b = Math.max(q(i) + 1, q(f));
      let ni = i, nf = f, r;
      if (!v[a]) {
        let j = a;
        while (j < b && !v[j]) j++;
        if (j < b && (j - a) * PASSO <= 1.0) ni = j * PASSO - PAD_I;
      } else if (k && (r = respiroNoComeco(v, a, b, ps[k - 1].f, i))) {
        ni = r[1] * PASSO - PAD_I;
        ps[k - 1].f = Math.min(ps[k - 1].f, r[0] * PASSO + PAD_F);
        antF = ps[k - 1].f;
      } else {
        let j = a;
        const lim = Math.max(q(antF), a - Math.floor(0.25 / PASSO));
        while (j > lim && v[j - 1]) j--;
        if (j > 0 && !v[j - 1]) ni = j * PASSO - PAD_I;
      }
      if (!v[b - 1]) {
        let j = b;
        while (j > a + 1 && !v[j - 1]) j--;
        if (j > a + 1 && (b - j) * PASSO <= 2.0) nf = j * PASSO + PAD_F;
      } else {
        let j = b;
        const lim = Math.min(q(proxI), b + Math.floor(0.25 / PASSO));
        while (j < lim && v[j]) j++;
        if (j < n && !v[j]) nf = j * PASSO + PAD_F;
      }
      ni = Math.max(ni, antF, 0);
      if (proxI > ni + 0.05) nf = Math.min(nf, proxI);
      if (nf - ni >= 0.05) { p.i = ni; p.f = nf; }
      antF = p.f;
    }
    return ps;
  }

  /* ---------------- quebra em legendas ---------------- */
  const FRACAS = new Set(('o a os as um uma uns umas de do da dos das em no na nos nas ao aos à às por pelo pela para pra pro com sem e ou que se ' +
    'meu minha meus minhas seu sua seus suas esse essa este esta aquele aquela muito mais não eu tu ele ela nós eles elas você vocês ' +
    'el la los las un una unos unas del al y o pero con sin mi tu su ' +
    'the an of in on at to for with from by and or but that if my your his her its our their this these those i you he she it we they is are was were be not very').split(' '));
  const limpa = s => s.toLowerCase().replace(/[^\p{L}\p{N}'-]/gu, '');
  const FIM_FRASE = /[.!?…]["')”]*$/;
  function custoQuebra(a, b) {
    if (FIM_FRASE.test(a.t)) return -6;
    let c = 0;
    if (/[,;:]$/.test(a.t)) c -= 3;
    else if (FRACAS.has(limpa(a.t))) c += 4;
    if (/^(e|mas|porque|que|quando|então|and|but|because|when|so|pero|porque|cuando)$/.test(limpa(b.t))) c -= 1;
    if (/^(to|you|me|it|him|us|them|of|lo|la|te|se|você|vocês)$/.test(limpa(b.t)) && !/[,;:]$/.test(a.t)) c += 2;
    return c - Math.min(3, Math.max(0, b.i - a.f) * 8);
  }
  const DUR_MAX = 6;
  const nova = ps => ({ palavras: ps, i: ps[0].i, f: Math.max(ps[ps.length - 1].f, ps[0].i + 0.04) });

  /** segura cada legenda `ms` depois da fala, sem passar da próxima; mínimo `minMs` na tela */
  function estender(ls, ms, minMs) {
    const dmin = minMs / 1000;
    return ls.map((l, k) => {
      const prox = ls[k + 1], lim = prox && prox.i > l.i ? prox.i : Infinity;
      const fala = l.palavras[l.palavras.length - 1].f;
      return Object.assign({}, l, { f: Math.max(l.i + 0.04, Math.min(Math.max(l.f, fala + ms / 1000, l.i + dmin), lim)) });
    });
  }

  /** o: { min, max, letras, pausa(ms), estender(ms), durMin(ms), flexivel } */
  function quebrar(palavras, o) {
    const blocos = [], out = [];
    const max = Math.max(1, o.max), min = Math.min(o.min, max), alvo = (min + max) / 2 + 0.5;
    const teto = o.flexivel && max > 1 ? max + 1 : max;
    const durMin = (o.durMin == null ? 700 : o.durMin) / 1000;
    for (const p of palavras) {
      const b = blocos[blocos.length - 1], u = b && b[b.length - 1];
      if (!u || (p.i - u.f) * 1000 >= o.pausa) blocos.push([p]); else b.push(p);
    }
    for (const b of blocos) {
      const n = b.length, melhor = [0], de = [0], cortes = [];
      for (let j = 1; j <= n; j++) {
        melhor[j] = Infinity;
        for (let k = 1, car = -1; k <= Math.min(teto, j); k++) {
          const i = j - k;
          car += b[i].t.length + 1;
          if (car > o.letras && k > 1) break;
          let c = melhor[i] + Math.abs(k - alvo) + (k < min ? 20 : 0) + (k > max ? 0.5 : 0) + (j < n ? custoQuebra(b[j - 1], b[j]) : 0);
          const dur = b[j - 1].f - b[i].i;
          if (dur > DUR_MAX) c += (dur - DUR_MAX) * 3;
          if (dur < durMin && n > 1) c += (durMin - dur) * 6;
          for (let x = i; x < j - 1; x++) if (FIM_FRASE.test(b[x].t)) c += 8; // ponto no meio lê mal
          if (c < melhor[j]) { melhor[j] = c; de[j] = i; }
        }
      }
      for (let j = n; j > 0; j = de[j]) cortes.unshift(nova(b.slice(de[j], j)));
      out.push(...cortes);
    }
    return estender(out, o.estender || 0, o.durMin == null ? 700 : o.durMin);
  }

  /** adianta a entrada e fecha buracos pequenos (o.adiantar, o.buraco em ms) */
  function tempos(ls, o) {
    const a = (o.adiantar || 0) / 1000, b = (o.buraco || 0) / 1000;
    const r = ls.map(l => Object.assign({}, l, { i: Math.max(0, l.i - a) }));
    for (let k = 0; k + 1 < r.length; k++) {
      const x = r[k], y = r[k + 1];
      if (y.i <= x.i) continue;
      if (x.f > y.i && ls[k].f <= ls[k + 1].i + 1e-6) x.f = y.i;
      else if (y.i > x.f && y.i - x.f < b) x.f = y.i;
    }
    return r;
  }

  /** palavras sem tempo próprio: repartidas pelas letras */
  function espalhar(texto, i, f) {
    const ts = texto.split(/\s+/).filter(Boolean);
    const tot = ts.reduce((n, t) => n + t.length, 0) || 1;
    let a = 0;
    return ts.map(t => { const p = { t, i: i + (f - i) * a / tot }; a += t.length; p.f = i + (f - i) * a / tot; return p; });
  }

  function breakLine(text, maxLine) {
    if (text.length <= maxLine) return text;
    // prefere quebrar depois de pontuação e nunca deixar "de" no fim da 1ª linha
    const mid = text.length / 2;
    let best = -1, bd = Infinity;
    for (let i = 1; i < text.length; i++) {
      if (text[i] !== ' ') continue;
      const antes = text.slice(0, i).split(' ').pop();
      let d = Math.abs(i - mid);
      if (/[,;:.!?…]$/.test(antes)) d -= 6;
      if (FRACAS.has(limpa(antes))) d += 8;
      if (Math.max(i, text.length - i - 1) > maxLine) d += 30;
      if (d < bd) { bd = d; best = i; }
    }
    return best > 0 ? text.slice(0, best) + '\\N' + text.slice(best + 1) : text;
  }

  /** palavras -> eventos {start, end, text} em ms */
  function palavrasParaLegendas(palavras, o, pcm) {
    let ps = palavras.filter(p => p.t && p.f > p.i - 1e-6).map(p => ({ t: p.t.trim(), i: p.i, f: Math.max(p.f, p.i + 0.02) })).filter(p => p.t);
    if (!ps.length) return [];
    if (o.som !== false && pcm) ps = refinar(ps, voz(pcm));
    const ls = tempos(quebrar(ps, o), o);
    return ls.map(l => ({
      start: Math.round(l.i * 1000), end: Math.round(l.f * 1000),
      text: breakLine(l.palavras.map(p => p.t).join(' ').replace(/\s+([,.!?;:…])/g, '$1'), o.maxLine || 42),
    })).filter(e => e.end > e.start);
  }

  /* ---------------- legendas que já existem ---------------- */
  /**
   * evs: [{start, end}] ordenados (ms). o: { som, adiantar, segurar, buraco, durMin } (ms).
   * Devolve [{start, end}] na mesma ordem.
   */
  function ajustarLinhas(evs, o, pcm) {
    const v = o.som && pcm ? voz(pcm) : null;
    const n = v ? v.length : 0;
    const q = ms => Math.min(n - 1, Math.max(0, Math.round(ms / 10)));
    const out = evs.map(e => ({ start: e.start, end: e.end, fala: e.end }));
    if (v) out.forEach((e, k) => {
      const prev = out[k - 1], next = evs[k + 1];
      const a = q(e.start), b = Math.max(a + 1, q(e.end));
      // começo: dentro de silêncio -> anda até a voz; em voz -> volta até onde ela começou (até 250 ms)
      if (!v[a]) { let j = a; while (j < b && !v[j]) j++; if (j < b && (j - a) <= 100) e.start = j * 10 - 20; }
      else { let j = a; const lim = Math.max(prev ? q(prev.end) : 0, a - 25); while (j > lim && v[j - 1]) j--; if (j > 0 && !v[j - 1]) e.start = j * 10 - 20; }
      // fim: no silêncio -> volta até a última voz; em voz -> vai até o silêncio (até 250 ms)
      if (!v[b - 1]) { let j = b; while (j > a + 1 && !v[j - 1]) j--; if (j > a + 1 && (b - j) <= 200) e.end = j * 10 + 40; }
      else { let j = b; const lim = Math.min(next ? q(next.start) : n, b + 25); while (j < lim && v[j]) j++; if (j < n && !v[j]) e.end = j * 10 + 40; }
      if (prev && e.start < prev.end && evs[k - 1].end <= evs[k].start) e.start = Math.max(e.start, prev.end);
      if (e.end - e.start < 40) { e.start = evs[k].start; e.end = evs[k].end; }
      e.start = Math.max(0, Math.round(e.start)); e.end = Math.round(e.end); e.fala = e.end;
    });
    // segurar e duração mínima, sem invadir a próxima
    out.forEach((e, k) => {
      const next = out[k + 1], lim = next && next.start > e.start ? next.start : Infinity;
      e.end = Math.round(Math.max(e.start + 40, Math.min(Math.max(e.end, e.fala + (o.segurar || 0), e.start + (o.durMin || 0)), lim)));
    });
    // adiantar entrada e fechar buracos
    const r = tempos(out.map(e => ({ i: e.start / 1000, f: e.end / 1000 })), o);
    return r.map(x => ({ start: Math.round(x.i * 1000), end: Math.round(x.f * 1000) }));
  }

  /** tamanhos de legenda (como no Prime Legendas, mais o tradicional de 2 linhas) */
  const TAMANHOS = {
    trad: { label: 'Tradicional (até 2 linhas)', min: 3, max: 14, flexivel: true },
    '5-9': { label: '5 a 9 palavras', min: 5, max: 9, letras: 52, flexivel: true },
    '3-6': { label: '3 a 6', min: 3, max: 6, letras: 40, flexivel: true },
    '1-4': { label: 'Até 4', min: 1, max: 4, letras: 28, flexivel: true },
    '1-2': { label: 'Até 2', min: 1, max: 2, letras: 28, flexivel: true },
    '1-1': { label: '1 palavra', min: 1, max: 1, letras: 28, flexivel: false },
  };

  global.Timing = { voz, refinar, quebrar, estender, tempos, espalhar, breakLine, palavrasParaLegendas, ajustarLinhas, TAMANHOS };
})(window);
