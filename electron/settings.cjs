// Desktop settings, stored in the user's AppData folder. API keys are encrypted
// with Windows' per-user protection (Electron safeStorage). The library itself
// lives wherever the user chooses.
const path = require('path');
const { app, safeStorage } = require('electron');
const { createSettings, publicSettings } = require('./settings-core.cjs');

function defaultLibraryPath() {
  return path.join(app.getPath('documents'), 'AI Story Telling Library');
}

const secret = {
  encrypt: (text) => (safeStorage.isEncryptionAvailable() ? `enc:${safeStorage.encryptString(text).toString('base64')}` : text),
  decrypt: (text) => (text.startsWith('enc:') ? safeStorage.decryptString(Buffer.from(text.slice(4), 'base64')) : text),
};

let impl = null;
const settings = () => {
  // created lazily so app.getPath is ready (and STORY_USER_DATA is applied)
  if (!impl) {
    impl = createSettings({
      file: path.join(app.getPath('userData'), 'settings.json'),
      defaults: { libraryPath: defaultLibraryPath() },
      secret,
    });
  }
  return impl;
};

module.exports = {
  load: () => settings().load(),
  save: (patch) => settings().save(patch),
  update: (patch) => settings().update(patch),
  publicSettings,
  defaultLibraryPath,
};
