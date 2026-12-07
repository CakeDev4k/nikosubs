/* =========================================================
   media.js — extrai o áudio de vídeos (de qualquer tamanho) como
   PCM mono 16 kHz, usado pela forma de onda, espectro e pela IA.

   Ordem de tentativas:
   1. MP4/MOV/M4A e MKV/WEBM: lê só o áudio do arquivo, em partes,
      e decodifica com WebCodecs (rápido e usa pouca memória).
   2. Web Audio (decodeAudioData) para arquivos de até ~1,2 GB.
   3. Conversor local com FFmpeg (servidor.js), se disponível.
   ========================================================= */
(function (global) {
  'use strict';

  const SR = 16000;
  const MB = 1048576;

  class Cancelled extends Error { constructor() { super('Cancelado'); this.cancelled = true; } }
  const DV = u => new DataView(u.buffer, u.byteOffset, u.byteLength);
  const str4 = (u, o) => String.fromCharCode(u[o], u[o + 1], u[o + 2], u[o + 3]);
  async function readAt(file, pos, len) {
    len = Math.max(0, Math.min(len, file.size - pos));
    return new Uint8Array(await file.slice(pos, pos + len).arrayBuffer());
  }
  // cede a vez ao navegador sem o atraso de setTimeout em abas de fundo
  const tick = () => new Promise(r => { const c = new MessageChannel(); c.port1.onmessage = () => r(); c.port2.postMessage(0); });

  /* ---------------- acumulador: PCM 16 kHz mono ---------------- */
  class Sink {
    constructor(durationSec) {
      this.cap = Math.max(SR * 30, Math.ceil((durationSec || 0) * SR) + SR * 2);
      this.pcm = new Float32Array(this.cap);
      this.pos = 0; this.len = 0; this.acc = 0;
    }
    ensure(n) {
      if (n <= this.cap) return;
      let c = this.cap; while (c < n) c = Math.ceil(c * 1.5);
      const p = new Float32Array(c); p.set(this.pcm.subarray(0, this.len));
      this.pcm = p; this.cap = c;
    }
    /** planes: canais Float32Array na taxa sr; tSec: instante do 1º quadro (ou null) */
    write(planes, sr, tSec) {
      const n = planes[0].length, C = planes.length;
      if (!n) return;
      if (tSec != null && isFinite(tSec)) {
        const exp = Math.round(tSec * SR);
        // buraco no áudio (> 0,25 s) ou salto para trás grande: reposiciona
        if (exp - this.pos > SR * 0.25 || this.pos - exp > SR) { this.pos = Math.max(0, exp); this.acc = 0; }
      }
      const ratio = sr / SR;
      const total = this.acc + n;
      const outN = Math.floor(total / ratio);
      this.ensure(this.pos + outN + 1);
      const out = this.pcm;
      let src = -this.acc;
      for (let k = 0; k < outN; k++) {
        const a = Math.max(0, Math.floor(src));
        const b = Math.min(n, Math.max(a + 1, Math.floor(src + ratio)));
        let s = 0;
        for (let i = a; i < b; i++) { for (let c = 0; c < C; c++) s += planes[c][i]; }
        out[this.pos + k] = b > a ? s / ((b - a) * C) : 0;
        src += ratio;
      }
      this.pos += outN;
      this.acc = total - outN * ratio;
      if (this.pos > this.len) this.len = this.pos;
    }
    result() {
      const pcm = this.len < this.cap * 0.9 ? this.pcm.slice(0, this.len) : this.pcm.subarray(0, this.len);
      return { pcm, sampleRate: SR, duration: this.len / SR };
    }
  }

  /** copia um AudioData em planos float (no máx. 2 canais) */
  function planesOf(data) {
    const C = data.numberOfChannels, n = data.numberOfFrames, use = Math.min(C, 2);
    try {
      const out = [];
      for (let c = 0; c < use; c++) { const p = new Float32Array(n); data.copyTo(p, { planeIndex: c, format: 'f32-planar' }); out.push(p); }
      return out;
    } catch (e) {
      const fmt = data.format || '';
      const planar = fmt.endsWith('-planar');
      const base = fmt.replace('-planar', '');
      const T = base === 's16' ? Int16Array : base === 's32' ? Int32Array : base === 'u8' ? Uint8Array : Float32Array;
      const k = base === 's16' ? 1 / 32768 : base === 's32' ? 1 / 2147483648 : base === 'u8' ? 1 / 128 : 1;
      const off = base === 'u8' ? 128 : 0;
      const out = [];
      if (planar) {
        for (let c = 0; c < use; c++) {
          const raw = new T(n); data.copyTo(raw, { planeIndex: c });
          const p = new Float32Array(n); for (let i = 0; i < n; i++) p[i] = (raw[i] - off) * k; out.push(p);
        }
      } else {
        const raw = new T(n * C); data.copyTo(raw, { planeIndex: 0 });
        for (let c = 0; c < use; c++) { const p = new Float32Array(n); for (let i = 0; i < n; i++) p[i] = (raw[i * C + c] - off) * k; out.push(p); }
      }
      return out;
    }
  }

  /* ---------------- códecs ---------------- */
  const AAC_RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
  function aacCodec(asc) {
    let aot = asc[0] >> 3;
    if (aot === 31) aot = 32 + (((asc[0] & 7) << 3) | (asc[1] >> 5));
    return 'mp4a.40.' + (aot || 2);
  }
  function makeAsc(sr, ch) {
    let i = AAC_RATES.indexOf(sr); if (i < 0) i = 4;
    return new Uint8Array([(2 << 3) | (i >> 1), ((i & 1) << 7) | ((ch || 2) << 3)]);
  }
  function opusHeadFromDOps(d) {
    const fam = d[10];
    const h = new Uint8Array(19 + (fam ? 2 + d[1] : 0));
    h.set([79, 112, 117, 115, 72, 101, 97, 100], 0); // "OpusHead"
    h[8] = 1; h[9] = d[1];
    h[10] = d[3]; h[11] = d[2];                       // pre-skip (LE)
    h[12] = d[7]; h[13] = d[6]; h[14] = d[5]; h[15] = d[4]; // taxa (LE)
    h[16] = d[9]; h[17] = d[8];                       // ganho (LE)
    h[18] = fam;
    if (fam) h.set(d.subarray(11, 13 + d[1]), 19);
    return h;
  }
  async function makeDecoder(config, sink) {
    if (!global.AudioDecoder) throw new Error('Este navegador não tem WebCodecs');
    const sup = await AudioDecoder.isConfigSupported(config).catch(() => ({ supported: false }));
    if (!sup.supported) throw new Error('Formato de áudio não suportado pelo navegador (' + config.codec + ')');
    const st = { err: null };
    const dec = new AudioDecoder({
      output: data => { try { sink.write(planesOf(data), data.sampleRate, data.timestamp / 1e6); } catch (e) { st.err = e; } finally { data.close(); } },
      error: e => { st.err = e; },
    });
    dec.configure(config);
    return {
      push(bytes, tSec) {
        if (st.err) throw st.err;
        dec.decode(new EncodedAudioChunk({ type: 'key', timestamp: Math.round(tSec * 1e6), data: bytes }));
      },
      async drain() { while (dec.decodeQueueSize > 120) { if (st.err) throw st.err; await tick(); } },
      async finish() { if (st.err) throw st.err; await dec.flush(); dec.close(); if (st.err) throw st.err; },
      close() { try { dec.close(); } catch (e) { /* ok */ } },
    };
  }

  /* ---------------- MP4 / MOV ---------------- */
  function* boxes(u, start, end) {
    const dv = DV(u);
    let p = start;
    while (p + 8 <= end) {
      let size = dv.getUint32(p); const type = str4(u, p + 4); let hdr = 8;
      if (size === 1) { size = Number(dv.getBigUint64(p + 8)); hdr = 16; } else if (size === 0) size = end - p;
      if (size < hdr) return;
      const e = Math.min(end, p + size);
      yield { type, start: p, data: p + hdr, end: e };
      p += size;
    }
  }
  function find(u, s, e, path) {
    for (const b of boxes(u, s, e)) if (b.type === path[0]) return path.length === 1 ? b : find(u, b.data, b.end, path.slice(1));
    return null;
  }
  function parseEsds(u, p, end) {
    const res = {};
    const readLen = () => { let n = 0; for (let i = 0; i < 4; i++) { const b = u[p++]; n = (n << 7) | (b & 0x7f); if (!(b & 0x80)) break; } return n; };
    while (p < end) {
      const tag = u[p++]; const len = readLen(); const s = p;
      if (tag === 0x03) { p += 2; const fl = u[p++]; if (fl & 0x80) p += 2; if (fl & 0x40) p += 1 + u[p]; if (fl & 0x20) p += 2; continue; }
      if (tag === 0x04) { res.oti = u[p]; p += 13; continue; }
      if (tag === 0x05) { res.asc = u.slice(p, p + len); }
      p = s + len;
    }
    return res;
  }
  function parseStsd(u, b) {
    const dv = DV(u);
    const e0 = b.data + 8;
    const size = dv.getUint32(e0), type = str4(u, e0 + 4);
    const body = e0 + 8;
    const ver = dv.getUint16(body + 8);
    const info = { type, channels: dv.getUint16(body + 16), sampleRate: dv.getUint32(body + 24) >>> 16 };
    let cs = body + 28; if (ver === 1) cs += 16; else if (ver === 2) cs += 36;
    for (const c of boxes(u, cs, e0 + size)) {
      if (c.type === 'esds') info.esds = parseEsds(u, c.data + 4, c.end);
      else if (c.type === 'dOps') info.dOps = u.slice(c.data, c.end);
      else if (c.type === 'dfLa') info.dfLa = u.slice(c.data + 4, c.end);
      else if (c.type === 'wave') { const es = find(u, c.data, c.end, ['esds']); if (es) info.esds = parseEsds(u, es.data + 4, es.end); }
    }
    return info;
  }
  function mp4Config(info) {
    const ch = info.channels || 2, sr = info.sampleRate || 48000;
    if (info.type === 'mp4a') {
      const oti = info.esds ? info.esds.oti : 0x40;
      if (oti === 0x6B || oti === 0x69) return { codec: 'mp3', sampleRate: sr, numberOfChannels: ch };
      const asc = (info.esds && info.esds.asc && info.esds.asc.length >= 2) ? info.esds.asc : makeAsc(sr, ch);
      return { codec: aacCodec(asc), sampleRate: sr, numberOfChannels: ch, description: asc };
    }
    if (info.type === 'Opus' && info.dOps) return { codec: 'opus', sampleRate: 48000, numberOfChannels: info.dOps[1] || ch, description: opusHeadFromDOps(info.dOps) };
    if (info.type === 'fLaC' && info.dfLa) { const d = new Uint8Array(4 + info.dfLa.length); d.set([102, 76, 97, 67]); d.set(info.dfLa, 4); return { codec: 'flac', sampleRate: sr, numberOfChannels: ch, description: d }; }
    if (info.type === '.mp3') return { codec: 'mp3', sampleRate: sr, numberOfChannels: ch };
    if (info.type === 'ac-3') return { codec: 'ac-3', sampleRate: sr, numberOfChannels: ch };
    if (info.type === 'ec-3') return { codec: 'ec-3', sampleRate: sr, numberOfChannels: ch };
    throw new Error('Formato de áudio “' + info.type + '” não suportado');
  }

  function parseTrak(u, t) {
    const dv = DV(u);
    const tkhd = find(u, t.data, t.end, ['tkhd']);
    const mdhd = find(u, t.data, t.end, ['mdia', 'mdhd']);
    const hdlr = find(u, t.data, t.end, ['mdia', 'hdlr']);
    if (!tkhd || !mdhd || !hdlr || str4(u, hdlr.data + 8) !== 'soun') return null;
    const tv = u[tkhd.data], mv = u[mdhd.data];
    const tr = { id: dv.getUint32(tkhd.data + (tv === 1 ? 20 : 12)) };
    tr.timescale = dv.getUint32(mdhd.data + (mv === 1 ? 20 : 12));
    tr.duration = mv === 1 ? Number(dv.getBigUint64(mdhd.data + 24)) : dv.getUint32(mdhd.data + 16);
    const stbl = find(u, t.data, t.end, ['mdia', 'minf', 'stbl']);
    if (!stbl) return null;
    const get = n => find(u, stbl.data, stbl.end, [n]);
    const stsd = get('stsd');
    tr.info = parseStsd(u, stsd);
    tr.stbl = { stsz: get('stsz'), stco: get('stco'), co64: get('co64'), stsc: get('stsc'), stts: get('stts') };
    return tr;
  }

  function sampleTable(u, tr) {
    const dv = DV(u), T = tr.stbl;
    if (!T.stsz || !(T.stco || T.co64) || !T.stsc || !T.stts) return [];
    const fixed = dv.getUint32(T.stsz.data + 4), count = dv.getUint32(T.stsz.data + 8);
    if (!count) return [];
    const sizeOf = i => fixed || dv.getUint32(T.stsz.data + 12 + i * 4);
    const co = T.stco || T.co64, nChunks = dv.getUint32(co.data + 4);
    const chunkOff = i => T.co64 ? Number(dv.getBigUint64(co.data + 8 + i * 8)) : dv.getUint32(co.data + 8 + i * 4);
    const nsc = dv.getUint32(T.stsc.data + 4);
    const sc = []; for (let i = 0; i < nsc; i++) { const p = T.stsc.data + 8 + i * 12; sc.push([dv.getUint32(p), dv.getUint32(p + 4)]); }
    const nts = dv.getUint32(T.stts.data + 4);
    const tts = []; for (let i = 0; i < nts; i++) { const p = T.stts.data + 8 + i * 8; tts.push([dv.getUint32(p), dv.getUint32(p + 4)]); }
    const samples = new Array(count);
    let s = 0, k = 0;
    for (let c = 0; c < nChunks && s < count; c++) {
      while (k + 1 < sc.length && sc[k + 1][0] <= c + 1) k++;
      let off = chunkOff(c);
      for (let j = 0; j < sc[k][1] && s < count; j++, s++) { const sz = sizeOf(s); samples[s] = { off, size: sz, t: 0 }; off += sz; }
    }
    samples.length = s;
    let t = 0, i = 0;
    for (const [n, d] of tts) for (let j = 0; j < n && i < samples.length; j++, i++) { samples[i].t = t / tr.timescale; t += d; }
    return samples;
  }

  function parseMoof(u, base, trackId, trex, out, ts) {
    const dv = DV(u);
    for (const traf of boxes(u, 8, u.length)) {
      if (traf.type !== 'traf') continue;
      const tfhd = find(u, traf.data, traf.end, ['tfhd']);
      if (!tfhd) continue;
      const fl = dv.getUint32(tfhd.data) & 0xffffff;
      if (dv.getUint32(tfhd.data + 4) !== trackId) continue;
      let p = tfhd.data + 8, baseOff = base, defDur = trex.dur, defSize = trex.size;
      if (fl & 0x01) { baseOff = Number(dv.getBigUint64(p)); p += 8; }
      if (fl & 0x02) p += 4;
      if (fl & 0x08) { defDur = dv.getUint32(p); p += 4; }
      if (fl & 0x10) { defSize = dv.getUint32(p); p += 4; }
      const tfdt = find(u, traf.data, traf.end, ['tfdt']);
      let t = tfdt ? (u[tfdt.data] === 1 ? Number(dv.getBigUint64(tfdt.data + 4)) : dv.getUint32(tfdt.data + 4)) : ts.next;
      let dataPos = baseOff;
      for (const tr of boxes(u, traf.data, traf.end)) {
        if (tr.type !== 'trun') continue;
        const tf = dv.getUint32(tr.data) & 0xffffff, n = dv.getUint32(tr.data + 4);
        let q = tr.data + 8;
        if (tf & 0x01) { dataPos = baseOff + dv.getInt32(q); q += 4; }
        if (tf & 0x04) q += 4;
        for (let i = 0; i < n; i++) {
          let dur = defDur, size = defSize;
          if (tf & 0x100) { dur = dv.getUint32(q); q += 4; }
          if (tf & 0x200) { size = dv.getUint32(q); q += 4; }
          if (tf & 0x400) q += 4;
          if (tf & 0x800) q += 4;
          out.push({ off: dataPos, size, t: t / ts.scale });
          dataPos += size; t += dur;
        }
      }
      ts.next = t;
    }
  }

  async function decodeMP4(file, sink0, report, isCancelled) {
    report('Lendo estrutura do arquivo', 0);
    const top = [];
    let pos = 0;
    while (pos + 8 <= file.size) {
      const h = await readAt(file, pos, 16); const dv = DV(h);
      let size = dv.getUint32(0); const type = str4(h, 4); let hdr = 8;
      if (size === 1) { size = Number(dv.getBigUint64(8)); hdr = 16; } else if (size === 0) size = file.size - pos;
      if (size < 8 || !/^[\x20-\x7e]{4}$/.test(type)) break;
      top.push({ type, pos, size, hdr });
      pos += size;
      if (top.length % 300 === 0) { if (isCancelled()) throw new Cancelled(); report('Lendo estrutura do arquivo', Math.min(0.08, pos / file.size * 0.08)); }
    }
    const moovBox = top.find(b => b.type === 'moov');
    if (!moovBox) throw new Error('MP4 sem cabeçalho (moov)');
    if (moovBox.size > 400 * MB) throw new Error('Cabeçalho MP4 grande demais');
    const moov = await readAt(file, moovBox.pos, moovBox.size);
    const tracks = [];
    for (const b of boxes(moov, moovBox.hdr, moov.length)) if (b.type === 'trak') { const t = parseTrak(moov, b); if (t) tracks.push(t); }
    if (!tracks.length) throw new Error('O vídeo não tem trilha de áudio');
    const tr = tracks[0];
    const config = mp4Config(tr.info);
    let samples = sampleTable(moov, tr);
    if (!samples.length) {
      // MP4 fragmentado (ex.: gravações do OBS)
      const trex = { dur: 1024, size: 0 };
      const mvex = find(moov, moovBox.hdr, moov.length, ['mvex']);
      if (mvex) for (const b of boxes(moov, mvex.data, mvex.end)) {
        if (b.type === 'trex' && DV(moov).getUint32(b.data + 4) === tr.id) { trex.dur = DV(moov).getUint32(b.data + 12); trex.size = DV(moov).getUint32(b.data + 16); }
      }
      const ts = { scale: tr.timescale, next: 0 };
      const moofs = top.filter(b => b.type === 'moof');
      for (let i = 0; i < moofs.length; i++) {
        const mb = moofs[i];
        const u = await readAt(file, mb.pos, mb.size);
        parseMoof(u, mb.pos, tr.id, trex, samples, ts);
        if (i % 50 === 0) { if (isCancelled()) throw new Cancelled(); report('Lendo estrutura do arquivo', 0.08 + i / moofs.length * 0.07); }
      }
    }
    if (!samples.length) throw new Error('Nenhum áudio encontrado no MP4');
    const durSec = tr.duration && tr.timescale ? tr.duration / tr.timescale : samples[samples.length - 1].t;
    const sink = new Sink(durSec);
    const dec = await makeDecoder(config, sink);
    try {
      let i = 0;
      while (i < samples.length) {
        if (isCancelled()) throw new Cancelled();
        let j = i; const start = samples[i].off; let end = start + samples[i].size;
        while (j + 1 < samples.length) {
          const s = samples[j + 1];
          if (s.off < end || s.off - end > 262144 || s.off + s.size - start > 8 * MB) break;
          end = s.off + s.size; j++;
        }
        const buf = await readAt(file, start, end - start);
        for (let k = i; k <= j; k++) {
          const s = samples[k];
          if (s.off + s.size > file.size) break;
          dec.push(buf.subarray(s.off - start, s.off - start + s.size), s.t);
        }
        i = j + 1;
        await dec.drain();
        report('Extraindo áudio', 0.15 + 0.85 * i / samples.length);
      }
      await dec.finish();
    } catch (e) { dec.close(); throw e; }
    return sink.result();
  }

  /* ---------------- Matroska / WebM ---------------- */
  const ID = {
    Segment: 0x18538067, Info: 0x1549A966, TimecodeScale: 0x2AD7B1, Duration: 0x4489, Tracks: 0x1654AE6B, TrackEntry: 0xAE,
    TrackNumber: 0xD7, TrackType: 0x83, CodecID: 0x86, CodecPrivate: 0x63A2, Audio: 0xE1, SamplingFrequency: 0xB5,
    Channels: 0x9F, BitDepth: 0x6264, Cluster: 0x1F43B675, Timecode: 0xE7, SimpleBlock: 0xA3, BlockGroup: 0xA0, Block: 0xA1,
  };
  function vintU8(u, p, keep) {
    const b0 = u[p];
    if (!b0) return null;
    let len = 1, mask = 0x80;
    while (len <= 8 && !(b0 & mask)) { mask >>= 1; len++; }
    if (len > 8) return null;
    let v = keep ? b0 : (b0 & (mask - 1));
    let ones = (b0 & (mask - 1)) === mask - 1;
    for (let i = 1; i < len; i++) { const b = u[p + i]; v = v * 256 + b; if (b !== 255) ones = false; }
    return { v, len, unknown: !keep && ones };
  }
  function* ebml(u, s, e) {
    let p = s;
    while (p < e) {
      const id = vintU8(u, p, true); if (!id) return;
      const sz = vintU8(u, p + id.len); if (!sz) return;
      const data = p + id.len + sz.len;
      const end = sz.unknown ? e : Math.min(e, data + sz.v);
      yield { id: id.v, data, end };
      p = end;
    }
  }
  const uintOf = (u, s, e) => { let v = 0; for (let i = s; i < e; i++) v = v * 256 + u[i]; return v; };
  const floatOf = (u, s, e) => (e - s === 4 ? DV(u).getFloat32(s) : e - s === 8 ? DV(u).getFloat64(s) : 0);
  const strOf = (u, s, e) => String.fromCharCode(...u.subarray(s, e)).replace(/\0+$/, '');

  function mkvTracks(u) {
    const list = [];
    for (const te of ebml(u, 0, u.length)) {
      if (te.id !== ID.TrackEntry) continue;
      const t = { channels: 2, sampleRate: 48000 };
      for (const c of ebml(u, te.data, te.end)) {
        if (c.id === ID.TrackNumber) t.number = uintOf(u, c.data, c.end);
        else if (c.id === ID.TrackType) t.type = uintOf(u, c.data, c.end);
        else if (c.id === ID.CodecID) t.codec = strOf(u, c.data, c.end);
        else if (c.id === ID.CodecPrivate) t.priv = u.slice(c.data, c.end);
        else if (c.id === ID.Audio) for (const a of ebml(u, c.data, c.end)) {
          if (a.id === ID.SamplingFrequency) t.sampleRate = Math.round(floatOf(u, a.data, a.end)) || 48000;
          else if (a.id === ID.Channels) t.channels = uintOf(u, a.data, a.end) || 2;
          else if (a.id === ID.BitDepth) t.bits = uintOf(u, a.data, a.end);
        }
      }
      if (t.type === 2) list.push(t);
    }
    return list;
  }
  function mkvConfig(t) {
    const c = t.codec || '', sr = t.sampleRate, ch = t.channels;
    if (c.startsWith('A_AAC')) {
      const asc = t.priv && t.priv.length >= 2 ? t.priv : makeAsc(sr, ch);
      return { codec: aacCodec(asc), sampleRate: sr, numberOfChannels: ch, description: asc };
    }
    if (c === 'A_OPUS') return { codec: 'opus', sampleRate: 48000, numberOfChannels: ch, description: t.priv };
    if (c === 'A_VORBIS') return { codec: 'vorbis', sampleRate: sr, numberOfChannels: ch, description: t.priv };
    if (c === 'A_FLAC') return { codec: 'flac', sampleRate: sr, numberOfChannels: ch, description: t.priv };
    if (c === 'A_MPEG/L3' || c === 'A_MPEG/L2') return { codec: 'mp3', sampleRate: sr, numberOfChannels: ch };
    if (c === 'A_AC3') return { codec: 'ac-3', sampleRate: sr, numberOfChannels: ch };
    if (c === 'A_EAC3') return { codec: 'ec-3', sampleRate: sr, numberOfChannels: ch };
    if (c.startsWith('A_PCM/')) return { pcm: c, bits: t.bits || 16, sampleRate: sr, numberOfChannels: ch };
    throw new Error('Formato de áudio “' + c + '” não suportado');
  }
  function laceFrames(u, p, end, lacing) {
    if (!lacing) return [u.subarray(p, end)];
    const n = u[p++] + 1, sizes = [];
    if (lacing === 1) {
      for (let i = 0; i < n - 1; i++) { let s = 0, b; do { b = u[p++]; s += b; } while (b === 255); sizes.push(s); }
    } else if (lacing === 3) {
      let r = vintU8(u, p); p += r.len; sizes.push(r.v);
      for (let i = 1; i < n - 1; i++) { r = vintU8(u, p); p += r.len; const bias = Math.pow(2, 7 * r.len - 1) - 1; sizes.push(sizes[i - 1] + (r.v - bias)); }
    } else {
      const each = Math.floor((end - p) / n); for (let i = 0; i < n - 1; i++) sizes.push(each);
    }
    const used = sizes.reduce((a, b) => a + b, 0); sizes.push(end - p - used);
    const out = [];
    for (const s of sizes) { out.push(u.subarray(p, p + s)); p += s; }
    return out;
  }
  function pcmPlanes(bytes, cfg) {
    const C = cfg.numberOfChannels || 2, dv = DV(bytes), use = Math.min(C, 2);
    const float = cfg.pcm.includes('FLOAT'), le = cfg.pcm.includes('LIT') || float;
    const bps = (cfg.bits || 16) / 8, n = Math.floor(bytes.length / (bps * C));
    const planes = []; for (let c = 0; c < use; c++) planes.push(new Float32Array(n));
    for (let i = 0; i < n; i++) for (let c = 0; c < use; c++) {
      const o = (i * C + c) * bps; let v;
      if (float) v = bps === 8 ? dv.getFloat64(o, le) : dv.getFloat32(o, le);
      else if (bps === 2) v = dv.getInt16(o, le) / 32768;
      else if (bps === 3) { const b0 = bytes[o + (le ? 0 : 2)], b1 = bytes[o + 1], b2 = bytes[o + (le ? 2 : 0)]; v = ((b2 << 24) | (b1 << 16) | (b0 << 8)) / 2147483648; }
      else if (bps === 4) v = dv.getInt32(o, le) / 2147483648;
      else v = (bytes[o] - 128) / 128;
      planes[c][i] = v;
    }
    return planes;
  }

  async function decodeMKV(file, sink0, report, isCancelled) {
    const CHUNK = 8 * MB;
    let base = 0, buf = new Uint8Array(0);
    const fill = async (pos, need) => {
      if (pos >= base && pos + need <= base + buf.length) return;
      if (pos >= file.size) { buf = new Uint8Array(0); base = pos; return; }
      buf = await readAt(file, pos, Math.max(need, CHUNK)); base = pos;
    };
    const head = async pos => {
      await fill(pos, 16);
      const u = buf, o = pos - base;
      const id = vintU8(u, o, true); if (!id) return null;
      const sz = vintU8(u, o + id.len); if (!sz) return null;
      return { id: id.v, data: pos + id.len + sz.len, size: sz.unknown ? null : sz.v };
    };
    const bytes = async (pos, n) => { await fill(pos, n); return buf.subarray(pos - base, pos - base + n); };

    let e = await head(0);
    if (!e || e.id !== 0x1A45DFA3) throw new Error('MKV inválido');
    let pos = e.data + (e.size || 0);
    e = await head(pos);
    if (!e || e.id !== ID.Segment) throw new Error('MKV sem segmento');
    pos = e.data;
    const segEnd = e.size == null ? file.size : Math.min(file.size, e.data + e.size);
    let tcScale = 1e6, durSec = 0, track = null, cfg = null, dec = null, sink = null, clusterTC = 0, lastT = 0, n = 0;
    try {
      while (pos < segEnd) {
        const el = await head(pos);
        if (!el) break;
        const end = el.size == null ? null : el.data + el.size;
        if (el.id === ID.Cluster || el.id === ID.BlockGroup || (el.size == null && el.id !== ID.SimpleBlock && el.id !== ID.Block)) { pos = el.data; continue; }
        if (el.id === ID.Timecode) { const b = await bytes(el.data, el.size); clusterTC = uintOf(b, 0, b.length); pos = end; continue; }
        if (el.id === ID.Info) {
          const u = (await bytes(el.data, el.size)).slice();
          for (const c of ebml(u, 0, u.length)) {
            if (c.id === ID.TimecodeScale) tcScale = uintOf(u, c.data, c.end);
            else if (c.id === ID.Duration) durSec = floatOf(u, c.data, c.end);
          }
          pos = end; continue;
        }
        if (el.id === ID.Tracks) {
          const u = (await bytes(el.data, el.size)).slice();
          const tracks = mkvTracks(u);
          if (!tracks.length) throw new Error('O vídeo não tem trilha de áudio');
          track = tracks[0];
          cfg = mkvConfig(track);
          sink = new Sink(durSec * tcScale / 1e9);
          if (!cfg.pcm) dec = await makeDecoder(cfg, sink);
          pos = end; continue;
        }
        if ((el.id === ID.SimpleBlock || el.id === ID.Block) && track) {
          const hb = await bytes(el.data, 12);
          const tn = vintU8(hb, 0);
          if (tn && tn.v === track.number && el.size) {
            const b = await bytes(el.data, el.size);
            const rel = DV(b).getInt16(tn.len);
            const flags = b[tn.len + 2];
            const t = (clusterTC + rel) * tcScale / 1e9;
            const frames = laceFrames(b, tn.len + 3, b.length, (flags >> 1) & 3);
            const fd = frames.length > 1 ? Math.max(0, (t - lastT)) : 0;
            frames.forEach((f, i) => {
              const ft = t + (frames.length > 1 ? i * (fd > 0 && fd < 1 ? fd / frames.length : 0.021) : 0);
              if (cfg.pcm) sink.write(pcmPlanes(f, cfg), cfg.sampleRate, ft);
              else dec.push(f.slice(), ft);
            });
            lastT = t;
            if (dec && ++n % 64 === 0) await dec.drain();
          }
          pos = end; continue;
        }
        pos = end == null ? el.data : end;
        if (++n % 2000 === 0) {
          if (isCancelled()) throw new Cancelled();
          report('Extraindo áudio', pos / file.size);
          await tick();
        }
      }
      if (!track) throw new Error('O vídeo não tem trilha de áudio');
      if (dec) await dec.finish();
    } catch (err) { if (dec) dec.close(); throw err; }
    return sink.result();
  }

  /* ---------------- WAV grande ---------------- */
  async function decodeWAV(file, report, isCancelled) {
    const h = await readAt(file, 0, Math.min(file.size, 65536));
    const dv = DV(h);
    let p = 12, fmt = null, dataPos = 0, dataLen = 0;
    while (p + 8 <= h.length) {
      const id = str4(h, p), sz = dv.getUint32(p + 4, true);
      if (id === 'fmt ') fmt = { tag: dv.getUint16(p + 8, true), ch: dv.getUint16(p + 10, true), sr: dv.getUint32(p + 12, true), bits: dv.getUint16(p + 22, true) };
      if (id === 'data') { dataPos = p + 8; dataLen = Math.min(sz || file.size, file.size - dataPos); break; }
      p += 8 + sz + (sz & 1);
    }
    if (!fmt || !dataPos) throw new Error('WAV inválido');
    const cfg = { pcm: fmt.tag === 3 ? 'A_PCM/FLOAT/IEEE' : 'A_PCM/INT/LIT', bits: fmt.bits, numberOfChannels: fmt.ch, sampleRate: fmt.sr };
    const frameBytes = fmt.ch * fmt.bits / 8;
    const sink = new Sink(dataLen / frameBytes / fmt.sr);
    const step = Math.floor(4 * MB / frameBytes) * frameBytes;
    for (let o = 0; o < dataLen; o += step) {
      if (isCancelled()) throw new Cancelled();
      const b = await readAt(file, dataPos + o, Math.min(step, dataLen - o));
      sink.write(pcmPlanes(b, cfg), fmt.sr, null);
      report('Extraindo áudio', o / dataLen);
    }
    return sink.result();
  }

  /* ---------------- Web Audio ---------------- */
  async function decodeWebAudio(file, report, isCancelled) {
    if (file.size > 1.2e9) throw new Error('Arquivo grande demais para o decodificador do navegador');
    const all = new Uint8Array(file.size);
    let off = 0;
    const reader = file.stream().getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      all.set(value, off); off += value.length;
      report('Lendo arquivo', off / file.size * 0.5);
      if (isCancelled()) { reader.cancel(); throw new Cancelled(); }
    }
    report('Decodificando áudio', null);
    const ctx = new OfflineAudioContext(1, 1, SR);
    const ab = await ctx.decodeAudioData(all.buffer);
    const n = ab.length, C = ab.numberOfChannels, out = new Float32Array(n);
    for (let c = 0; c < C; c++) { const d = ab.getChannelData(c); for (let i = 0; i < n; i++) out[i] += d[i] / C; }
    return { pcm: out, sampleRate: SR, duration: n / SR };
  }

  /* ---------------- conversor local (FFmpeg) ---------------- */
  let serverInfo;
  async function hasServerFFmpeg() {
    if (serverInfo === undefined) {
      serverInfo = location.protocol.startsWith('http')
        ? await fetch('/api/info', { headers: { 'X-Lumina': '1' } }).then(r => r.ok ? r.json() : null).catch(() => null)
        : null;
    }
    return !!(serverInfo && serverInfo.ffmpeg);
  }
  function decodeServer(file, report, isCancelled) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/api/audio');
      xhr.setRequestHeader('X-Lumina', '1');
      xhr.responseType = 'arraybuffer';
      const timer = setInterval(() => { if (isCancelled()) { xhr.abort(); clearInterval(timer); reject(new Cancelled()); } }, 300);
      xhr.upload.onprogress = e => { if (e.lengthComputable) report('Enviando ao conversor local (FFmpeg)', e.loaded / e.total * 0.5); };
      xhr.upload.onload = () => report('Convertendo com FFmpeg', null);
      xhr.onprogress = e => { report('Convertendo com FFmpeg', null); };
      xhr.onload = () => {
        clearInterval(timer);
        if (xhr.status !== 200) return reject(new Error('FFmpeg: ' + (new TextDecoder().decode(xhr.response || new ArrayBuffer(0)).slice(0, 200) || xhr.status)));
        const pcm = new Float32Array(xhr.response);
        resolve({ pcm, sampleRate: SR, duration: pcm.length / SR });
      };
      xhr.onerror = () => { clearInterval(timer); reject(new Error('Falha ao falar com o conversor local')); };
      if (file.remote) file.blob().then(b => xhr.send(b), err => { clearInterval(timer); reject(err); });
      else xhr.send(file);
    });
  }

  /* ---------------- detecção e orquestração ---------------- */
  async function sniff(file) {
    const h = await readAt(file, 0, 16);
    if (h[0] === 0x1A && h[1] === 0x45 && h[2] === 0xDF && h[3] === 0xA3) return 'mkv';
    const t = str4(h, 4);
    if (['ftyp', 'moov', 'mdat', 'free', 'wide', 'skip', 'styp'].includes(t)) return 'mp4';
    if (str4(h, 0) === 'RIFF' && str4(h, 8) === 'WAVE') return 'wav';
    return 'other';
  }

  /**
   * extract(file, { onProgress(label, frac|null), isCancelled() }) => { pcm, sampleRate, duration, via }
   */
  async function extract(file, opts = {}) {
    const report = (label, frac) => opts.onProgress && opts.onProgress(label, frac);
    const isCancelled = opts.isCancelled || (() => false);
    const kind = await sniff(file);
    const errors = [];
    const attempts = [];
    if (kind === 'mp4') attempts.push(['webcodecs', () => decodeMP4(file, null, report, isCancelled)]);
    if (kind === 'mkv') attempts.push(['webcodecs', () => decodeMKV(file, null, report, isCancelled)]);
    if (kind === 'wav') attempts.push(['wav', () => decodeWAV(file, report, isCancelled)]);
    if (file.size <= 1.2e9) attempts.push(['webaudio', () => decodeWebAudio(file, report, isCancelled)]);
    attempts.push(['ffmpeg', async () => {
      if (!(await hasServerFFmpeg())) throw new Error('Conversor FFmpeg não disponível');
      return decodeServer(file, report, isCancelled);
    }]);
    for (const [via, fn] of attempts) {
      try {
        const r = await fn();
        if (!r || !r.pcm || r.pcm.length < SR * 0.05) throw new Error('Nenhum áudio decodificado');
        r.via = via;
        return r;
      } catch (e) {
        if (e && e.cancelled) throw e;
        console.warn('[áudio] ' + via + ' falhou:', e);
        errors.push(e && e.message ? e.message : String(e));
      }
    }
    throw new Error(errors[0] || 'Não foi possível ler o áudio');
  }

  /** picos (min/max) por bloco para a forma de onda */
  function peaksOf(pcm, sampleRate, perSec) {
    const step = Math.max(1, Math.floor(sampleRate / perSec));
    const n = Math.ceil(pcm.length / step);
    const peaks = new Float32Array(n * 2);
    let gmax = 0.0001;
    for (let i = 0; i < n; i++) {
      let mn = 0, mx = 0;
      const s1 = Math.min(pcm.length, (i + 1) * step);
      for (let s = i * step; s < s1; s++) { const v = pcm[s]; if (v < mn) mn = v; else if (v > mx) mx = v; }
      peaks[i * 2] = mn; peaks[i * 2 + 1] = mx;
      if (mx > gmax) gmax = mx; if (-mn > gmax) gmax = -mn;
    }
    const k = Math.min(4, 0.95 / gmax);
    for (let i = 0; i < peaks.length; i++) peaks[i] *= k;
    return peaks;
  }

  global.MediaAudio = { extract, peaksOf, SR, Cancelled, _internals: { decodeMP4, decodeMKV, decodeWebAudio, decodeWAV, sniff } };
})(window);
