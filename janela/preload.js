// Ponte mínima entre a página e a janela: cores da barra e o caminho dos vídeos abertos
// (para o projeto reabrir o vídeo sozinho da próxima vez).
const { contextBridge, ipcRenderer, webUtils } = require('electron');
contextBridge.exposeInMainWorld('luminaWindow', {
  frame: true,
  pathFor: f => { try { return webUtils.getPathForFile(f) || ''; } catch (e) { return ''; } },
  setTitleBar: (color, symbolColor) => ipcRenderer.send('lumina:titlebar', { color, symbolColor }),
});
