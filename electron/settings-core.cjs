// Settings stored as JSON in one file. Used by the desktop app (AppData) and
// the web server (its data folder), so neither needs to know about the other.
const fs = require('fs');
const path = require('path');
const { PROVIDERS } = require('./ai-providers.cjs');

const DEFAULTS = {
  libraryPath: null,
  theme: 'book', // 'book' (Old Book, default) | 'light' | 'dark' | 'system'
  gridSize: 'medium', // 'small' | 'medium' | 'large'
  aiEnabled: false, // AI assistant switch: nothing is ever sent while off
  aiProvider: 'ollama', // see ai-providers.cjs
  aiUrl: 'http://localhost:11434', // Ollama or OpenAI-compatible address
  aiModel: 'llama3.1',
  aiKeys: {}, // provider -> API key (encrypted on disk where the host supports it)
  serverUrl: '', // desktop only: when set, the window shows the library on this server
};

// Only these settings can be changed from the UI, and only to sensible values.
function cleanPatch(patch = {}) {
  const out = {};
  if (['book', 'system', 'light', 'dark'].includes(patch.theme)) out.theme = patch.theme;
  if (['small', 'medium', 'large'].includes(patch.gridSize)) out.gridSize = patch.gridSize;
  if (typeof patch.aiEnabled === 'boolean') out.aiEnabled = patch.aiEnabled;
  if (PROVIDERS[patch.aiProvider]) out.aiProvider = patch.aiProvider;
  if (typeof patch.aiUrl === 'string' && /^https?:\/\//.test(patch.aiUrl.trim())) out.aiUrl = patch.aiUrl.trim();
  if (typeof patch.aiModel === 'string') out.aiModel = patch.aiModel.trim().slice(0, 200);
  if (patch.aiKeys && typeof patch.aiKeys === 'object') {
    out.aiKeys = {};
    for (const [provider, key] of Object.entries(patch.aiKeys)) {
      if (PROVIDERS[provider] && typeof key === 'string') out.aiKeys[provider] = key.trim().slice(0, 500);
    }
  }
  return out;
}

// What the UI may see: never the keys themselves.
function publicSettings(s) {
  const { aiKeys = {}, ...rest } = s;
  const keys = {};
  for (const [provider, key] of Object.entries(aiKeys)) if (key) keys[provider] = `••••${key.slice(-4)}`;
  return { ...rest, aiKeys: keys, aiProviders: PROVIDERS };
}

// secret: optional {encrypt, decrypt} used for API keys on disk.
function createSettings({ file, defaults = {}, secret = null }) {
  let cache = null;
  const mapKeys = (keys, fn) => Object.fromEntries(Object.entries(keys || {}).map(([k, v]) => [k, v ? fn(v) : v]));

  function load() {
    if (cache) return cache;
    let stored = {};
    try {
      stored = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      // first run or unreadable file: fall back to defaults
    }
    cache = { ...DEFAULTS, ...defaults, ...stored };
    for (const [k, v] of Object.entries(defaults)) if (!cache[k]) cache[k] = v;
    if (secret) {
      cache.aiKeys = mapKeys(cache.aiKeys, (v) => {
        try {
          return secret.decrypt(v);
        } catch {
          return ''; // unreadable on this machine: the user re-enters it
        }
      });
    }
    return cache;
  }

  function save(patch) {
    cache = { ...load(), ...patch };
    const onDisk = secret ? { ...cache, aiKeys: mapKeys(cache.aiKeys, secret.encrypt) } : cache;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(onDisk, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, file);
    return cache;
  }

  // Apply a change from the UI. Keys are merged; an empty key removes it.
  function update(patch) {
    const clean = cleanPatch(patch);
    if (clean.aiKeys) {
      const merged = { ...load().aiKeys, ...clean.aiKeys };
      for (const [k, v] of Object.entries(merged)) if (!v) delete merged[k];
      clean.aiKeys = merged;
    }
    return publicSettings(save(clean));
  }

  return { load, save, update };
}

module.exports = { createSettings, cleanPatch, publicSettings, DEFAULTS };
