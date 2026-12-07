/* =========================================================
   subs.js — modelo de dados + leitura/gravação ASS, SRT, VTT
   ========================================================= */
(function (global) {
  'use strict';

  let nextId = 1;
  const uid = () => nextId++;

  /* ---------- tempo ---------- */
  function pad(n, w) { return String(n).padStart(w, '0'); }

  function msToAss(ms) {
    ms = Math.max(0, Math.round(ms / 10) * 10);
    const h = Math.floor(ms / 3600000);
    const m = Math.floor(ms / 60000) % 60;
    const s = Math.floor(ms / 1000) % 60;
    const cs = Math.floor(ms / 10) % 100;
    return `${h}:${pad(m, 2)}:${pad(s, 2)}.${pad(cs, 2)}`;
  }
  function msToSrt(ms, sep = ',') {
    ms = Math.max(0, Math.round(ms));
    const h = Math.floor(ms / 3600000);
    const m = Math.floor(ms / 60000) % 60;
    const s = Math.floor(ms / 1000) % 60;
    const r = ms % 1000;
    return `${pad(h, 2)}:${pad(m, 2)}:${pad(s, 2)}${sep}${pad(r, 3)}`;
  }
  /** Formato amigável usado na interface: H:MM:SS.cc */
  const msToDisplay = msToAss;

  /** Aceita "1:02:03.45", "02:03,450", "3.5", "123" (segundos) etc. */
  function parseTime(str) {
    if (str == null) return NaN;
    str = String(str).trim().replace(',', '.');
    if (!str) return NaN;
    const parts = str.split(':');
    if (parts.some(p => p === '' || isNaN(Number(p)))) return NaN;
    let secs = 0;
    for (const p of parts) secs = secs * 60 + Number(p);
    return Math.round(secs * 1000);
  }

  /* ---------- cores ASS (&HAABBGGRR) ---------- */
  function assColorToRgba(str) {
    // retorna {r,g,b,a} com a = opacidade 0..1
    let s = String(str || '').trim().replace(/^&H/i, '').replace(/&$/, '');
    if (/^-?\d+$/.test(s) && !/^[0-9A-F]{8}$/i.test(s) && s.length !== 6) {
      // formato decimal (SSA antigo)
      let n = parseInt(s, 10) >>> 0;
      s = n.toString(16).padStart(8, '0');
    }
    s = s.padStart(8, '0');
    const a = parseInt(s.slice(0, 2), 16);
    const b = parseInt(s.slice(2, 4), 16);
    const g = parseInt(s.slice(4, 6), 16);
    const r = parseInt(s.slice(6, 8), 16);
    return { r, g, b, a: 1 - a / 255 };
  }
  function rgbaToAssColor({ r, g, b, a = 1 }) {
    const h = n => Math.round(n).toString(16).toUpperCase().padStart(2, '0');
    return `&H${h((1 - a) * 255)}${h(b)}${h(g)}${h(r)}`;
  }
  function hexToRgb(hex) {
    hex = hex.replace('#', '');
    if (hex.length === 3) hex = hex.split('').map(c => c + c).join('');
    return { r: parseInt(hex.slice(0, 2), 16), g: parseInt(hex.slice(2, 4), 16), b: parseInt(hex.slice(4, 6), 16) };
  }
  function rgbToHex({ r, g, b }) {
    return '#' + [r, g, b].map(n => Math.round(n).toString(16).padStart(2, '0')).join('');
  }
  function rgbaCss(c) { return `rgba(${c.r},${c.g},${c.b},${+c.a.toFixed(3)})`; }
  /** cor de override inline: &HBBGGRR& */
  function overrideColorToRgb(str) {
    let s = String(str).replace(/&H/i, '').replace(/&/g, '').padStart(6, '0').slice(-6);
    return { r: parseInt(s.slice(4, 6), 16), g: parseInt(s.slice(2, 4), 16), b: parseInt(s.slice(0, 2), 16) };
  }
  function rgbToOverrideColor({ r, g, b }) {
    const h = n => Math.round(n).toString(16).toUpperCase().padStart(2, '0');
    return `&H${h(b)}${h(g)}${h(r)}&`;
  }

  /* ---------- fábricas ---------- */
  function defaultStyle(name = 'Default') {
    return {
      name, fontname: 'Arial', fontsize: 52,
      primary: '&H00FFFFFF', secondary: '&H000000FF', outline: '&H00000000', back: '&H80000000',
      bold: false, italic: false, underline: false, strike: false,
      scaleX: 100, scaleY: 100, spacing: 0, angle: 0,
      borderStyle: 1, outlineW: 2.5, shadow: 1,
      alignment: 2, marginL: 40, marginR: 40, marginV: 36, encoding: 1,
    };
  }
  function newEvent(o = {}) {
    return Object.assign({
      id: uid(), layer: 0, start: 0, end: 2000, style: 'Default', actor: '',
      marginL: 0, marginR: 0, marginV: 0, effect: '', text: '', comment: false,
    }, o, { id: o.id && o.id >= nextId ? (nextId = o.id + 1, o.id) : uid() });
  }
  function newProject() {
    return {
      info: { Title: 'Sem título', PlayResX: 1920, PlayResY: 1080, WrapStyle: 0, ScaledBorderAndShadow: 'yes', 'YCbCr Matrix': 'TV.709' },
      styles: [defaultStyle()],
      events: [],
    };
  }

  /* ---------- ASS ---------- */
  const STYLE_FIELDS = {
    name: 'Name', fontname: 'Fontname', fontsize: 'Fontsize', primary: 'PrimaryColour', secondary: 'SecondaryColour',
    outline: 'OutlineColour', back: 'BackColour', bold: 'Bold', italic: 'Italic', underline: 'Underline', strike: 'StrikeOut',
    scaleX: 'ScaleX', scaleY: 'ScaleY', spacing: 'Spacing', angle: 'Angle', borderStyle: 'BorderStyle', outlineW: 'Outline',
    shadow: 'Shadow', alignment: 'Alignment', marginL: 'MarginL', marginR: 'MarginR', marginV: 'MarginV', encoding: 'Encoding',
  };
  const STYLE_KEY_BY_FIELD = Object.fromEntries(Object.entries(STYLE_FIELDS).map(([k, v]) => [v.toLowerCase(), k]));
  const BOOL_KEYS = new Set(['bold', 'italic', 'underline', 'strike']);
  const NUM_KEYS = new Set(['fontsize', 'scaleX', 'scaleY', 'spacing', 'angle', 'borderStyle', 'outlineW', 'shadow', 'alignment', 'marginL', 'marginR', 'marginV', 'encoding']);

  // SSA v4 usa alinhamento "legacy": 1-3 baixo, 5-7 topo, 9-11 meio
  function legacyAlign(a) {
    const map = { 1: 1, 2: 2, 3: 3, 5: 7, 6: 8, 7: 9, 9: 4, 10: 5, 11: 6 };
    return map[a] || 2;
  }

  function parseASS(text) {
    const proj = newProject();
    proj.styles = [];
    let section = '';
    let styleFormat = null, eventFormat = null;
    let isSSA = false;
    const lines = text.replace(/^﻿/, '').split(/\r?\n/);
    for (const raw of lines) {
      const line = raw.trim();
      if (!line || line.startsWith(';')) continue;
      const sec = line.match(/^\[(.+)\]$/);
      if (sec) { section = sec[1].toLowerCase(); if (section === 'v4 styles') isSSA = true; continue; }
      const idx = line.indexOf(':');
      if (idx < 0) continue;
      const key = line.slice(0, idx).trim();
      const val = line.slice(idx + 1).trim();
      if (section === 'script info') {
        if (key.startsWith('!')) continue;
        proj.info[key] = /^(PlayResX|PlayResY|WrapStyle)$/.test(key) ? Number(val) : val;
      } else if (section === 'v4+ styles' || section === 'v4 styles') {
        if (key === 'Format') styleFormat = val.split(',').map(s => s.trim().toLowerCase());
        else if (key === 'Style') {
          const fmt = styleFormat || Object.values(STYLE_FIELDS).map(s => s.toLowerCase());
          const parts = splitN(val, fmt.length);
          const st = defaultStyle();
          fmt.forEach((f, i) => {
            const k = STYLE_KEY_BY_FIELD[f];
            if (!k || parts[i] == null) return;
            let v = parts[i].trim();
            if (BOOL_KEYS.has(k)) st[k] = v !== '0';
            else if (NUM_KEYS.has(k)) st[k] = Number(v);
            else st[k] = v;
          });
          if (isSSA) st.alignment = legacyAlign(st.alignment);
          // normaliza cores
          for (const c of ['primary', 'secondary', 'outline', 'back']) st[c] = rgbaToAssColor(assColorToRgba(st[c]));
          proj.styles.push(st);
        }
      } else if (section === 'events') {
        if (key === 'Format') eventFormat = val.split(',').map(s => s.trim().toLowerCase());
        else if (key === 'Dialogue' || key === 'Comment') {
          const fmt = eventFormat || ['layer', 'start', 'end', 'style', 'name', 'marginl', 'marginr', 'marginv', 'effect', 'text'];
          const parts = splitN(val, fmt.length);
          const ev = { comment: key === 'Comment' };
          fmt.forEach((f, i) => {
            const v = parts[i] == null ? '' : parts[i];
            switch (f) {
              case 'layer': case 'marked': ev.layer = parseInt(String(v).replace(/marked=/i, ''), 10) || 0; break;
              case 'start': ev.start = parseTime(v); break;
              case 'end': ev.end = parseTime(v); break;
              case 'style': ev.style = v.trim().replace(/^\*/, ''); break;
              case 'name': case 'actor': ev.actor = v.trim(); break;
              case 'marginl': ev.marginL = Number(v) || 0; break;
              case 'marginr': ev.marginR = Number(v) || 0; break;
              case 'marginv': ev.marginV = Number(v) || 0; break;
              case 'effect': ev.effect = v.trim(); break;
              case 'text': ev.text = v; break;
            }
          });
          if (isNaN(ev.start)) ev.start = 0;
          if (isNaN(ev.end)) ev.end = ev.start + 2000;
          proj.events.push(newEvent(ev));
        }
      }
    }
    if (!proj.styles.length) proj.styles.push(defaultStyle());
    if (!proj.info.PlayResX || !proj.info.PlayResY) {
      if (!proj.info.PlayResX && !proj.info.PlayResY) { proj.info.PlayResX = 384; proj.info.PlayResY = 288; }
      else if (!proj.info.PlayResX) proj.info.PlayResX = Math.round(proj.info.PlayResY * 4 / 3);
      else proj.info.PlayResY = proj.info.PlayResX === 1280 ? 1024 : Math.round(proj.info.PlayResX * 3 / 4);
    }
    return proj;
  }
  /** divide em no máximo n partes por vírgula (a última recebe o resto) */
  function splitN(str, n) {
    const out = [];
    let i = 0;
    while (out.length < n - 1) {
      const j = str.indexOf(',', i);
      if (j < 0) break;
      out.push(str.slice(i, j));
      i = j + 1;
    }
    out.push(str.slice(i));
    return out;
  }

  function serializeASS(proj) {
    const L = [];
    L.push('[Script Info]');
    L.push('; Gerado por NikoSubs');
    L.push('ScriptType: v4.00+');
    for (const [k, v] of Object.entries(proj.info)) if (k !== 'ScriptType') L.push(`${k}: ${v}`);
    L.push('');
    L.push('[V4+ Styles]');
    L.push('Format: ' + Object.values(STYLE_FIELDS).join(', '));
    for (const s of proj.styles) {
      const vals = Object.keys(STYLE_FIELDS).map(k => {
        const v = s[k];
        if (BOOL_KEYS.has(k)) return v ? '-1' : '0';
        return String(v).replace(/,/g, ';');
      });
      L.push('Style: ' + vals.join(','));
    }
    L.push('');
    L.push('[Events]');
    L.push('Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text');
    for (const e of proj.events) {
      L.push(`${e.comment ? 'Comment' : 'Dialogue'}: ${e.layer},${msToAss(e.start)},${msToAss(e.end)},${e.style},${(e.actor || '').replace(/,/g, ';')},${e.marginL},${e.marginR},${e.marginV},${(e.effect || '').replace(/,/g, ';')},${e.text.replace(/\r?\n/g, '\\N')}`);
    }
    return L.join('\r\n') + '\r\n';
  }

  /* ---------- conversão de tags ---------- */
  function htmlToAss(t) {
    return t
      .replace(/\r?\n/g, '\\N')
      .replace(/<\s*i\s*>/gi, '{\\i1}').replace(/<\s*\/\s*i\s*>/gi, '{\\i0}')
      .replace(/<\s*b\s*>/gi, '{\\b1}').replace(/<\s*\/\s*b\s*>/gi, '{\\b0}')
      .replace(/<\s*u\s*>/gi, '{\\u1}').replace(/<\s*\/\s*u\s*>/gi, '{\\u0}')
      .replace(/<\s*s\s*>/gi, '{\\s1}').replace(/<\s*\/\s*s\s*>/gi, '{\\s0}')
      .replace(/<font[^>]*color\s*=\s*["']?#?([0-9a-f]{6})["']?[^>]*>/gi, (m, hex) => `{\\c${rgbToOverrideColor(hexToRgb(hex))}}`)
      .replace(/<\s*\/\s*font\s*>/gi, '{\\c}')
      .replace(/\{\\an?\d+\}/g, m => m) // mantém {\an8} vindos de SRT
      .replace(/<[^>]+>/g, '')
      .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, '\\h')
      .replace(/\}\{/g, '');
  }
  function assToHtmlTags(t, keepAn = true) {
    let out = '';
    const state = { i: false, b: false, u: false, s: false };
    t = t.replace(/\\N/g, '\n').replace(/\\n/g, '\n').replace(/\\h/g, ' ');
    out = t.replace(/\{([^}]*)\}/g, (m, inner) => {
      let r = '';
      const an = inner.match(/\\an(\d)/);
      if (keepAn && an && an[1] !== '2') r += `{\\an${an[1]}}`;
      inner.replace(/\\([ibus])(\d?)(?![a-z])/g, (mm, tag, v) => {
        const on = v === '' ? !state[tag] : v !== '0';
        if (on !== state[tag]) { r += on ? `<${tag}>` : `</${tag}>`; state[tag] = on; }
        return '';
      });
      return r;
    });
    for (const k of ['s', 'u', 'b', 'i']) if (state[k]) out += `</${k}>`;
    return out;
  }
  /** texto puro (sem tags) para estatísticas e exibição */
  function stripTags(t) {
    return String(t).replace(/\{[^}]*\}/g, '').replace(/\\N/g, '\n').replace(/\\n/g, ' ').replace(/\\h/g, ' ');
  }

  /* ---------- SRT ---------- */
  function parseSRT(text) {
    const proj = newProject();
    const blocks = text.replace(/^﻿/, '').replace(/\r/g, '').split(/\n\s*\n/);
    for (const b of blocks) {
      const lines = b.split('\n').filter((l, i, a) => !(i === 0 && l.trim() === ''));
      let ti = lines.findIndex(l => l.includes('-->'));
      if (ti < 0) continue;
      const m = lines[ti].match(/([\d:.,]+)\s*-->\s*([\d:.,]+)/);
      if (!m) continue;
      const txt = lines.slice(ti + 1).join('\n').trim();
      proj.events.push(newEvent({ start: parseTime(m[1]), end: parseTime(m[2]), text: htmlToAss(txt) }));
    }
    return proj;
  }
  function serializeSRT(proj) {
    let n = 0;
    return proj.events.filter(e => !e.comment).slice().sort((a, b) => a.start - b.start).map(e => {
      n++;
      return `${n}\r\n${msToSrt(e.start)} --> ${msToSrt(e.end)}\r\n${assToHtmlTags(e.text).replace(/\n/g, '\r\n')}\r\n`;
    }).join('\r\n');
  }

  /* ---------- VTT ---------- */
  function parseVTT(text) {
    const body = text.replace(/^﻿/, '').replace(/^WEBVTT[^\n]*\n/, '')
      .replace(/(^|\n)(NOTE|STYLE|REGION)[^\n]*(\n[^\n]+)*/g, '');
    const proj = parseSRT(body.replace(/(\d+:\d+\.\d+)\s*-->/g, (m, t) => m).replace(/-->\s*([\d:.]+)[^\n]*/g, '--> $1'));
    proj.events.forEach(e => { e.text = e.text.replace(/<c[^>]*>|<\/c>|<v[^>]*>|<\/v>/g, ''); });
    return proj;
  }
  function serializeVTT(proj) {
    const cues = proj.events.filter(e => !e.comment).slice().sort((a, b) => a.start - b.start).map(e =>
      `${msToSrt(e.start, '.')} --> ${msToSrt(e.end, '.')}\n${assToHtmlTags(e.text, false)}\n`);
    return 'WEBVTT\n\n' + cues.join('\n');
  }

  /* ---------- texto puro / roteiro ---------- */
  function parseTXT(text, start = 0, dur = 2000) {
    const proj = newProject();
    let t = start;
    for (const l of text.replace(/\r/g, '').split('\n')) {
      if (!l.trim()) continue;
      proj.events.push(newEvent({ start: t, end: t + dur, text: l.trim() }));
      t += dur;
    }
    return proj;
  }

  function parseAny(text, filename = '') {
    const ext = (filename.split('.').pop() || '').toLowerCase();
    if (ext === 'ass' || ext === 'ssa' || /^\s*\[Script Info\]/i.test(text)) return parseASS(text);
    if (ext === 'vtt' || /^﻿?WEBVTT/.test(text)) return parseVTT(text);
    if (ext === 'srt' || /-->/.test(text)) return parseSRT(text);
    return parseTXT(text);
  }

  global.Subs = {
    uid, msToAss, msToSrt, msToDisplay, parseTime,
    assColorToRgba, rgbaToAssColor, hexToRgb, rgbToHex, rgbaCss, overrideColorToRgb, rgbToOverrideColor,
    defaultStyle, newEvent, newProject,
    parseASS, serializeASS, parseSRT, serializeSRT, parseVTT, serializeVTT, parseTXT, parseAny,
    stripTags, assToHtmlTags, htmlToAss,
  };
})(window);
