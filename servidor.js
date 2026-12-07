// Servidor local simples para o NikoSubs (sem dependências).
// Uso: node servidor.js  → abre http://localhost:5317
// Se o FFmpeg estiver instalado, também converte áudio de vídeos que o
// navegador não consegue ler sozinho (rota /api/audio, só para este PC).
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const ROOT = __dirname;
// NIKOSUBS_PORT/NIKOSUBS_DATA vêm do app instalado, que roda este servidor dentro da janela:
// lá a pasta do programa é só leitura, então projetos e scripts vão para a pasta do usuário.
const PORT = Number(process.env.NIKOSUBS_PORT || process.argv[2] || process.env.PORT) || 5317;
const DATA = process.env.NIKOSUBS_DATA || ROOT;
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon', '.png': 'image/png', '.json': 'application/json', '.mp4': 'video/mp4', '.webm': 'video/webm',
  '.mkv': 'video/x-matroska', '.mov': 'video/quicktime', '.ass': 'text/plain; charset=utf-8', '.srt': 'text/plain; charset=utf-8',
  '.vtt': 'text/vtt; charset=utf-8', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4',
};

let FFMPEG = null;
try {
  const r = spawnSync('ffmpeg', ['-version'], { windowsHide: true, timeout: 8000 });
  if (r.status === 0) FFMPEG = 'ffmpeg';
} catch (e) { /* sem ffmpeg */ }

// chave para a página pedir vídeos do disco pelo caminho (só quem leu /api/info, que exige a própria página)
const FILE_KEY = require('crypto').randomBytes(16).toString('hex');
const MEDIA_EXT = /\.(mp4|mkv|webm|mov|m4v|avi|ts|mp3|wav|ogg|flac|m4a|aac|opus)$/i;

// aceita só pedidos vindos da própria página (evita que outros sites usem a API)
function sameOrigin(req) {
  const host = req.headers.host || '';
  const okHost = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host);
  const origin = req.headers.origin;
  const okOrigin = !origin || origin === 'http://' + host;
  return okHost && okOrigin && req.headers['x-lumina'] === '1';
}

function extractAudio(req, res) {
  if (!FFMPEG) { res.writeHead(501); return res.end('FFmpeg não encontrado'); }
  const tmp = path.join(os.tmpdir(), 'lumina-' + Date.now() + '-' + Math.random().toString(36).slice(2) + '.bin');
  const out = fs.createWriteStream(tmp);
  let aborted = false;
  const cleanup = () => fs.unlink(tmp, () => { });
  req.on('aborted', () => { aborted = true; out.destroy(); cleanup(); });
  req.pipe(out);
  out.on('error', () => { cleanup(); if (!res.headersSent) { res.writeHead(500); res.end('Falha ao gravar arquivo temporário'); } });
  out.on('finish', () => {
    if (aborted) return;
    const ff = spawn(FFMPEG, ['-v', 'error', '-nostdin', '-i', tmp, '-vn', '-ac', '1', '-ar', '16000', '-f', 'f32le', 'pipe:1'], { windowsHide: true });
    let err = '';
    const chunks = [];
    ff.stdout.on('data', d => chunks.push(d));
    ff.stderr.on('data', d => { err += d; });
    res.on('close', () => { if (ff.exitCode == null) ff.kill(); });
    ff.on('close', code => {
      cleanup();
      if (res.writableEnded || res.destroyed) return;
      const body = Buffer.concat(chunks);
      if (code !== 0 && !body.length) { res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end(err.slice(0, 500) || 'erro ' + code); }
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': body.length, 'Cache-Control': 'no-store' });
      res.end(body);
    });
  });
}

// projetos salvos em disco (pasta projetos/): qualquer navegador ou janela vê os mesmos
const PROJ_DIR = path.join(DATA, 'projetos');
function projects(req, res, id) {
  const json = (code, body) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(body); };
  if (id && !/^[\w-]{1,64}$/.test(id)) return json(400, '{}');
  fs.mkdirSync(PROJ_DIR, { recursive: true });
  const file = id && path.join(PROJ_DIR, id + '.json');
  if (req.method === 'GET' && !id) {
    const out = [];
    for (const f of fs.readdirSync(PROJ_DIR)) if (f.endsWith('.json')) { try { out.push(fs.readFileSync(path.join(PROJ_DIR, f), 'utf8')); } catch (e) { } }
    return json(200, '[' + out.join(',') + ']');
  }
  if (req.method === 'GET') return fs.readFile(file, 'utf8', (e, d) => (e ? json(404, 'null') : json(200, d)));
  if (req.method === 'DELETE') return fs.unlink(file, () => json(200, '{}'));
  if (req.method === 'PUT') {
    const parts = []; let size = 0;
    req.on('data', d => { size += d.length; if (size > 60e6) req.destroy(); else parts.push(d); });
    req.on('end', () => {
      const body = Buffer.concat(parts).toString('utf8');
      try { if (JSON.parse(body).id !== id) return json(400, '{}'); } catch (e) { return json(400, '{}'); }
      const tmp = file + '.tmp';
      fs.writeFile(tmp, body, e => (e ? json(500, '{}') : fs.rename(tmp, file, e2 => json(e2 ? 500 : 200, '{}'))));
    });
    return;
  }
  json(405, '{}');
}

// scripts de automação (pasta automacao/): a página lista, salva e exclui; o usuário também
// pode copiar arquivos .js para lá direto, como o autoload do Aegisub
const SCRIPT_DIR = path.join(DATA, 'automacao');
const SCRIPT_NAME = /^[\p{L}\p{N}_\-. ()]{1,80}\.(js|lua|moon)$/u;
function scripts(req, res, name) {
  const json = (code, body) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(body); };
  // o nome vira caminho de arquivo: nada de barras nem "..", só um arquivo .js dentro da pasta
  if (name != null && (!SCRIPT_NAME.test(name) || name.includes('..') || path.basename(name) !== name)) return json(400, '{}');
  fs.mkdirSync(SCRIPT_DIR, { recursive: true });
  const file = name && path.join(SCRIPT_DIR, name);
  if (req.method === 'GET' && !name) {
    const out = [];
    for (const f of fs.readdirSync(SCRIPT_DIR).sort((a, b) => a.localeCompare(b))) {
      if (!SCRIPT_NAME.test(f)) continue;
      try { if (fs.statSync(path.join(SCRIPT_DIR, f)).isFile()) out.push({ nome: f, codigo: fs.readFileSync(path.join(SCRIPT_DIR, f), 'utf8').replace(/^\uFEFF/, '') }); } catch (e) { }
    }
    return json(200, JSON.stringify(out));
  }
  if (!name) return json(405, '{}');
  if (req.method === 'DELETE') return fs.unlink(file, e => json(e && e.code !== 'ENOENT' ? 500 : 200, '{}'));
  if (req.method === 'PUT') {
    const parts = []; let size = 0;
    req.on('data', d => { size += d.length; if (size > 2e6) req.destroy(); else parts.push(d); });
    req.on('end', () => {
      const tmp = file + '.tmp';
      fs.writeFile(tmp, Buffer.concat(parts), e => (e ? json(500, '{}') : fs.rename(tmp, file, e2 => json(e2 ? 500 : 200, '{}'))));
    });
    return;
  }
  json(405, '{}');
}

// fontes instaladas: lê o nome de família direto da tabela "name" de cada arquivo.
// O nome do registro do Windows ("Arial Bold (TrueType)") não serve: o ASS e o navegador
// procuram a família como o GDI a vê (nameID 1), e é esse nome que precisa ir para o estilo.
// Só os cabeçalhos são lidos — a pasta de fontes passa fácil de 500 MB com as asiáticas.
const FONT_EXT = /\.(ttf|otf|ttc|otc)$/i;
function fontDirs() {
  const home = os.homedir();
  if (process.platform === 'win32') {
    const win = process.env.WINDIR || 'C:\\Windows';
    const local = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
    return [path.join(win, 'Fonts'), path.join(local, 'Microsoft', 'Windows', 'Fonts')];
  }
  if (process.platform === 'darwin') return ['/System/Library/Fonts', '/Library/Fonts', path.join(home, 'Library', 'Fonts')];
  return ['/usr/share/fonts', '/usr/local/share/fonts', path.join(home, '.fonts'), path.join(home, '.local', 'share', 'fonts')];
}
async function readAt(fd, pos, len) {
  const b = Buffer.alloc(len);
  const { bytesRead } = await fd.read(b, 0, len, pos);
  return b.subarray(0, bytesRead);
}
/** famílias (nameID 1, inglês quando houver) de um sfnt que começa em `off` */
async function sfntFamily(fd, off) {
  const head = await readAt(fd, off, 12);
  if (head.length < 12) return null;
  const n = head.readUInt16BE(4);
  const dir = await readAt(fd, off + 12, n * 16);
  // estilo da face (head.macStyle: bit 0 negrito, bit 1 itálico), para achar a variação certa da família
  let style = 0;
  for (let i = 0; i + 16 <= dir.length; i += 16) {
    if (dir.toString('latin1', i, i + 4) !== 'head') continue;
    const h = await readAt(fd, dir.readUInt32BE(i + 8), 54);
    if (h.length >= 46) style = h.readUInt16BE(44);
  }
  for (let i = 0; i + 16 <= dir.length; i += 16) {
    if (dir.toString('latin1', i, i + 4) !== 'name') continue;
    const tOff = dir.readUInt32BE(i + 8), tLen = Math.min(dir.readUInt32BE(i + 12), 256 * 1024);
    const t = await readAt(fd, tOff, tLen);
    if (t.length < 6) return null;
    const count = t.readUInt16BE(2), strOff = t.readUInt16BE(4);
    let best = null, bestRank = 99;
    for (let r = 0; r < count; r++) {
      const p = 6 + r * 12;
      if (p + 12 > t.length) break;
      const plat = t.readUInt16BE(p), enc = t.readUInt16BE(p + 2), lang = t.readUInt16BE(p + 4), id = t.readUInt16BE(p + 6);
      if (id !== 1) continue;
      const len = t.readUInt16BE(p + 8), so = strOff + t.readUInt16BE(p + 10);
      if (so + len > t.length) continue;
      let s, rank;
      if (plat === 3 && (enc === 1 || enc === 0 || enc === 10)) {
        const sw = Buffer.from(t.subarray(so, so + len)); sw.swap16();
        s = sw.toString('utf16le'); rank = lang === 0x409 ? 0 : 2;
      } else if (plat === 1 && enc === 0) { s = t.toString('latin1', so, so + len); rank = lang === 0 ? 1 : 3; }
      else continue;
      if (rank < bestRank && s.trim()) { best = s.trim(); bestRank = rank; }
    }
    return best && { family: best, bold: !!(style & 1), italic: !!(style & 2) };
  }
  return null;
}
async function fontFamilies(file) {
  const fd = await fs.promises.open(file, 'r');
  try {
    const tag = (await readAt(fd, 0, 12));
    if (tag.length < 12) return [];
    if (tag.toString('latin1', 0, 4) === 'ttcf') {
      const n = Math.min(tag.readUInt32BE(8), 64);
      const offs = await readAt(fd, 12, n * 4);
      const out = [];
      for (let i = 0; i + 4 <= offs.length; i += 4) { const f = await sfntFamily(fd, offs.readUInt32BE(i)); if (f) out.push(Object.assign(f, { file, index: i / 4 })); }
      return out;
    }
    const f = await sfntFamily(fd, 0);
    return f ? [Object.assign(f, { file, index: 0 })] : [];
  } finally { await fd.close(); }
}
async function listFontFiles(dir, depth = 0, out = []) {
  let ents;
  try { ents = await fs.promises.readdir(dir, { withFileTypes: true }); } catch (e) { return out; }
  for (const e of ents) {
    const p = path.join(dir, e.name);
    if (e.isDirectory() && depth < 4) await listFontFiles(p, depth + 1, out);
    else if (FONT_EXT.test(e.name)) out.push(p);
  }
  return out;
}
let fontsCache = null;
function installedFonts() {
  // a lista é montada uma vez por execução do servidor; fonte instalada depois pede reiniciar o app
  if (!fontsCache) fontsCache = (async () => {
    const files = [];
    for (const d of fontDirs()) await listFontFiles(d, 0, files);
    const names = new Set();
    const faces = new Map(); // família em minúsculas → faces (arquivo, índice no .ttc, negrito, itálico)
    for (let i = 0; i < files.length; i += 32) {
      const part = await Promise.all(files.slice(i, i + 32).map(f => fontFamilies(f).catch(() => [])));
      part.flat().forEach(n => {
        if (n.family.startsWith('.')) return;
        names.add(n.family);
        const k = n.family.toLowerCase();
        if (!faces.has(k)) faces.set(k, []);
        faces.get(k).push(n);
      });
    }
    fontFaces = faces;
    return [...names].sort((a, b) => a.localeCompare(b, 'pt', { sensitivity: 'base' }));
  })();
  return fontsCache;
}
let fontFaces = null;
/** o arquivo de uma fonte instalada, para os scripts do Aegisub converterem texto em desenho (Yutils).
    Só famílias da lista de fontes instaladas: o caminho nunca vem da página */
async function fontFile(req, res) {
  const q = new URL(req.url, 'http://x').searchParams;
  await installedFonts();
  const list = fontFaces.get(String(q.get('f') || '').toLowerCase());
  if (!list) { res.writeHead(404, { 'X-Font-Missing': '1' }); return res.end(); }
  const bold = q.get('b') === '1', italic = q.get('i') === '1';
  // a face com o mesmo estilo; senão a mais próxima (negrito pesa mais que itálico, como no GDI)
  const best = list.slice().sort((a, b) => ((a.bold !== bold) * 2 + (a.italic !== italic)) - ((b.bold !== bold) * 2 + (b.italic !== italic)))[0];
  fs.readFile(best.file, (e, buf) => {
    if (e) { res.writeHead(500); return res.end(); }
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store', 'X-Font-Index': String(best.index),
      'X-Font-Bold': best.bold ? '1' : '0', 'X-Font-Italic': best.italic ? '1' : '0' });
    res.end(buf);
  });
}

function serveFile(file, req, res) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); return res.end('Não encontrado'); }
    const headers = { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || (MEDIA_EXT.test(file) ? 'video/mp4' : 'application/octet-stream'), 'Cache-Control': 'no-store' };
    const range = req.headers.range;
    if (range) {
      const m = /bytes=(\d*)-(\d*)/.exec(range);
      const start = m[1] ? Number(m[1]) : 0, end = Math.min(st.size - 1, m[2] ? Number(m[2]) : st.size - 1);
      res.writeHead(206, Object.assign(headers, { 'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1 }));
      fs.createReadStream(file, { start, end }).pipe(res);
    } else {
      res.writeHead(200, Object.assign(headers, { 'Content-Length': st.size, 'Accept-Ranges': 'bytes' }));
      fs.createReadStream(file).pipe(res);
    }
  });
}

http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  // vídeo do projeto, lido direto do lugar onde está no disco (a janela do app guarda o caminho)
  if (p === '/api/file') {
    const q = new URL(req.url, 'http://x').searchParams;
    const fp = q.get('p') || '';
    const host = req.headers.host || '';
    if (q.get('k') !== FILE_KEY || !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host) || !path.isAbsolute(fp) || !MEDIA_EXT.test(fp)) { res.writeHead(403); return res.end(); }
    return serveFile(path.normalize(fp), req, res);
  }
  if (p.startsWith('/api/')) {
    if (!sameOrigin(req)) { res.writeHead(403); return res.end(); }
    if (p === '/api/info') { res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); return res.end(JSON.stringify({ ffmpeg: !!FFMPEG, fileKey: FILE_KEY })); }
    if (p === '/api/audio' && req.method === 'POST') return extractAudio(req, res);
    if (p === '/api/fonts') {
      return installedFonts().then(list => {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify(list));
      }, () => { fontsCache = null; res.writeHead(500); res.end('[]'); });
    }
    if (p === '/api/fontfile') return fontFile(req, res).catch(() => { if (!res.headersSent) { res.writeHead(500); res.end(); } });
    const pm = /^\/api\/projects(?:\/([^/]+))?$/.exec(p);
    if (pm) return projects(req, res, pm[1]);
    const sm = /^\/api\/scripts(?:\/([^/]+))?$/.exec(p);
    if (sm) return scripts(req, res, sm[1]);
    res.writeHead(404); return res.end();
  }
  if (p === '/') p = '/index.html';
  const file = path.normalize(path.join(ROOT, p));
  if (!file.startsWith(ROOT) || file.startsWith(PROJ_DIR)) { res.writeHead(403); return res.end(); }
  serveFile(file, req, res);
}).listen(PORT, '127.0.0.1', () => console.log(`NikoSubs rodando em http://localhost:${PORT}` + (FFMPEG ? ' (FFmpeg disponível)' : '')));
