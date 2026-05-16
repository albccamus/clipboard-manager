# Clipboard Manager

Minimalist clipboard manager for Windows. Black, white, gray. Clean and fast.

## Features

### Clipboard History
- **Auto-capture** — Text and images you copy are saved automatically
- **One-click re-copy** — Click any entry to restore it to clipboard
- **Pinned items** — Pin important entries to keep them at the top
- **Favorites** — Star items for quick access in the Favorites tab
- **Search & highlight** — Real-time text search with highlighted matches
- **Image preview** — Click thumbnails to view full-size images
- **Drag & drop** — Drag items out to other apps, drop files in to save
- **Multi-select** — Ctrl+click for batch delete or favorite
- **Text editing** — Double-click text entries to edit before re-copying
- **Undo delete** — Accidentally deleted? Undo within 5 seconds
- **History limit** — Auto-cleans oldest non-pinned items (max 200)

### Todo List
- Quick task entry with optional deadline picker
- Sort by deadline or creation time
- Overdue highlighting
- Clear completed tasks

### Cross-Device Sync
- Built-in WebSocket server for LAN sync
- Open `http://<your-pc-ip>:9528` on your phone browser
- Send text and images between devices on the same WiFi

### System Integration
- **System tray** — Close to tray, runs in the background
- **Global shortcut** — `Ctrl+Shift+V` to show/hide
- **Always on top** — Keep the window above other apps
- **Dark mode** — Light and dark themes
- **Auto-start** — Optional launch with Windows
- **Window memory** — Remembers position and size between sessions

### Data Management
- **Export/Import** — Backup and restore all data as ZIP files
- **Persistent storage** — All history saved to disk, survives restarts
- **Portable mode** — No-install portable build available

## Keyboard Shortcuts

| Key | Action |
|-----|--------|
| `Ctrl+Shift+V` | Show/hide the app |
| `Ctrl+1` ~ `Ctrl+9` | Copy the Nth visible item |
| `↑` `↓` | Navigate list with focus indicator |
| `Enter` | Copy the focused item |
| `Ctrl+Click` | Multi-select items |
| `Escape` | Clear selection / Close modal / Close to tray |

## Installation

### Option 1: Installer (Recommended)
Download `Clipboard Setup 1.0.0.exe` and run it. Installs like any Windows app — fast startup, desktop shortcut included.

### Option 2: Portable
Download `Clipboard-Portable.exe`. No installation needed — run it directly. Slower startup because it extracts files to a temp folder each time.

### Option 3: From Source
```bash
git clone <repo-url>
cd clipboard-app
npm install
npm start
```

## Build

```bash
npm run build           # NSIS installer + portable
npm run build:portable  # Portable only
```

Output goes to the `dist/` directory.

## Tech Stack

- **Electron** — Desktop shell
- **Vanilla HTML/CSS/JS** — No frameworks, minimal dependencies
- **ws** — WebSocket for LAN sync
- **adm-zip** — ZIP backup export/import

## Project Structure

```
clipboard-app/
├── main.js          # Electron main process
├── preload.js       # Secure IPC bridge
├── store.js         # JSON persistence layer
├── package.json     # Project config & build settings
├── icon.png         # App icon
├── icon.ico         # Windows icon
├── start.bat        # Launch script
├── renderer/
│   ├── index.html   # Main UI
│   ├── style.css    # Stylesheet
│   ├── app.js       # Renderer logic
│   └── mobile.html  # Phone sync page
└── data/            # Runtime data (gitignored)
    ├── history.json
    ├── todos.json
    ├── settings.json
    └── images/
```

## License

MIT
