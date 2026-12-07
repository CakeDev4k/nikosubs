// Janela de app do NikoSubs (Electron). Rodando da pasta (npm start) é a janela de testes;
// empacotada (npm run dist) é o app instalado. Abre o servidor local numa janela sem borda: o cabeçalho do app é a barra
// da janela e os botões minimizar/maximizar/fechar seguem as cores do tema.
const { app, BrowserWindow, ipcMain, session, shell, dialog } = require('electron');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');
const fs = require('fs');

// registro de falhas da janela (placa de vídeo, página), para investigar telas pretas
// instalado, a pasta do programa é só leitura: o registro vai para a pasta do usuário
const LOG = path.join(app.isPackaged ? app.getPath('userData') : __dirname, 'registro.log');
function log(...a) { try { fs.appendFileSync(LOG, new Date().toISOString() + ' ' + a.map(x => typeof x === 'string' ? x : JSON.stringify(x)).join(' ') + '\n'); } catch (e) { } }

// instalado, os arquivos do app vão para app/ dentro do pacote (ver "build" no package.json)
const ROOT = app.isPackaged ? path.join(__dirname, 'app') : path.join(__dirname, '..');
// porta própria do instalado: se o servidor de testes (5317) estiver ligado, o app não abre ele
// por engano, e as configurações do navegador (presas à porta) ficam separadas
const PORT = app.isPackaged ? 5417 : 5317;
const URL = `http://localhost:${PORT}/`;
const BAR_H = 59; // altura do cabeçalho do app menos a linha de baixo (a linha continua visível sob os botões)

app.setAppUserModelId('NikoSubs');
if (!app.requestSingleInstanceLock()) app.quit();

/** o servidor local está no ar? */
function ping() {
  return new Promise(res => {
    const r = http.get(URL + 'api/projects', { headers: { 'x-lumina': '1' }, timeout: 800 }, x => { x.resume(); res(x.statusCode === 200); });
    r.on('error', () => res(false));
    r.on('timeout', () => { r.destroy(); res(false); });
  });
}
/** liga o servidor (fica rodando depois que a janela fecha, como o .bat fazia) */
async function ensureServer() {
  if (await ping()) return true;
  if (app.isPackaged) {
    // instalado: o servidor roda dentro do próprio app e fecha junto com ele;
    // projetos e scripts ficam em %APPDATA%NikoSubs, que a desinstalação não apaga
    process.env.NIKOSUBS_PORT = String(PORT);
    process.env.NIKOSUBS_DATA = app.getPath('userData');
    try { require(path.join(ROOT, 'servidor.js')); } catch (e) { log('servidor não subiu', String(e && e.stack || e)); }
    for (let i = 0; i < 40; i++) { if (await ping()) return true; await new Promise(r => setTimeout(r, 150)); }
    return false;
  }
  const opts = { cwd: ROOT, detached: true, stdio: 'ignore', windowsHide: true };
  let child;
  try { child = spawn('node', ['servidor.js'], opts); }
  catch (e) { child = null; }
  if (!child || !child.pid) child = spawn(process.execPath, ['servidor.js'], Object.assign({}, opts, { env: Object.assign({}, process.env, { ELECTRON_RUN_AS_NODE: '1' }) }));
  child.on('error', () => { });
  child.unref();
  for (let i = 0; i < 40 && !(await ping()); i++) await new Promise(r => setTimeout(r, 150));
  return true;
}

let win = null;
async function createWindow() {
  if (!(await ensureServer())) {
    dialog.showErrorBox('NikoSubs', `Não deu para iniciar o servidor local na porta ${PORT}. Outro programa pode estar usando essa porta.`);
    return app.quit();
  }
  win = new BrowserWindow({
    width: 1500, height: 920, minWidth: 760, minHeight: 520,
    title: 'NikoSubs',
    icon: path.join(ROOT, 'icons', 'icon-256.png'),
    backgroundColor: '#0f171e',
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#0f171e', symbolColor: '#e6edf3', height: BAR_H },
    show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, spellcheck: false },
  });
  win.removeMenu();
  win.once('ready-to-show', () => win.show());
  win.on('page-title-updated', e => e.preventDefault());
  // links externos vão para o navegador padrão
  win.webContents.setWindowOpenHandler(({ url }) => { if (!url.startsWith(URL)) shell.openExternal(url); return { action: 'deny' }; });
  // atalhos de desenvolvimento: F5 recarrega, F12 abre o inspetor
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F5' || (input.control && input.key.toLowerCase() === 'r')) { win.webContents.reloadIgnoringCache(); e.preventDefault(); }
    else if (input.key === 'F12' || (input.control && input.shift && input.key.toLowerCase() === 'i')) { win.webContents.toggleDevTools(); e.preventDefault(); }
  });
  // ao mudar o tamanho da janela, pede um redesenho completo quando o movimento para:
  // evita a tela ficar preta ou pela metade depois de maximizar, encaixar ou arrastar a borda
  let repaintT = 0;
  const repaint = () => { clearTimeout(repaintT); repaintT = setTimeout(() => { if (win && !win.isDestroyed()) win.webContents.invalidate(); }, 120); };
  for (const ev of ['resize', 'resized', 'maximize', 'unmaximize', 'restore', 'enter-full-screen', 'leave-full-screen', 'show']) win.on(ev, repaint);
  win.webContents.on('render-process-gone', (e, d) => { log('página caiu', d); if (!win.isDestroyed()) win.webContents.reload(); });
  win.webContents.on('unresponsive', () => log('página travou'));
  win.loadURL(URL);
}

// se o processo da placa de vídeo cair, o Electron o reinicia; redesenha a janela quando voltar
app.on('child-process-gone', (e, d) => {
  log('processo caiu', d);
  if (d && d.type === 'GPU') setTimeout(() => { if (win && !win.isDestroyed()) win.webContents.invalidate(); }, 500);
});

ipcMain.on('lumina:titlebar', (e, c) => {
  if (!win || !c) return;
  try { win.setTitleBarOverlay({ color: String(c.color || '#0f171e'), symbolColor: String(c.symbolColor || '#e6edf3'), height: BAR_H }); } catch (err) { }
});

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.whenReady().then(() => {
  // só a própria página do app (localhost:PORT) recebe permissões (arquivos, áudio, tela cheia)
  const own = wc => (wc && wc.getURL ? wc.getURL() : '').startsWith(URL);
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb) => cb(own(wc)));
  session.defaultSession.setPermissionCheckHandler(wc => own(wc));
  createWindow();
});
app.on('window-all-closed', () => app.quit());
