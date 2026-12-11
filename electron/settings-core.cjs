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
  aiProvider: 'local', // see ai-providers.cjs
  aiUrl: '', // OpenAI-compatible address
  aiModel: '',
  aiVisionModel: '', // a second model just for pictures ('' = aiModel does both)
  aiCards: 'edit', // what the assistant may do with story cards: 'none' | 'read' | 'edit'
  aiStory: 'none', // what it may do with the written story: 'none' | 'read' | 'edit'
  modelsDir: '', // local models folder ('' = the default); only set by the desktop app's folder picker
  enginePath: '', // llama-server chosen by the user ('' = models/llama.cpp)
  aiKeys: {}, // provider -> API key (encrypted on disk where the host supports it)
  aiProfiles: {}, // provider -> { model, url } remembered when switching providers
  aiReview: true, // show every AI change for approval before saving it
  aiSuggestions: false, // offer to fill a card in when pictures are added to it
  aiPreload: false, // load the local model into memory when the app opens
  serverUrl: '', // desktop only: when set, the window shows the library on this server
  sharePassword: '', // network edition: password for sharing on the home network (encrypted on disk)
  shareOnStart: false, // network edition: start sharing when the app opens
  tourDone: false, // the first-run tour has been seen
};

// Only these settings can be changed from the UI, and only to sensible values.
function cleanPatch(patch = {}) {
  const out = {};
  if (['book', 'system', 'light', 'dark'].includes(patch.theme)) out.theme = patch.theme;
  if (['small', 'medium', 'large'].includes(patch.gridSize)) out.gridSize = patch.gridSize;
  if (typeof patch.aiEnabled === 'boolean') out.aiEnabled = patch.aiEnabled;
  for (const k of ['aiCards', 'aiStory']) if (['none', 'read', 'edit'].includes(patch[k])) out[k] = patch[k];
  if (PROVIDERS[patch.aiProvider]) out.aiProvider = patch.aiProvider;
  if (typeof patch.aiUrl === 'string' && /^https?:\/\//.test(patch.aiUrl.trim())) out.aiUrl = patch.aiUrl.trim();
  for (const k of ['aiModel', 'aiVisionModel']) if (typeof patch[k] === 'string') out[k] = patch[k].trim().slice(0, 200);
  if (typeof patch.sharePassword === 'string') {
    if (patch.sharePassword && patch.sharePassword.length < 4) throw new Error('Choose a password of at least 4 characters.');
    out.sharePassword = patch.sharePassword.slice(0, 200);
  }
  if (typeof patch.shareOnStart === 'boolean') out.shareOnStart = patch.shareOnStart;
  if (typeof patch.tourDone === 'boolean') out.tourDone = patch.tourDone;
  for (const k of ['aiReview', 'aiSuggestions', 'aiPreload']) if (typeof patch[k] === 'boolean') out[k] = patch[k];
  if (patch.aiProfiles && typeof patch.aiProfiles === 'object') {
    out.aiProfiles = {};
    for (const [provider, p] of Object.entries(patch.aiProfiles)) {
      if (!PROVIDERS[provider] || !p || typeof p !== 'object') continue;
      out.aiProfiles[provider] = {
        model: String(p.model || '').trim().slice(0, 200),
        visionModel: String(p.visionModel || '').trim().slice(0, 200),
        url: /^https?:\/\//.test(String(p.url || '')) ? String(p.url).trim() : '',
      };
    }
  }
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
  const { aiKeys = {}, sharePassword, ...rest } = s;
  const keys = {};
  for (const [provider, key] of Object.entries(aiKeys)) if (key) keys[provider] = `••••${key.slice(-4)}`;
  return { ...rest, aiKeys: keys, aiProviders: PROVIDERS, hasSharePassword: !!sharePassword };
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
    // Ollama was replaced by the built-in local models
    if (cache.aiProvider === 'ollama') Object.assign(cache, { aiProvider: 'local', aiModel: '', aiUrl: '' });
    if (secret) {
      const open = (v) => {
        try {
          return v ? secret.decrypt(v) : v;
        } catch {
          return ''; // unreadable on this machine: the user re-enters it
        }
      };
      cache.aiKeys = mapKeys(cache.aiKeys, open);
      cache.sharePassword = open(cache.sharePassword);
    }
    return cache;
  }

  function save(patch) {
    cache = { ...load(), ...patch };
    const onDisk = secret
      ? { ...cache, aiKeys: mapKeys(cache.aiKeys, secret.encrypt), sharePassword: cache.sharePassword ? secret.encrypt(cache.sharePassword) : '' }
      : cache;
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
