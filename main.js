const { app, BrowserWindow, clipboard, nativeImage, Tray, Menu, globalShortcut, ipcMain, protocol, net, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const http = require('http');
const { WebSocketServer } = require('ws');
const AdmZip = require('adm-zip');
const store = require('./store');

// Single instance lock
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) { app.quit(); }

let win = null;
let tray = null;
let history = [];
let todos = [];
let lastText = '';
let lastImageHash = '';
let wss = null;
let httpServer = null;
let lastDeleted = null;
let undoTimeout = null;
let darkMode = false;
const SYNC_PORT = 9527;
const HTTP_PORT = 9528;
function getSettingsFile() { return path.join(app.getPath('userData'), 'settings.json'); }

app.on('second-instance', () => {
  if (win) {
    if (win.isMinimized()) win.restore();
    if (!win.isVisible()) win.show();
    win.focus();
  }
});

function loadSettings() {
  try { return JSON.parse(fs.readFileSync(getSettingsFile(), 'utf-8')); }
  catch { return { darkMode: false, bounds: null }; }
}

function saveSettings(s) {
  fs.writeFileSync(getSettingsFile(), JSON.stringify(s, null, 2), 'utf-8');
}

function saveWindowBounds() {
  if (!win || win.isDestroyed()) return;
  const bounds = win.getBounds();
  const settings = loadSettings();
  settings.bounds = { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height };
  saveSettings(settings);
}

function getLocalIPs() {
  const os = require('os');
  const ips = [];
  const ifaces = os.networkInterfaces();
  for (const name of Object.keys(ifaces)) {
    for (const iface of ifaces[name]) {
      if (iface.family === 'IPv4' && !iface.internal) ips.push(iface.address);
    }
  }
  return ips;
}

function createTrayIcon() {
  const img = nativeImage.createFromPath(path.join(__dirname, 'icon.png'));
  return img.isEmpty() ? nativeImage.createEmpty() : img;
}

function createWindow() {
  const settings = loadSettings();
  const iconPath = path.join(__dirname, 'icon.png');
  const opts = {
    width: 390, height: 580,
    minWidth: 300, minHeight: 420,
    frame: false, transparent: true, resizable: true,
    skipTaskbar: false, icon: iconPath,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, backgroundThrottling: true
    }
  };
  if (settings.bounds) {
    opts.x = settings.bounds.x;
    opts.y = settings.bounds.y;
    opts.width = settings.bounds.width;
    opts.height = settings.bounds.height;
  }
  win = new BrowserWindow(opts);
  if (!settings.bounds) win.center();
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.on('resize', saveWindowBounds);
  win.on('move', saveWindowBounds);
  win.on('show', () => {
    win.webContents.send('focus-search');
    win.webContents.send('lan-info', { ips: getLocalIPs(), httpPort: HTTP_PORT });
  });
  win.on('close', (e) => { if (tray) { e.preventDefault(); win.hide(); } });
}

function setupTray() {
  tray = new Tray(createTrayIcon());
  tray.setToolTip('Clipboard Manager');
  const isAutoStart = app.getLoginItemSettings().openAtLogin;
  const menu = Menu.buildFromTemplate([
    { label: 'Show / Hide', click: toggleWindow },
    { label: 'Start with Windows', type: 'checkbox', checked: isAutoStart, click: (item) => app.setLoginItemSettings({ openAtLogin: item.checked }) },
    { type: 'separator' },
    { label: 'Export backup...', click: () => exportData() },
    { label: 'Import backup...', click: () => importData() },
    { type: 'separator' },
    { label: 'Quit', click: () => { tray = null; app.quit(); } }
  ]);
  tray.setContextMenu(menu);
  tray.on('click', toggleWindow);
}

function toggleWindow() {
  if (!win || win.isDestroyed()) return;
  win.isVisible() ? win.hide() : (win.show(), win.focus());
}

function setupShortcuts() { globalShortcut.register('Ctrl+Shift+V', toggleWindow); }

// --- Clipboard polling ---
function pollClipboard() {
  const img = clipboard.readImage();
  if (!img.isEmpty()) {
    const buf = img.toPNG();
    if (buf.length < 256) { checkText(); return; }
    const hash = crypto.createHash('md5').update(buf).digest('hex');
    if (hash !== lastImageHash) {
      lastImageHash = hash;
      const id = crypto.randomUUID();
      const filename = `${id}.png`;
      fs.writeFileSync(path.join(store.IMAGES_DIR, filename), buf);
      const item = { id, type: 'image', content: filename, hash, timestamp: Date.now(), pinned: false, favorite: false };
      const r = store.addItem(history, item);
      history = r.history;
      if (r.isNew) { notifyRenderer(); broadcastSync({ type: 'new-item', item: formatItem(item) }); }
    }
    lastText = ''; return;
  }
  checkText();
}

function checkText() {
  const text = clipboard.readText();
  if (text && text !== lastText) {
    lastText = text; lastImageHash = '';
    const item = { id: crypto.randomUUID(), type: 'text', content: text, timestamp: Date.now(), pinned: false, favorite: false };
    const r = store.addItem(history, item);
    history = r.history;
    if (r.isNew) { notifyRenderer(); broadcastSync({ type: 'new-item', item: formatItem(item) }); }
  }
}

function formatItem(item) {
  if (item.type === 'image') {
    try { return { ...item, imageBase64: fs.readFileSync(path.join(store.IMAGES_DIR, item.content)).toString('base64') }; }
    catch { return item; }
  }
  return item;
}

function formatHistory(items) { return items.map(h => ({ ...h })); }
function notifyRenderer() { if (win && !win.isDestroyed()) win.webContents.send('history-update', formatHistory(history)); }

// --- Sync ---
function setupSyncServer() {
  httpServer = http.createServer((req, res) => {
    if (req.url === '/' || req.url === '/mobile') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(fs.readFileSync(path.join(__dirname, 'renderer', 'mobile.html'), 'utf-8'));
    } else { res.writeHead(404); res.end('Not found'); }
  });
  httpServer.on('error', (err) => { console.error('HTTP server error:', err.message); });
  httpServer.listen(HTTP_PORT, '0.0.0.0', () => console.log(`Mobile: http://<ip>:${HTTP_PORT}`));
  wss = new WebSocketServer({ server: httpServer });
  wss.on('connection', (ws) => {
    ws.send(JSON.stringify({ type: 'sync-all', history: history.map(formatItem) }));
    ws.on('message', (d) => { try { handleSyncMessage(JSON.parse(d.toString()), ws); } catch {} });
  });
}

function handleSyncMessage(msg, ws) {
  if (msg.type === 'send-text') {
    if (msg.content && msg.content !== lastText) {
      lastText = msg.content; lastImageHash = '';
      clipboard.writeText(msg.content);
      const item = { id: crypto.randomUUID(), type: 'text', content: msg.content, timestamp: Date.now(), pinned: false, favorite: false };
      const r = store.addItem(history, item);
      history = r.history; notifyRenderer(); broadcastSync({ type: 'new-item', item: formatItem(item) }, ws);
    }
  } else if (msg.type === 'send-image') {
    const buf = Buffer.from(msg.content, 'base64');
    const hash = crypto.createHash('md5').update(buf).digest('hex');
    if (hash !== lastImageHash) {
      lastImageHash = hash; lastText = '';
      const id = crypto.randomUUID(); const fn = `${id}.png`;
      fs.writeFileSync(path.join(store.IMAGES_DIR, fn), buf);
      const img = nativeImage.createFromPath(path.join(store.IMAGES_DIR, fn));
      if (!img.isEmpty()) clipboard.writeImage(img);
      const item = { id, type: 'image', content: fn, hash, timestamp: Date.now(), pinned: false, favorite: false };
      const r = store.addItem(history, item);
      history = r.history; notifyRenderer(); broadcastSync({ type: 'new-item', item: formatItem(item) }, ws);
    }
  } else if (msg.type === 'request-image') {
    const item = history.find(h => h.id === msg.id);
    if (item && item.type === 'image') {
      try { ws.send(JSON.stringify({ type: 'image-data', id: item.id, content: fs.readFileSync(path.join(store.IMAGES_DIR, item.content)).toString('base64') })); } catch {}
    }
  }
}

function broadcastSync(msg, excludeWs) {
  if (!wss) return;
  wss.clients.forEach(c => { if (c !== excludeWs && c.readyState === 1) c.send(JSON.stringify(msg)); });
}

// --- Export/Import ---
async function exportData() {
  const r = await dialog.showSaveDialog(win, {
    title: 'Export backup',
    defaultPath: `clipboard-backup-${new Date().toISOString().slice(0, 10)}.zip`,
    filters: [{ name: 'ZIP', extensions: ['zip'] }]
  });
  if (r.canceled) return;
  try {
    const zip = new AdmZip();
    zip.addLocalFolder(app.getPath('userData'));
    zip.writeZip(r.filePath);
    if (win && !win.isDestroyed()) win.webContents.send('toast', 'Backup exported');
  } catch (e) { if (win && !win.isDestroyed()) win.webContents.send('toast', 'Export failed'); }
}

async function importData() {
  const r = await dialog.showOpenDialog(win, {
    title: 'Import backup',
    filters: [{ name: 'ZIP', extensions: ['zip'] }],
    properties: ['openFile']
  });
  if (r.canceled || !r.filePaths.length) return;
  try {
    const zip = new AdmZip(r.filePaths[0]);
    zip.extractAllTo(app.getPath('userData'), true);
    history = store.loadHistory();
    todos = store.loadTodos();
    lastText = ''; lastImageHash = '';
    notifyRenderer();
    if (win && !win.isDestroyed()) win.webContents.send('todos-update', todos);
    if (win && !win.isDestroyed()) win.webContents.send('toast', 'Backup restored');
  } catch (e) { if (win && !win.isDestroyed()) win.webContents.send('toast', 'Import failed'); }
}

// --- IPC ---
function setupIPC() {
  ipcMain.handle('get-history', () => formatHistory(history));
  ipcMain.handle('copy-item', (_e, item) => {
    if (item.type === 'text') clipboard.writeText(item.content);
    else {
      try { const img = nativeImage.createFromPath(path.join(store.IMAGES_DIR, item.content)); if (!img.isEmpty()) clipboard.writeImage(img); } catch {}
    }
  });

  ipcMain.handle('delete-item', (_e, id) => {
    const item = history.find(h => h.id === id);
    if (item) {
      // Store for undo
      lastDeleted = { ...item };
      if (item.type === 'image') {
        try { lastDeleted._imageBuffer = fs.readFileSync(path.join(store.IMAGES_DIR, item.content)); } catch {}
      }
      clearTimeout(undoTimeout);
      undoTimeout = setTimeout(() => { lastDeleted = null; }, 5000);
    }
    history = store.removeItem(history, id);
    notifyRenderer();
  });

  ipcMain.handle('undo-delete', () => {
    if (!lastDeleted) return false;
    const item = { ...lastDeleted };
    delete item._imageBuffer;
    if (lastDeleted.type === 'image' && lastDeleted._imageBuffer) {
      fs.writeFileSync(path.join(store.IMAGES_DIR, lastDeleted.content), lastDeleted._imageBuffer);
    }
    const r = store.addItem(history, item);
    history = r.history;
    lastDeleted = null;
    clearTimeout(undoTimeout);
    notifyRenderer();
    return true;
  });

  ipcMain.handle('delete-items', (_e, ids) => {
    for (const id of ids) {
      history = store.removeItem(history, id);
    }
    notifyRenderer();
  });

  ipcMain.handle('favorite-items', (_e, ids) => {
    for (const id of ids) {
      const item = history.find(h => h.id === id);
      if (item && !item.favorite) {
        item.favorite = true;
        item.pinned = false;
      }
    }
    store.saveHistory(history);
    notifyRenderer();
  });

  ipcMain.handle('clear-all', () => { history = store.clearHistory(history); lastText = ''; lastImageHash = ''; notifyRenderer(); });
  ipcMain.handle('toggle-pin', (_e, id) => { history = store.togglePin(history, id); notifyRenderer(); });
  ipcMain.handle('toggle-favorite', (_e, id) => { history = store.toggleFavorite(history, id); notifyRenderer(); });

  ipcMain.handle('get-image-base64', (_e, id) => {
    const item = history.find(h => h.id === id);
    if (item && item.type === 'image') {
      try { return `data:image/png;base64,${fs.readFileSync(path.join(store.IMAGES_DIR, item.content)).toString('base64')}`; }
      catch { return null; }
    }
    return null;
  });

  ipcMain.handle('toggle-always-on-top', () => {
    if (!win || win.isDestroyed()) return false;
    const cur = win.isAlwaysOnTop();
    win.setAlwaysOnTop(!cur);
    return !cur;
  });
  ipcMain.handle('get-always-on-top', () => (win && !win.isDestroyed()) ? win.isAlwaysOnTop() : false);

  // Dark mode
  ipcMain.handle('get-dark-mode', () => darkMode);
  ipcMain.handle('set-dark-mode', (_e, val) => {
    darkMode = val;
    saveSettings({ darkMode: val });
  });

  // Export/Import from renderer
  ipcMain.handle('export-data', () => { exportData(); });
  ipcMain.handle('import-data', () => { importData(); });

  // Drag & drop handlers
  ipcMain.handle('prepare-drag', (_e, id) => {
    const item = history.find(h => h.id === id);
    if (!item) return null;
    if (item.type === 'text') clipboard.writeText(item.content);
    else {
      try { const img = nativeImage.createFromPath(path.join(store.IMAGES_DIR, item.content)); if (!img.isEmpty()) clipboard.writeImage(img); } catch {}
      return path.join(store.IMAGES_DIR, item.content);
    }
    const tmpDir = path.join(app.getPath('userData'), 'temp');
    if (!fs.existsSync(tmpDir)) fs.mkdirSync(tmpDir, { recursive: true });
    const tmp = path.join(tmpDir, `${id}.txt`);
    fs.writeFileSync(tmp, item.content, 'utf-8');
    return tmp;
  });

  ipcMain.handle('handle-drop-text', (_e, text) => {
    if (text && text !== lastText) {
      lastText = text; lastImageHash = '';
      const item = { id: crypto.randomUUID(), type: 'text', content: text, timestamp: Date.now(), pinned: false, favorite: false };
      const r = store.addItem(history, item);
      history = r.history; notifyRenderer();
    }
  });

  ipcMain.handle('handle-drop-image', (_e, base64) => {
    const buf = Buffer.from(base64, 'base64');
    const hash = crypto.createHash('md5').update(buf).digest('hex');
    if (hash !== lastImageHash) {
      lastImageHash = hash; lastText = '';
      const id = crypto.randomUUID(); const fn = `${id}.png`;
      fs.writeFileSync(path.join(store.IMAGES_DIR, fn), buf);
      const item = { id, type: 'image', content: fn, hash, timestamp: Date.now(), pinned: false, favorite: false };
      const r = store.addItem(history, item);
      history = r.history; notifyRenderer();
    }
  });

  ipcMain.handle('handle-drop-file', (_e, fp) => {
    try {
      const ext = path.extname(fp).toLowerCase();
      if (['.png','.jpg','.jpeg','.gif','.webp','.bmp','.svg'].includes(ext)) {
        const buf = fs.readFileSync(fp);
        const hash = crypto.createHash('md5').update(buf).digest('hex');
        if (hash !== lastImageHash) {
          lastImageHash = hash; lastText = '';
          const id = crypto.randomUUID(); const fn = `${id}.png`;
          fs.writeFileSync(path.join(store.IMAGES_DIR, fn), nativeImage.createFromPath(fp).toPNG());
          const item = { id, type: 'image', content: fn, hash, timestamp: Date.now(), pinned: false, favorite: false };
          const r = store.addItem(history, item);
          history = r.history; notifyRenderer();
        }
      } else {
        const text = fs.readFileSync(fp, 'utf-8');
        if (text && text !== lastText) {
          lastText = text; lastImageHash = '';
          const item = { id: crypto.randomUUID(), type: 'text', content: text, timestamp: Date.now(), pinned: false, favorite: false };
          const r = store.addItem(history, item);
          history = r.history; notifyRenderer();
        }
      }
    } catch {}
  });

  ipcMain.handle('close-window', () => {
    if (win && !win.isDestroyed()) {
      if (tray) win.hide();
      else win.close();
    }
  });

  ipcMain.handle('get-lan-info', () => ({ ips: getLocalIPs(), httpPort: HTTP_PORT }));

  // Todos
  ipcMain.handle('get-todos', () => todos);
  ipcMain.handle('add-todo', (_e, text, deadline) => {
    const todo = { id: crypto.randomUUID(), text, deadline: deadline || null, done: false, timestamp: Date.now() };
    todos.unshift(todo);
    store.saveTodos(todos);
    if (win && !win.isDestroyed()) win.webContents.send('todos-update', todos);
  });
  ipcMain.handle('toggle-todo', (_e, id) => {
    const todo = todos.find(t => t.id === id);
    if (todo) { todo.done = !todo.done; store.saveTodos(todos); }
    if (win && !win.isDestroyed()) win.webContents.send('todos-update', todos);
  });
  ipcMain.handle('delete-todo', (_e, id) => {
    todos = todos.filter(t => t.id !== id);
    store.saveTodos(todos);
    if (win && !win.isDestroyed()) win.webContents.send('todos-update', todos);
  });
  ipcMain.handle('clear-done-todos', () => {
    todos = todos.filter(t => !t.done);
    store.saveTodos(todos);
    if (win && !win.isDestroyed()) win.webContents.send('todos-update', todos);
  });
}

function setupProtocol() {
  protocol.handle('clipboard', (req) => {
    const fp = path.join(app.getPath('userData'), req.url.replace('clipboard://', ''));
    return net.fetch(`file:///${fp.replace(/\\/g, '/')}`);
  });
}

app.whenReady().then(() => {
  const settings = loadSettings();
  darkMode = settings.darkMode || false;
  setupProtocol();
  history = store.loadHistory();
  todos = store.loadTodos();
  setupIPC();
  createWindow();
  if (darkMode && win && !win.isDestroyed()) win.webContents.send('dark-mode', true);
  setupTray();
  setupShortcuts();
  // Defer non-critical startup to keep window responsive
  setImmediate(() => {
    setupSyncServer();
    setInterval(pollClipboard, 500);
  });
});

app.on('window-all-closed', () => {});
app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  if (wss) wss.close();
  if (httpServer) httpServer.close();
});
