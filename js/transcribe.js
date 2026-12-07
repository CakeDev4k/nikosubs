/* =========================================================
   transcribe.js — gera legendas com Whisper rodando no navegador
   (transformers.js; o modelo é baixado uma vez e fica em cache)
   ========================================================= */
(function (global) {
  'use strict';

  const TRANSFORMERS_URL = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1';

  /** modelos sugeridos (qualquer outro do Hugging Face pode ser digitado) */
  const MODELS = [
    { id: 'onnx-community/whisper-tiny_timestamped', name: 'Tiny', label: 'Rápido', mb: { gpu: 115, cpu: 40 }, note: 'Rascunho rápido' },
    { id: 'onnx-community/whisper-base_timestamped', name: 'Base', label: 'Equilibrado', mb: { gpu: 200, cpu: 75 }, note: 'Recomendado' },
    { id: 'onnx-community/whisper-small_timestamped', name: 'Small', label: 'Preciso', mb: { gpu: 560, cpu: 240 }, note: 'Mais lento' },
    { id: 'onnx-community/whisper-medium_timestamped', name: 'Medium', label: 'Muito preciso', mb: { gpu: 650, cpu: 940 }, note: 'Lento sem placa de vídeo', gpuDtype: { encoder_model: 'q4', decoder_model_merged: 'q4' } },
    { id: 'onnx-community/whisper-large-v3-turbo_timestamped', name: 'Large v3 Turbo', label: 'Máxima qualidade', mb: { gpu: 725, cpu: 1035 }, note: 'Precisa de placa de vídeo', gpuDtype: { encoder_model: 'q4', decoder_model_merged: 'q4' } },
  ];

  const WORKER_SRC = `
import { pipeline, env } from '${TRANSFORMERS_URL}';
env.allowLocalModels = false;
let asr = null, loadedKey = '', wordMode = true;
const SR = 16000;

function rms(a, s, e) { let t = 0; for (let i = s; i < e; i++) t += a[i] * a[i]; return Math.sqrt(t / Math.max(1, e - s)); }

/** escolhe pontos de corte silenciosos a cada ~25-29 s */
function segments(audio) {
  const out = []; let pos = 0; const N = audio.length;
  while (pos < N) {
    if (N - pos <= 29 * SR) { out.push([pos, N]); break; }
    let best = pos + 28 * SR, bestE = Infinity;
    const win = Math.floor(SR * 0.1);
    for (let c = pos + 22 * SR; c < pos + 29 * SR; c += win) {
      const e = rms(audio, c, c + win);
      if (e < bestE) { bestE = e; best = c + (win >> 1); }
    }
    out.push([pos, best]); pos = best;
  }
  return out;
}

async function load(model, device, dtypes) {
  let lastErr = null;
  for (const dtype of dtypes) {
    try {
      self.postMessage({ type: 'status', text: 'Baixando/carregando modelo…' });
      return await pipeline('automatic-speech-recognition', model, { device, dtype, progress_callback: p => self.postMessage({ type: 'load', data: p }) });
    } catch (e) { lastErr = e; self.postMessage({ type: 'status', text: 'Tentando outra versão do modelo…' }); }
  }
  throw lastErr;
}

self.onmessage = async (ev) => {
  const { audio, offset, model, language, task, device, dtypes } = ev.data;
  try {
    const key = model + '|' + device + '|' + JSON.stringify(dtypes);
    if (!asr || loadedKey !== key) {
      asr = null;
      asr = await load(model, device, dtypes);
      loadedKey = key;
      wordMode = true;
    }
    const segs = segments(audio);
    const words = [];
    for (let i = 0; i < segs.length; i++) {
      const [s, e] = segs[i];
      self.postMessage({ type: 'progress', done: i, total: segs.length });
      if (rms(audio, s, e) < 0.002) continue; // trecho silencioso
      const piece = audio.subarray(s, e);
      const base = { task };
      if (language && language !== 'auto') base.language = language;
      let out = null;
      if (wordMode) {
        try { out = await asr(piece, Object.assign({ return_timestamps: 'word' }, base)); }
        catch (err) { wordMode = false; self.postMessage({ type: 'status', text: 'Este modelo não dá tempo por palavra; usando tempo por frase.' }); }
      }
      const porPalavra = !!out;
      if (!out) out = await asr(piece, Object.assign({ return_timestamps: true }, base));
      const off = offset + s / SR, segEnd = offset + e / SR;
      for (const c of (out.chunks || [])) {
        const t0 = (c.timestamp && c.timestamp[0] != null ? c.timestamp[0] : 0) + off;
        let t1 = (c.timestamp && c.timestamp[1] != null ? c.timestamp[1] + off : segEnd);
        if (t1 > segEnd) t1 = segEnd;
        const text = (c.text || '').trim();
        if (!text) continue;
        if (porPalavra) { words.push({ t: text, i: t0, f: Math.max(t1, t0 + 0.02) }); continue; }
        // frase inteira: reparte o tempo pelas letras
        const ts = text.split(' ').filter(Boolean), tot = ts.reduce((n, t) => n + t.length, 0) || 1, f0 = Math.max(t1, t0 + 0.3);
        let a = 0;
        for (const t of ts) { const w = { t, i: t0 + (f0 - t0) * a / tot }; a += t.length; w.f = t0 + (f0 - t0) * a / tot; words.push(w); }
      }
      self.postMessage({ type: 'partial', words: words.slice() });
    }
    self.postMessage({ type: 'progress', done: segs.length, total: segs.length });
    self.postMessage({ type: 'done', words });
  } catch (err) {
    self.postMessage({ type: 'error', message: String((err && err.message) || err) });
  }
};
`;

  let worker = null;
  function getWorker() {
    if (!worker) {
      const blob = new Blob([WORKER_SRC], { type: 'text/javascript' });
      worker = new Worker(URL.createObjectURL(blob), { type: 'module' });
    }
    return worker;
  }

  /** versões (dtype) a tentar, em ordem */
  function dtypesFor(model, device, precision) {
    if (precision && precision !== 'auto') return [precision];
    const preset = MODELS.find(m => m.id === model);
    if (device === 'webgpu') {
      const list = [];
      if (preset && preset.gpuDtype) list.push(preset.gpuDtype);
      list.push({ encoder_model: 'fp32', decoder_model_merged: 'q4' }, 'q4', 'fp32');
      return list;
    }
    return ['q8', 'fp32'];
  }

  /** quebra textos longos em linhas/eventos legíveis */
  function toEvents(rawChunks, maxLine = 42) {
    // junta pedacinhos soltos (ex.: "falando.") com a frase anterior inacabada
    const chunks = [];
    for (const c of rawChunks) {
      const p = chunks[chunks.length - 1];
      const words = c.text.trim().split(/\s+/).length;
      if (p && !/[.!?…]["”']?$/.test(p.text.trim()) && c.start - p.end < 0.4 &&
        (words <= 2 || c.end - c.start < 1.2) && (p.text + ' ' + c.text).length <= maxLine * 2 + 6) {
        p.text = p.text.trim() + ' ' + c.text.trim();
        p.end = c.end;
      } else chunks.push({ start: c.start, end: c.end, text: c.text });
    }
    const out = [];
    for (const c of chunks) {
      const text = c.text.replace(/\s+/g, ' ').trim();
      const start = Math.round(c.start * 1000), end = Math.round(c.end * 1000);
      if (text.length <= maxLine * 2 + 6) { out.push({ start, end, text: breakLine(text, maxLine) }); continue; }
      // divide em partes de até 2 linhas proporcionalmente ao nº de caracteres
      const words = text.split(' ');
      const parts = []; let cur = '';
      for (const w of words) {
        if ((cur + ' ' + w).trim().length > maxLine * 2 - 4 && cur) { parts.push(cur.trim()); cur = w; }
        else cur += ' ' + w;
      }
      if (cur.trim()) parts.push(cur.trim());
      const total = parts.reduce((s, p) => s + p.length, 0);
      let t = start;
      parts.forEach((p, i) => {
        const d = i === parts.length - 1 ? end - t : Math.round((end - start) * p.length / total);
        out.push({ start: t, end: t + d, text: breakLine(p, maxLine) });
        t += d;
      });
    }
    return out;
  }
  function breakLine(text, maxLine) {
    if (text.length <= maxLine) return text;
    const mid = text.length / 2;
    let best = -1, bd = Infinity;
    for (let i = 0; i < text.length; i++) if (text[i] === ' ' && Math.abs(i - mid) < bd) { bd = Math.abs(i - mid); best = i; }
    return best > 0 ? text.slice(0, best) + '\\N' + text.slice(best + 1) : text;
  }

  const hasGPU = () => 'gpu' in navigator;

  /**
   * run({ pcm (Float32 16 kHz mono), range: {start, end} em ms, model, device: 'auto'|'webgpu'|'wasm',
   *       precision, language, task, maxLine, onStatus, onLoad, onProgress, onPartial }) => Promise<events>
   */
  function run(opts) {
    const SR = 16000;
    const total = opts.pcm.length;
    const s = Math.max(0, Math.floor(((opts.range && opts.range.start) || 0) / 1000 * SR));
    const e = Math.min(total, opts.range && opts.range.end ? Math.ceil(opts.range.end / 1000 * SR) : total);
    if (e - s < SR * 0.3) return Promise.reject(new Error('O trecho escolhido é curto demais'));
    const device = opts.device && opts.device !== 'auto' ? opts.device : (hasGPU() ? 'webgpu' : 'wasm');
    const maxLine = opts.maxLine || 42;
    const timing = Object.assign({ min: 3, max: 14, letras: maxLine * 2, flexivel: true, pausa: 300, estender: 500, durMin: 700, adiantar: 0, buraco: 0, som: true }, opts.timing || {}, { maxLine });
    if (!timing.letras) timing.letras = maxLine * 2;
    const legendas = (words, final) => global.Timing.palavrasParaLegendas(words || [], Object.assign({}, timing, { som: final && timing.som }), final ? opts.pcm : null);
    const w = getWorker();
    return new Promise((resolve, reject) => {
      w.onmessage = ev => {
        const m = ev.data;
        if (m.type === 'status') opts.onStatus && opts.onStatus(m.text);
        else if (m.type === 'load') opts.onLoad && opts.onLoad(m.data);
        else if (m.type === 'progress') opts.onProgress && opts.onProgress(m.done, m.total);
        else if (m.type === 'partial') opts.onPartial && opts.onPartial(legendas(m.words, false));
        else if (m.type === 'done') { opts.onStatus && opts.onStatus('Ajustando os tempos pelo som…'); setTimeout(() => resolve(legendas(m.words, true)), 30); }
        else if (m.type === 'error') {
          // se a placa de vídeo falhar, tenta de novo no processador
          if (device === 'webgpu' && !opts._retried) {
            opts._retried = true; opts.device = 'wasm';
            opts.onStatus && opts.onStatus('Placa de vídeo indisponível, usando o processador…');
            worker.terminate(); worker = null;
            run(opts).then(resolve, reject);
          } else reject(new Error(m.message));
        }
      };
      w.onerror = ev => reject(new Error(ev.message || 'Falha ao iniciar o processamento (verifique a internet).'));
      const audio = opts.pcm.slice(s, e);
      w.postMessage({ audio, offset: s / SR, model: opts.model, language: opts.language, task: opts.task, device, dtypes: dtypesFor(opts.model, device, opts.precision) }, [audio.buffer]);
    });
  }

  function cancel() { if (worker) { worker.terminate(); worker = null; } }

  global.Transcriber = { run, cancel, toEvents, MODELS, hasGPU };
})(window);
