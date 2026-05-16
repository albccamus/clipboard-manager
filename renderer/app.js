const api = window.clipboardAPI;

// DOM refs
const listEl = document.getElementById('list');
const emptyEl = document.getElementById('empty');
const searchEl = document.getElementById('search');
const countEl = document.getElementById('item-count');
const modalEl = document.getElementById('modal');
const modalImg = document.getElementById('modal-img');
const toastEl = document.getElementById('toast');
const toastMsg = document.getElementById('toast-msg');
const toastUndo = document.getElementById('toast-undo');
const dropOverlay = document.getElementById('drop-overlay');
const todoListEl = document.getElementById('todo-list');
const todoEmptyEl = document.getElementById('todo-empty');
const todoInput = document.getElementById('todo-input');
const todoDeadline = document.getElementById('todo-deadline');
const todoCount = document.getElementById('todo-count');
const lanDot = document.getElementById('lan-dot');
const lanText = document.getElementById('lan-text');
const btnAot = document.getElementById('settings-aot');
const btnDark = document.getElementById('settings-dark');
const toggleAot = document.getElementById('toggle-aot');
const toggleDark = document.getElementById('toggle-dark');
const btnSettings = document.getElementById('btn-settings');
const settingsMenu = document.getElementById('settings-menu');
const btnSortTodo = document.getElementById('btn-sort-todo');
const selBar = document.getElementById('sel-bar');
const selCount = document.getElementById('sel-count');
const badgeHistory = document.getElementById('badge-history');
const badgeFav = document.getElementById('badge-fav');
const badgeTodos = document.getElementById('badge-todos');

let currentHistory = [];
let currentTodos = [];
let filterText = '';
let currentTab = 'history';
let toastTimer = 0;
let dropCounter = 0;
let isAot = false;
let todoSortByDeadline = true;
let selectedIds = new Set();
let kbFocusIdx = -1;
let lastClickId = null;
let lastClickTime = 0;

// --- Toast ---
function showToast(msg, showUndo) {
  clearTimeout(toastTimer);
  toastMsg.textContent = msg;
  toastEl.classList.add('show');
  toastUndo.classList.toggle('show', !!showUndo);
  toastUndo.style.display = showUndo ? 'inline' : 'none';
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), showUndo ? 5000 : 1200);
}

// --- Time ---
function formatTime(ts) {
  const diff = Date.now() - ts;
  if (diff < 60000) return 'Just now';
  if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
  if (diff < 86400000) return `${Math.floor(diff / 3600000)}h ago`;
  const d = new Date(ts);
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function formatDeadline(dl) {
  if (!dl) return null;
  const d = new Date(dl);
  if (isNaN(d.getTime())) return null;
  const now = new Date();
  const isOverdue = d < now;
  const dateStr = `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  return { text: dateStr, overdue: isOverdue };
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function escapeAttr(str) {
  return str.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function highlightText(text, query) {
  if (!query) return escapeHtml(text);
  const escaped = escapeHtml(text);
  const q = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return escaped.replace(new RegExp(`(${q})`, 'gi'), '<mark class="search-mark">$1</mark>');
}

// --- Badge updates ---
function updateBadges() {
  badgeHistory.textContent = currentHistory.length;
  badgeFav.textContent = currentHistory.filter(h => h.favorite).length;
  badgeTodos.textContent = currentTodos.filter(t => !t.done).length;
}

// --- Tab switching ---
function switchTab(tab) {
  currentTab = tab;
  selectedIds.clear();
  kbFocusIdx = -1;
  updateSelBar();
  document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  document.getElementById('panel-history').classList.toggle('hidden', tab === 'todos');
  document.getElementById('panel-todos').classList.toggle('hidden', tab !== 'todos');
  if (tab === 'history' || tab === 'favorites') renderHistory();
  else if (tab === 'todos') renderTodos();
}

document.querySelectorAll('.tab-btn').forEach(btn => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

// --- Settings menu ---
function applyDarkMode(on) {
  document.getElementById('app').setAttribute('data-theme', on ? 'dark' : '');
  toggleDark.classList.toggle('on', on);
}

btnSettings.addEventListener('click', (e) => {
  e.stopPropagation();
  settingsMenu.classList.toggle('open');
});

document.addEventListener('click', (e) => {
  if (!settingsMenu.contains(e.target) && e.target !== btnSettings) {
    settingsMenu.classList.remove('open');
  }
});

btnDark.addEventListener('click', () => {
  const next = !document.getElementById('app').hasAttribute('data-theme');
  applyDarkMode(next);
  api.setDarkMode(next);
  settingsMenu.classList.remove('open');
});

btnAot.addEventListener('click', async () => {
  isAot = await api.toggleAlwaysOnTop();
  toggleAot.classList.toggle('on', isAot);
  settingsMenu.classList.remove('open');
});

function updateAotToggle(on) {
  toggleAot.classList.toggle('on', on);
}

document.getElementById('settings-export').addEventListener('click', () => {
  api.exportData();
  settingsMenu.classList.remove('open');
});

document.getElementById('settings-import').addEventListener('click', () => {
  api.importData();
  settingsMenu.classList.remove('open');
});

// --- Selection bar ---
function updateSelBar() {
  if (selectedIds.size > 0) {
    selBar.classList.add('active');
    selCount.textContent = `${selectedIds.size} selected`;
  } else {
    selBar.classList.remove('active');
  }
}

document.getElementById('btn-sel-del').addEventListener('click', () => {
  api.deleteItems([...selectedIds]);
  selectedIds.clear();
  updateSelBar();
});

document.getElementById('btn-sel-fav').addEventListener('click', () => {
  api.favoriteItems([...selectedIds]);
  selectedIds.clear();
  updateSelBar();
});

document.getElementById('btn-sel-cancel').addEventListener('click', () => {
  selectedIds.clear();
  updateSelBar();
  renderHistory();
});

// --- History rendering ---
function renderHistory() {
  let items = [...currentHistory];

  if (currentTab === 'favorites') {
    items = items.filter(h => h.favorite);
  }

  if (filterText) {
    const q = filterText.toLowerCase();
    items = items.filter(h => h.type === 'text' && h.content.toLowerCase().includes(q));
  }

  // Sort: pinned first, favorited second, then by timestamp desc
  items.sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    if (a.favorite !== b.favorite) return a.favorite ? -1 : 1;
    return b.timestamp - a.timestamp;
  });

  updateBadges();

  countEl.textContent = items.length === 0
    ? 'No matches'
    : `${items.length} item${items.length !== 1 ? 's' : ''}`;

  if (items.length === 0) {
    listEl.innerHTML = '';
    emptyEl.classList.remove('hidden');
    return;
  }

  emptyEl.classList.add('hidden');

  listEl.innerHTML = items.map((item, idx) => {
    const preview = item.type === 'text'
      ? escapeHtml(item.content.length > 80 ? item.content.slice(0, 80) + '...' : item.content)
      : `<img class="item-thumb" src="clipboard://images/${item.content}" alt="img" loading="lazy">`;

    const rawText = item.type === 'text' ? item.content : '';
    const truncated = rawText.length > 100 ? rawText.slice(0, 100) + '...' : rawText;
    const body = item.type === 'text'
      ? (filterText ? highlightText(truncated, filterText) : escapeHtml(truncated))
      : 'Image';

    const pinnedClass = item.pinned ? ' pinned-item' : '';
    const selectedClass = selectedIds.has(item.id) ? ' selected' : '';
    const focusClass = idx === kbFocusIdx ? ' kb-focus' : '';

    return `
      <div class="item${pinnedClass}${selectedClass}${focusClass}" draggable="true" data-id="${item.id}" data-type="${item.type}" data-idx="${idx}">
        ${preview}
        <div class="item-body">
          <div class="item-preview" title="${item.type === 'text' ? escapeAttr(item.content) : 'Image'}">${body}</div>
          <input class="item-edit" value="${item.type === 'text' ? escapeAttr(item.content) : ''}" style="display:none">
          <div class="item-time">${formatTime(item.timestamp)}${item.pinned ? ' · Pinned' : ''}${item.favorite ? ' · Favorite' : ''}</div>
        </div>
        <div class="item-actions">
          <button class="item-btn fav-btn${item.favorite ? ' favorited' : ''}" data-action="fav" title="${item.favorite ? 'Unfavorite' : 'Favorite'}">&#9733;</button>
          <button class="item-btn pin-btn${item.pinned ? ' pinned' : ''}" data-action="pin" title="${item.pinned ? 'Unpin' : 'Pin'}">&#9670;</button>
          <button class="item-btn del-btn" data-action="delete" title="Delete">&times;</button>
        </div>
      </div>
    `;
  }).join('');

  // Attach listeners
  listEl.querySelectorAll('.item').forEach(el => {
    const id = el.dataset.id;
    const type = el.dataset.type;
    const idx = parseInt(el.dataset.idx);

    el.addEventListener('click', (e) => {
      const actionBtn = e.target.closest('[data-action]');
      if (actionBtn) {
        const action = actionBtn.dataset.action;
        if (action === 'pin') { api.togglePin(id); return; }
        if (action === 'fav') { api.toggleFavorite(id); return; }
        if (action === 'delete') {
          api.deleteItem(id);
          showToast('Deleted', true);
          return;
        }
        return;
      }

      // Ctrl+click for multi-select
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        if (selectedIds.has(id)) selectedIds.delete(id);
        else selectedIds.add(id);
        updateSelBar();
        renderHistory();
        return;
      }

      // Skip copy if this is a double-click (edit mode)
      const now = Date.now();
      const isDblClick = (id === lastClickId) && (now - lastClickTime < 350);
      lastClickId = id;
      lastClickTime = now;
      if (isDblClick) return;

      const item = currentHistory.find(h => h.id === id);
      if (item) { api.copyItem(item); showToast('Copied'); flashItem(el); }
    });

    // Double-click to edit text
    el.addEventListener('dblclick', (e) => {
      if (type !== 'text' || selectedIds.size > 0) return;
      const previewEl = el.querySelector('.item-preview');
      const editEl = el.querySelector('.item-edit');
      if (!previewEl || !editEl) return;
      previewEl.style.display = 'none';
      editEl.style.display = 'block';
      editEl.focus();
      editEl.select();
    });

    const editEl = el.querySelector('.item-edit');
    if (editEl) {
      editEl.addEventListener('blur', () => finishEdit(el, id));
      editEl.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); finishEdit(el, id); }
        if (e.key === 'Escape') { e.preventDefault(); cancelEdit(el); }
      });
    }

    // Drag out
    el.addEventListener('dragstart', (e) => {
      el.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'copy';
      const item = currentHistory.find(h => h.id === id);
      if (item && item.type === 'text') e.dataTransfer.setData('text/plain', item.content);
      api.prepareDrag(id);
    });
    el.addEventListener('dragend', () => el.classList.remove('dragging'));

    // Image preview
    if (type === 'image') {
      const imgEl = el.querySelector('.item-thumb');
      if (imgEl) imgEl.addEventListener('click', (e) => { e.stopPropagation(); openPreview(id); });
    }
  });
}

function finishEdit(el, id) {
  const editEl = el.querySelector('.item-edit');
  const previewEl = el.querySelector('.item-preview');
  if (!editEl || !previewEl) return;
  const newText = editEl.value;
  editEl.style.display = 'none';
  previewEl.style.display = '';
  if (newText) {
    const item = currentHistory.find(h => h.id === id);
    if (item) { item.content = newText; api.copyItem(item); }
  }
}

function cancelEdit(el) {
  const editEl = el.querySelector('.item-edit');
  const previewEl = el.querySelector('.item-preview');
  if (!editEl || !previewEl) return;
  editEl.style.display = 'none';
  previewEl.style.display = '';
}

function flashItem(el) {
  el.style.background = 'var(--active)';
  setTimeout(() => { el.style.background = ''; }, 200);
}

// --- Todo rendering ---
function renderTodos() {
  const active = currentTodos.filter(t => !t.done);
  const done = currentTodos.filter(t => t.done);

  active.sort((a, b) => {
    if (todoSortByDeadline) {
      const aDl = a.deadline ? new Date(a.deadline) : null;
      const bDl = b.deadline ? new Date(b.deadline) : null;
      if (aDl && !bDl) return -1;
      if (!aDl && bDl) return 1;
      if (aDl && bDl) return aDl - bDl;
    }
    return b.timestamp - a.timestamp;
  });

  const display = [...active, ...done];

  updateBadges();
  todoCount.textContent = `${active.length} active`;

  if (display.length === 0) {
    todoListEl.innerHTML = '';
    todoEmptyEl.classList.remove('hidden');
    return;
  }

  todoEmptyEl.classList.add('hidden');

  todoListEl.innerHTML = display.map(t => {
    const dl = formatDeadline(t.deadline);
    const deadlineHtml = dl
      ? `<div class="todo-deadline-text${dl.overdue ? ' overdue' : ''}">${dl.overdue ? 'Overdue: ' : 'Due: '}${dl.text}</div>`
      : '';

    return `
      <div class="todo-item" data-id="${t.id}">
        <div class="todo-check${t.done ? ' done' : ''}" data-action="check">${t.done ? '&#10003;' : ''}</div>
        <div class="todo-body">
          <span class="todo-text${t.done ? ' done' : ''}">${escapeHtml(t.text)}</span>
          ${deadlineHtml}
        </div>
        <button class="todo-del" data-action="del-todo">&times;</button>
      </div>
    `;
  }).join('');

  todoListEl.querySelectorAll('.todo-item').forEach(el => {
    const id = el.dataset.id;
    el.querySelector('[data-action="check"]').addEventListener('click', () => api.toggleTodo(id));
    el.querySelector('[data-action="del-todo"]').addEventListener('click', () => api.deleteTodo(id));
  });
}

// --- Image preview ---
async function openPreview(id) {
  const b64 = await api.getImageBase64(id);
  if (b64) { modalImg.src = b64; modalEl.classList.add('open'); }
}

function closePreview() {
  modalEl.classList.remove('open');
  modalImg.src = '';
}

// --- Drop handlers ---
document.addEventListener('dragenter', (e) => {
  e.preventDefault();
  dropCounter++;
  if (dropCounter === 1) dropOverlay.classList.add('active');
});

document.addEventListener('dragleave', (e) => {
  e.preventDefault();
  dropCounter--;
  if (dropCounter === 0) dropOverlay.classList.remove('active');
});

document.addEventListener('dragover', (e) => {
  e.preventDefault();
  e.dataTransfer.dropEffect = 'copy';
});

document.addEventListener('drop', async (e) => {
  e.preventDefault();
  dropCounter = 0;
  dropOverlay.classList.remove('active');

  const text = e.dataTransfer.getData('text/plain');
  const html = e.dataTransfer.getData('text/html');
  const files = e.dataTransfer.files;

  if (files && files.length > 0) {
    for (const file of files) {
      if (file.type.startsWith('image/')) {
        const reader = new FileReader();
        reader.onload = () => api.handleDropImage(reader.result.replace(/^data:image\/\w+;base64,/, ''));
        reader.readAsDataURL(file);
      } else {
        const reader = new FileReader();
        reader.onload = () => api.handleDropText(reader.result);
        reader.readAsText(file);
      }
    }
    showToast(files.length > 1 ? `Saved ${files.length} items` : 'Saved');
    return;
  }

  if (html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const img = doc.querySelector('img');
    if (img && img.src) {
      if (img.src.startsWith('data:image')) {
        api.handleDropImage(img.src.replace(/^data:image\/\w+;base64,/, ''));
        showToast('Saved'); return;
      }
      try {
        const resp = await fetch(img.src);
        const blob = await resp.blob();
        const reader = new FileReader();
        reader.onload = () => api.handleDropImage(reader.result.replace(/^data:image\/\w+;base64,/, ''));
        reader.readAsDataURL(blob);
        showToast('Saved'); return;
      } catch {}
    }
    const bodyText = doc.body.textContent || '';
    if (bodyText.trim()) { api.handleDropText(bodyText.trim()); showToast('Saved'); return; }
  }

  if (text && text.trim()) { api.handleDropText(text.trim()); showToast('Saved'); }
});

// --- Search ---
searchEl.addEventListener('input', () => {
  filterText = searchEl.value;
  if (currentTab !== 'todos') renderHistory();
});

// --- Buttons ---
document.getElementById('btn-clear').addEventListener('click', () => {
  if (currentTab === 'favorites') return;
  if (confirm('Clear all clipboard history?')) api.clearAll();
});

document.getElementById('btn-close').addEventListener('click', () => api.closeWindow());

// --- Undo toast ---
toastUndo.addEventListener('click', async () => {
  const ok = await api.undoDelete();
  if (ok) {
    clearTimeout(toastTimer);
    toastEl.classList.remove('show');
  }
});

// --- Todo input ---
function addTodoFromInput() {
  const text = todoInput.value.trim();
  if (!text) return;
  const deadline = todoDeadline.value || null;
  api.addTodo(text, deadline);
  todoInput.value = '';
  todoDeadline.value = '';
  todoDeadline.classList.remove('has-value');
}

todoDeadline.addEventListener('change', () => {
  todoDeadline.classList.toggle('has-value', !!todoDeadline.value);
});

todoInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') addTodoFromInput();
});

document.getElementById('todo-add').addEventListener('click', addTodoFromInput);

btnSortTodo.addEventListener('click', () => {
  todoSortByDeadline = !todoSortByDeadline;
  btnSortTodo.textContent = todoSortByDeadline ? 'Sort: Deadline' : 'Sort: Created';
  renderTodos();
});

document.getElementById('btn-clear-done').addEventListener('click', () => api.clearDoneTodos());

// --- Modal ---
document.getElementById('modal-close').addEventListener('click', closePreview);
modalEl.addEventListener('click', (e) => { if (e.target === modalEl) closePreview(); });

// --- Keyboard ---
document.addEventListener('keydown', (e) => {
  // Ctrl+1~9: copy Nth visible item
  if (e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey && e.key >= '1' && e.key <= '9') {
    e.preventDefault();
    if (currentTab === 'todos') return;
    const n = parseInt(e.key) - 1;
    const items = listEl.querySelectorAll('.item');
    if (items[n]) {
      const id = items[n].dataset.id;
      const item = currentHistory.find(h => h.id === id);
      if (item) { api.copyItem(item); showToast(`Copied #${n + 1}`); flashItem(items[n]); }
    }
    return;
  }

  if (e.key === 'Escape') {
    if (modalEl.classList.contains('open')) { closePreview(); return; }
    if (selectedIds.size > 0) { selectedIds.clear(); updateSelBar(); renderHistory(); return; }
    // Don't close when focus is in an input
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
    api.closeWindow();
    return;
  }

  // Arrow keys + Enter for keyboard navigation (skip when typing in inputs)
  if (currentTab === 'todos') return;
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;

  const items = listEl.querySelectorAll('.item');
  if (items.length === 0) return;

  if (e.key === 'ArrowDown') {
    e.preventDefault();
    kbFocusIdx = Math.min(kbFocusIdx + 1, items.length - 1);
    renderHistory();
    items[kbFocusIdx]?.scrollIntoView({ block: 'nearest' });
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    kbFocusIdx = Math.max(kbFocusIdx - 1, 0);
    renderHistory();
    items[kbFocusIdx]?.scrollIntoView({ block: 'nearest' });
  } else if (e.key === 'Enter') {
    e.preventDefault();
    if (kbFocusIdx >= 0 && items[kbFocusIdx]) {
      const id = items[kbFocusIdx].dataset.id;
      const item = currentHistory.find(h => h.id === id);
      if (item) { api.copyItem(item); showToast('Copied'); flashItem(items[kbFocusIdx]); }
    }
  }
});

// --- IPC events ---
api.onHistoryUpdate((history) => {
  currentHistory = history;
  if (currentTab !== 'todos') renderHistory();
});

api.onTodosUpdate((todos) => {
  currentTodos = todos;
  if (currentTab === 'todos') renderTodos();
});

api.onLanInfo((info) => {
  const ip = info.ips[0] || 'unknown';
  lanText.textContent = `Sync: ${ip}:${info.httpPort}`;
  lanDot.classList.add('on');
});

api.onFocusSearch(() => {
  if (currentTab !== 'todos') { searchEl.focus(); searchEl.select(); }
  else todoInput.focus();
});

api.onDarkMode((v) => {
  applyDarkMode(v);
});

api.onToast((msg) => {
  showToast(msg);
});

// --- Init ---
(async () => {
  currentHistory = await api.getHistory();
  currentTodos = await api.getTodos();
  isAot = await api.getAlwaysOnTop();
  updateAotToggle(isAot);

  const darkOn = await api.getDarkMode();
  applyDarkMode(darkOn);

  const lan = await api.getLanInfo();
  const ip = lan.ips[0] || 'unknown';
  lanText.textContent = `Sync: ${ip}:${lan.httpPort}`;
  lanDot.classList.add('on');
  renderHistory();
  renderTodos();
})();
