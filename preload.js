const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('clipboardAPI', {
  getHistory: () => ipcRenderer.invoke('get-history'),
  copyItem: (item) => ipcRenderer.invoke('copy-item', item),
  deleteItem: (id) => ipcRenderer.invoke('delete-item', id),
  deleteItems: (ids) => ipcRenderer.invoke('delete-items', ids),
  favoriteItems: (ids) => ipcRenderer.invoke('favorite-items', ids),
  clearAll: () => ipcRenderer.invoke('clear-all'),
  togglePin: (id) => ipcRenderer.invoke('toggle-pin', id),
  toggleFavorite: (id) => ipcRenderer.invoke('toggle-favorite', id),
  undoDelete: () => ipcRenderer.invoke('undo-delete'),
  getImageBase64: (id) => ipcRenderer.invoke('get-image-base64', id),

  toggleAlwaysOnTop: () => ipcRenderer.invoke('toggle-always-on-top'),
  getAlwaysOnTop: () => ipcRenderer.invoke('get-always-on-top'),

  getDarkMode: () => ipcRenderer.invoke('get-dark-mode'),
  setDarkMode: (v) => ipcRenderer.invoke('set-dark-mode', v),

  exportData: () => ipcRenderer.invoke('export-data'),
  importData: () => ipcRenderer.invoke('import-data'),

  prepareDrag: (id) => ipcRenderer.invoke('prepare-drag', id),
  handleDropText: (t) => ipcRenderer.invoke('handle-drop-text', t),
  handleDropImage: (b64) => ipcRenderer.invoke('handle-drop-image', b64),
  handleDropFile: (fp) => ipcRenderer.invoke('handle-drop-file', fp),

  closeWindow: () => ipcRenderer.invoke('close-window'),
  getLanInfo: () => ipcRenderer.invoke('get-lan-info'),

  getTodos: () => ipcRenderer.invoke('get-todos'),
  addTodo: (text, dl) => ipcRenderer.invoke('add-todo', text, dl),
  toggleTodo: (id) => ipcRenderer.invoke('toggle-todo', id),
  deleteTodo: (id) => ipcRenderer.invoke('delete-todo', id),
  clearDoneTodos: () => ipcRenderer.invoke('clear-done-todos'),

  onHistoryUpdate: (cb) => ipcRenderer.on('history-update', (_e, h) => cb(h)),
  onTodosUpdate: (cb) => ipcRenderer.on('todos-update', (_e, t) => cb(t)),
  onLanInfo: (cb) => ipcRenderer.on('lan-info', (_e, i) => cb(i)),
  onDarkMode: (cb) => ipcRenderer.on('dark-mode', (_e, v) => cb(v)),
  onToast: (cb) => ipcRenderer.on('toast', (_e, m) => cb(m)),
  onFocusSearch: (cb) => ipcRenderer.on('focus-search', () => cb()),
  removeListener: (ch) => ipcRenderer.removeAllListeners(ch)
});
