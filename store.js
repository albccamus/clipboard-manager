const fs = require('fs');
const path = require('path');
const { app } = require('electron');

function getDataDir() { return app.getPath('userData'); }
const HISTORY_FILE = () => path.join(getDataDir(), 'history.json');
const TODOS_FILE = () => path.join(getDataDir(), 'todos.json');
const IMAGES_DIR = () => path.join(getDataDir(), 'images');
const MAX_HISTORY = 200;

function ensureDirs() {
  const d = getDataDir();
  const i = IMAGES_DIR();
  if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true });
  if (!fs.existsSync(i)) fs.mkdirSync(i, { recursive: true });
}

// --- History ---
function loadHistory() {
  ensureDirs();
  try { return JSON.parse(fs.readFileSync(HISTORY_FILE(), 'utf-8')); }
  catch { return []; }
}

function saveHistory(history) {
  ensureDirs();
  fs.writeFileSync(HISTORY_FILE(), JSON.stringify(history, null, 2), 'utf-8');
}

function addItem(history, item) {
  if (item.type === 'text') {
    const dup = history.find(h => h.type === 'text' && h.content === item.content);
    if (dup) {
      history = history.filter(h => h.id !== dup.id);
      dup.timestamp = Date.now();
      history.unshift(dup);
      saveHistory(history);
      return { history, item: dup, isNew: false };
    }
  }
  if (item.type === 'image' && item.hash) {
    const dup = history.find(h => h.type === 'image' && h.hash === item.hash);
    if (dup) {
      history = history.filter(h => h.id !== dup.id);
      dup.timestamp = Date.now();
      history.unshift(dup);
      saveHistory(history);
      return { history, item: dup, isNew: false };
    }
  }
  history.unshift(item);
  const result = prune(history);
  saveHistory(result);
  return { history: result, item, isNew: true };
}

function removeItem(history, id) {
  const item = history.find(h => h.id === id);
  if (item && item.type === 'image') {
    const imgPath = path.join(IMAGES_DIR(), item.content);
    try { if (fs.existsSync(imgPath)) fs.unlinkSync(imgPath); } catch {}
  }
  history = history.filter(h => h.id !== id);
  saveHistory(history);
  return history;
}

function clearHistory(history) {
  for (const item of history) {
    if (item.type === 'image') {
      const imgPath = path.join(IMAGES_DIR(), item.content);
      try { if (fs.existsSync(imgPath)) fs.unlinkSync(imgPath); } catch {}
    }
  }
  saveHistory([]);
  return [];
}

function togglePin(history, id) {
  const item = history.find(h => h.id === id);
  if (item) { item.pinned = !item.pinned; saveHistory(history); }
  return history;
}

function toggleFavorite(history, id) {
  const item = history.find(h => h.id === id);
  if (item) {
    item.favorite = !item.favorite;
    if (item.favorite) item.pinned = false;
    saveHistory(history);
  }
  return history;
}

function prune(history) {
  if (history.length <= MAX_HISTORY) return history;
  const protected_ = history.filter(h => h.pinned || h.favorite);
  const unprotected = history.filter(h => !h.pinned && !h.favorite);
  const keep = unprotected.slice(0, MAX_HISTORY - protected_.length);
  const toRemove = unprotected.slice(MAX_HISTORY - protected_.length);
  for (const item of toRemove) {
    if (item.type === 'image') {
      const imgPath = path.join(IMAGES_DIR(), item.content);
      try { if (fs.existsSync(imgPath)) fs.unlinkSync(imgPath); } catch {}
    }
  }
  return [...protected_, ...keep];
}

// --- Todos ---
function loadTodos() {
  ensureDirs();
  try { return JSON.parse(fs.readFileSync(TODOS_FILE(), 'utf-8')); }
  catch { return []; }
}

function saveTodos(todos) {
  ensureDirs();
  fs.writeFileSync(TODOS_FILE(), JSON.stringify(todos, null, 2), 'utf-8');
}

module.exports = {
  loadHistory, saveHistory, addItem, removeItem, clearHistory, togglePin, toggleFavorite,
  loadTodos, saveTodos,
  get IMAGES_DIR() { return IMAGES_DIR(); },
  MAX_HISTORY
};
