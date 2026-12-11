// Run Quillkeep as a web app on this computer only, using the same
// library as the desktop app, then open it in the browser. No password: nothing
// outside this computer can reach it.
//   npm run web            (PORT=5180 by default)
const os = require('os');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { startServer } = require('../server/server.cjs');

const base = process.env.APPDATA || path.join(os.homedir(), '.config');
const either = (dir, name, old) => (fs.existsSync(path.join(dir, old)) ? path.join(dir, old) : path.join(dir, name));
const own = path.join(__dirname, '..', 'quillkeep-settings');
const appDir = fs.existsSync(path.join(own, 'settings.json')) ? own : either(base, 'Quillkeep', 'AI Story Telling');
let libraryDir = either(path.join(os.homedir(), 'Documents'), 'Quillkeep Library', 'AI Story Telling Library');
try {
  libraryDir = JSON.parse(fs.readFileSync(path.join(appDir, 'settings.json'), 'utf8')).libraryPath || libraryDir;
} catch {
  // desktop app never run: use the default folder
}

startServer({
  dataDir: path.join(appDir, 'web'),
  libraryDir: process.env.STORY_LIBRARY || libraryDir,
  host: '127.0.0.1',
  port: Number(process.env.PORT) || 5180,
})
  .then(({ port, close }) => {
    const url = `http://localhost:${port}`;
    console.log(`Open ${url} (press Ctrl+C to stop)`);
    if (!process.env.STORY_NO_BROWSER) {
      if (process.platform === 'win32') execFile('cmd', ['/c', 'start', '', url]);
      else execFile(process.platform === 'darwin' ? 'open' : 'xdg-open', [url]);
    }
    for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => close().then(() => process.exit(0)));
  })
  .catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
