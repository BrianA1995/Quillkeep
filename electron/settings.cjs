// Persists app-level preferences (library location, theme) in the user's
// AppData folder. The library itself lives wherever the user chooses.
const fs = require('fs');
const path = require('path');
const { app } = require('electron');

const DEFAULTS = {
  libraryPath: null, // resolved lazily so app.getPath is available
  theme: 'book', // 'book' (Old Book, default) | 'light' | 'dark' | 'system'
  gridSize: 'medium', // 'small' | 'medium' | 'large'
  aiEnabled: false, // AI assistant switch: nothing is ever sent while off
  aiProvider: 'ollama', // local models via Ollama
  aiUrl: 'http://localhost:11434',
  aiModel: 'llama3.1',
};

function settingsFile() {
  return path.join(app.getPath('userData'), 'settings.json');
}

function defaultLibraryPath() {
  return path.join(app.getPath('documents'), 'AI Story Telling Library');
}

let cache = null;

function load() {
  if (cache) return cache;
  let stored = {};
  try {
    stored = JSON.parse(fs.readFileSync(settingsFile(), 'utf8'));
  } catch {
    // first run or unreadable file: fall back to defaults
  }
  cache = { ...DEFAULTS, ...stored };
  if (!cache.libraryPath) cache.libraryPath = defaultLibraryPath();
  return cache;
}

function save(patch) {
  cache = { ...load(), ...patch };
  fs.mkdirSync(path.dirname(settingsFile()), { recursive: true });
  const tmp = settingsFile() + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(cache, null, 2));
  fs.renameSync(tmp, settingsFile());
  return cache;
}

module.exports = { load, save, defaultLibraryPath };
