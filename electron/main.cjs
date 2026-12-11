const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const { app, BrowserWindow, Menu, dialog, ipcMain, protocol, net, session, shell } = require('electron');
const settings = require('./settings.cjs');
const { Library, copyLibrary, IMAGE_EXTENSIONS, LIBRARY_ITEMS } = require('./library.cjs');
const { createStore } = require('./store.cjs');
const ai = require('./ai.cjs');
const localModels = require('./local-models.cjs');
const { profileDir } = require('./profile.cjs');
const { createHandlers, runHandler } = require('./handlers.cjs');
const os = require('os');
const { startServer } = require('../server/server.cjs');

const DEV_URL = process.env.VITE_DEV_SERVER_URL;
// Which program this is (set when packaging, see package.json "dist"):
//   personal - one person on this computer: no passwords, no sharing
//   network  - can share on the home network (with a password) and connect to a server
//   full     - running from source: everything
const EDITION = process.env.STORY_EDITION || require('../package.json').edition || 'full'; // STORY_EDITION: preview an edition in development
const NETWORK = EDITION !== 'personal';
const notInThisVersion = () => {
  throw new Error('Sharing is only in “Quillkeep Network”.');
};

// Each copy keeps its own preferences beside it: next to the .exe, or in the
// project folder when run from source.
// Testing hooks: run with an isolated profile and/or save a screenshot then quit.
if (process.env.STORY_USER_DATA) app.setPath('userData', process.env.STORY_USER_DATA);
else {
  // installs from before the rename kept their settings in the old folder
  const old = path.join(app.getPath('appData'), 'AI Story Telling');
  const shared = fs.existsSync(old) ? old : path.join(app.getPath('appData'), 'Quillkeep');
  const beside = app.isPackaged ? process.env.PORTABLE_EXECUTABLE_DIR : path.join(__dirname, '..');
  app.setPath('userData', profileDir(beside, shared));
}
const SMOKE_SCREENSHOT = process.env.STORY_SMOKE_SCREENSHOT;
// Local AI models: next to the .exe, or the project folder when run from source.
if (app.isPackaged) localModels.setDefaultDir(path.join(process.env.PORTABLE_EXECUTABLE_DIR || app.getPath('userData'), 'models'));

let mainWindow = null;
let library = null;
const store = createStore(() => {
  if (!library) throw new Error('No library is open');
  return library;
});

// Images are served to the UI through a private protocol so the renderer
// never gets direct file-system access: storyimg://lib/<library-relative-path>
protocol.registerSchemesAsPrivileged([
  { scheme: 'storyimg', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);

if (!app.requestSingleInstanceLock()) {
  app.quit();
}

// ---------- Library management ----------
async function openLibrary(root) {
  if (library) library.close();
  library = null;
  library = await Library.open(root);
  settings.save({ libraryPath: library.root });
  return library;
}

async function openLibraryAtStartup() {
  let target = settings.load().libraryPath;
  for (;;) {
    try {
      return await openLibrary(target);
    } catch (err) {
      const { response } = await dialog.showMessageBox({
        type: 'error',
        title: 'Library unavailable',
        message: `The story library could not be opened:\n${target}`,
        detail: `${err.message}\n\nIf it is on a removable drive, reconnect it and try again.`,
        buttons: ['Try Again', 'Use Default Location', 'Choose Folder…', 'Quit'],
        defaultId: 0,
        cancelId: 3,
      });
      if (response === 1) target = settings.defaultLibraryPath();
      else if (response === 2) {
        const pick = await dialog.showOpenDialog({ properties: ['openDirectory', 'createDirectory'] });
        if (!pick.canceled) target = pick.filePaths[0];
      } else if (response === 3) {
        app.exit(0);
        return null;
      }
    }
  }
}

function isInside(child, parent) {
  const rel = path.relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

async function changeLibraryLocation() {
  const current = library.root;
  const pick = await dialog.showOpenDialog(mainWindow, {
    title: 'Choose a folder for your story library',
    defaultPath: path.dirname(current),
    properties: ['openDirectory', 'createDirectory'],
  });
  if (pick.canceled) return { changed: false };
  const target = path.resolve(pick.filePaths[0]);

  if (target.toLowerCase() === current.toLowerCase()) {
    return { changed: false, message: 'That folder is already your library.' };
  }
  if (isInside(target, current)) {
    throw new Error('The new location cannot be inside the current library folder.');
  }

  if (Library.isLibrary(target)) {
    const { response } = await dialog.showMessageBox(mainWindow, {
      type: 'question',
      title: 'Existing library found',
      message: 'This folder already contains a story library.',
      detail: `Switch to the library in:\n${target}\n\nYour current library stays where it is and you can switch back at any time.`,
      buttons: ['Switch to It', 'Cancel'],
      defaultId: 0,
      cancelId: 1,
    });
    if (response !== 0) return { changed: false };
    await openLibrary(target);
    return { changed: true, libraryPath: target };
  }

  const { response } = await dialog.showMessageBox(mainWindow, {
    type: 'question',
    title: 'Change library location',
    message: 'What should happen to your existing library?',
    detail: `From: ${current}\nTo: ${target}`,
    buttons: ['Move It There', 'Copy It There (keep original)', 'Start an Empty Library', 'Cancel'],
    defaultId: 0,
    cancelId: 3,
  });
  if (response === 3) return { changed: false };

  library.close();
  library = null;
  try {
    if (response === 0 || response === 1) {
      copyLibrary(current, target, { removeOld: false });
      // only remove the old copy once the new one opens successfully
      await openLibrary(target);
      if (response === 0) {
        for (const item of LIBRARY_ITEMS) {
          fs.rmSync(path.join(current, item), { recursive: true, force: true });
        }
      }
    } else {
      await openLibrary(target);
    }
  } catch (err) {
    // fall back to the previous library so the app stays usable
    await openLibrary(current);
    throw new Error(`Could not change the library location: ${err.message}`);
  }
  return { changed: true, libraryPath: target };
}

async function backupLibrary() {
  const pick = await dialog.showOpenDialog(mainWindow, {
    title: 'Choose where to save the backup',
    properties: ['openDirectory', 'createDirectory'],
  });
  if (pick.canceled) return { done: false };
  library.db.save();
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
  const dest = path.join(pick.filePaths[0], `Quillkeep Backup ${stamp}`);
  if (isInside(dest, library.root)) throw new Error('Choose a folder outside the library itself.');
  copyLibrary(library.root, dest);
  shell.showItemInFolder(path.join(dest, 'library.db'));
  return { done: true, path: dest };
}

// ---------- IPC ----------
function handle(channel, fn) {
  ipcMain.handle(channel, (_event, ...args) => runHandler(fn, args));
}

function notify(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, payload);
}

function registerIpc() {
  const shared = createHandlers({ store, settings, ai, notify });
  // desktop-only actions (and desktop versions of a few shared ones)
  const desktop = {
    'app:info': () => ({
      host: 'desktop',
      edition: EDITION,
      version: app.getVersion(),
      libraryPath: library ? library.root : null,
      settings: settings.publicSettings(settings.load()),
    }),
    'settings:set': async (patch) => {
      if (!NETWORK && (patch.sharePassword !== undefined || patch.shareOnStart !== undefined)) notInThisVersion();
      const saved = shared['settings:set'](patch);
      // a new password applies to sharing that is already running
      if (patch.sharePassword !== undefined && web?.network) {
        if (settings.load().sharePassword) await shareOnNetwork(null, { quiet: true });
        else await stopWeb();
      }
      buildMenu();
      return saved;
    },
    'desktop:connectServer': (url) => (NETWORK ? connectToServer(url) : notInThisVersion()),
    'desktop:webStatus': () => webStatus(),
    'desktop:openGuide': () => openGuide(),
    'desktop:openWeb': () => openInBrowser(),
    'desktop:openModelsDir': () => {
      const dir = localModels.modelsDir(settings.load());
      fs.mkdirSync(dir, { recursive: true });
      return shell.openPath(dir);
    },
    'desktop:chooseModelsDir': async () => {
      const pick = await dialog.showOpenDialog(mainWindow, {
        title: 'Choose your AI models folder',
        defaultPath: localModels.modelsDir(settings.load()),
        properties: ['openDirectory', 'createDirectory'],
      });
      if (!pick.canceled) settings.save({ modelsDir: pick.filePaths[0] });
      notify('settings:changed', settings.publicSettings(settings.load()));
    },
    'desktop:chooseEngine': async () => {
      const pick = await dialog.showOpenDialog(mainWindow, {
        title: 'Find llama-server.exe',
        properties: ['openFile'],
        filters: [{ name: 'llama-server', extensions: ['exe'] }],
      });
      if (!pick.canceled) {
        if (path.basename(pick.filePaths[0]).toLowerCase() !== 'llama-server.exe') throw new Error('Choose the file named llama-server.exe.');
        settings.save({ enginePath: pick.filePaths[0] });
      }
      notify('settings:changed', settings.publicSettings(settings.load()));
    },
    'desktop:shareWeb': (password) => shareOnNetwork(password),
    'desktop:stopWeb': () => stopWeb(),
    'library:change': async () => {
      const result = await changeLibraryLocation();
      if (result.changed) notify('library:changed', result.libraryPath);
      return result;
    },
    'library:openFolder': () => shell.openPath(library.root),
    'library:backup': () => backupLibrary(),
    'images:pick': async (entryId, groupId) => {
      const pick = await dialog.showOpenDialog(mainWindow, {
        title: 'Add images',
        properties: ['openFile', 'multiSelections'],
        filters: [{ name: 'Images', extensions: IMAGE_EXTENSIONS.map((e) => e.slice(1)) }],
      });
      if (pick.canceled) return { imported: 0, errors: [] };
      return store.importImages(entryId, pick.filePaths, groupId);
    },
    'images:import': (entryId, paths, groupId) => store.importImages(entryId, paths, groupId),
    'storyImages:pick': async (nodeId) => {
      const pick = await dialog.showOpenDialog(mainWindow, {
        title: 'Add pictures to this section',
        properties: ['openFile', 'multiSelections'],
        filters: [{ name: 'Images', extensions: IMAGE_EXTENSIONS.map((e) => e.slice(1)) }],
      });
      if (pick.canceled) return { imported: 0, errors: [] };
      return store.addStoryImages(nodeId, pick.filePaths);
    },
    'storyImages:import': (nodeId, paths) => store.addStoryImages(nodeId, paths),
    'images:showInFolder': (id) => shell.showItemInFolder(library.abs(store.getImage(id).file_path)),
    'images:openExternal': (id) => shell.openPath(library.abs(store.getImage(id).file_path)),
  };
  for (const [channel, fn] of Object.entries({ ...shared, ...desktop })) handle(channel, fn);
}

// ---------- Web version from this app ----------
// The app can serve the web version itself, sharing its open library, so a
// browser (on this computer or, with a password, on the home network) sees
// the same stories with no second program.
let web = null;

const lanAddresses = () =>
  Object.values(os.networkInterfaces())
    .flat()
    .filter((a) => a && a.family === 'IPv4' && !a.internal)
    .map((a) => a.address);

function webStatus() {
  return web ? { running: true, network: web.network, url: web.url, addresses: web.addresses } : { running: false };
}

async function stopWeb() {
  if (web) {
    const old = web;
    web = null;
    await old.close();
    buildMenu();
  }
  return webStatus();
}

async function startWeb({ network = false, password = '' } = {}) {
  if (settings.load().serverUrl) throw new Error('Disconnect from your server first.');
  if (network && String(password).length < 4) throw new Error('Choose a password of at least 4 characters.');
  await stopWeb();
  const options = {
    dataDir: path.join(app.getPath('userData'), 'web'),
    password: network ? String(password) : undefined,
    host: network ? '0.0.0.0' : '127.0.0.1',
    quiet: true,
    embedded: {
      store,
      settings,
      library: () => {
        if (!library) throw new Error('No library is open');
        return library;
      },
      onChange: () => notify('data:changed'),
    },
  };
  let srv;
  try {
    srv = await startServer({ ...options, port: network ? 8080 : 5180 });
  } catch (err) {
    if (err.code !== 'EADDRINUSE') throw err;
    srv = await startServer({ ...options, port: 0 }); // preferred port busy: any free one
  }
  web = {
    close: srv.close,
    network,
    url: `http://localhost:${srv.port}`,
    addresses: network ? lanAddresses().map((ip) => `http://${ip}:${srv.port}`) : [],
  };
  buildMenu();
  return webStatus();
}

async function openInBrowser() {
  if (!web) await startWeb();
  await shell.openExternal(web.url);
  return webStatus();
}

// password: a new one to save, or nothing to use the saved one
async function shareOnNetwork(password, { quiet = false } = {}) {
  if (!NETWORK) notInThisVersion();
  if (password) settings.update({ sharePassword: String(password) });
  const saved = settings.load().sharePassword;
  if (!saved) throw new Error('Set a sharing password first (Preferences → Network sharing).');
  const status = await startWeb({ network: true, password: saved });
  if (quiet) return status;
  dialog.showMessageBox(mainWindow, {
    type: 'info',
    title: 'Sharing on your network',
    message: 'Other computers on your home network can now open your stories in a web browser:',
    detail:
      `${status.addresses.join('\n') || status.url}\n\nThey sign in with the password you chose. ` +
      'Sharing stops when you close this app (or choose File → Stop Web Sharing).\n\n' +
      'If Windows asks whether to allow network access, choose Private networks.',
  });
  return status;
}

// The user guide (dist/user-guide.html) in its own window; links open in the browser.
let guideWindow = null;
// The User Guide opens as a PDF in the computer's PDF viewer. It is copied out
// of the app first, since other programs can't read files inside the app.
async function openGuide() {
  const pdf = path.join(__dirname, '..', 'dist', 'user-guide.pdf');
  if (fs.existsSync(pdf)) {
    const copy = path.join(app.getPath('userData'), 'Quillkeep - User Guide.pdf');
    try {
      fs.copyFileSync(pdf, copy);
      const err = await shell.openPath(copy);
      if (!err) return;
    } catch {
      /* fall back to the guide window below */
    }
  }
  openGuideWindow();
}

function openGuideWindow() {
  if (guideWindow && !guideWindow.isDestroyed()) return guideWindow.focus();
  guideWindow = new BrowserWindow({ icon: ICON, width: 980, height: 820, title: 'Quillkeep: User Guide', autoHideMenuBar: true });
  guideWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  guideWindow.loadFile(path.join(__dirname, '..', 'dist', 'user-guide.html'));
}

const runOrShow = (fn) => () => fn().catch((err) => dialog.showErrorBox('Web browser', err.message));

// ---------- Server connection ----------
// When a server address is saved, the window shows that server's web app
// instead of the library on this computer.
async function connectToServer(raw) {
  let url;
  try {
    url = new URL(String(raw || '').trim());
    if (!/^https?:$/.test(url.protocol)) throw new Error();
  } catch {
    throw new Error('Enter the full address, e.g. http://192.168.1.50:8080');
  }
  const base = url.origin;
  try {
    const res = await fetch(`${base}/api/session`, { signal: AbortSignal.timeout(6000) });
    const body = await res.json();
    if (!body || body.app !== 'ai-story-telling') throw new Error();
  } catch {
    throw new Error(`No Quillkeep server answered at ${base}.`);
  }
  settings.save({ serverUrl: base });
  reopenWindow();
  return { serverUrl: base };
}

function useLocalLibrary() {
  settings.save({ serverUrl: '' });
  reopenWindow();
}

function reopenWindow() {
  const old = mainWindow;
  buildMenu();
  createWindow(); // new window first, so closing the old one doesn't quit the app
  if (old && !old.isDestroyed()) old.destroy();
}

// ---------- Menu ----------
function buildMenu() {
  const theme = settings.load().theme;
  const remote = settings.load().serverUrl;
  const setTheme = (value) => {
    settings.save({ theme: value });
    notify('settings:changed', settings.publicSettings(settings.load()));
    buildMenu();
  };
  const template = [
    {
      label: 'File',
      submenu: [
        { label: 'New Project…', accelerator: 'CmdOrCtrl+N', click: () => notify('menu:newProject') },
        { type: 'separator' },
        { label: 'Open in Web Browser (this computer only)', enabled: !remote, click: runOrShow(openInBrowser) },
        ...(NETWORK ? [{ label: 'Share on My Network…', enabled: !remote, click: () => notify('menu:shareWeb') }] : []),
        { label: web?.network ? 'Stop Sharing' : 'Stop Web Version', enabled: !!web, click: runOrShow(stopWeb) },
        { type: 'separator' },
        {
          label: 'Back Up Library…',
          enabled: !remote,
          click: () => backupLibrary().catch((err) => dialog.showErrorBox('Backup failed', err.message)),
        },
        { type: 'separator' },
        { role: 'quit', label: 'Exit' },
      ],
    },
    { role: 'editMenu' },
    {
      label: 'Preferences',
      submenu: [
        { label: 'Preferences…', accelerator: 'CmdOrCtrl+,', click: () => notify('menu:preferences') },
        { type: 'separator' },
        {
          label: 'Change Library Location…',
          enabled: !remote,
          click: async () => {
            try {
              const result = await changeLibraryLocation();
              if (result.changed) notify('library:changed', result.libraryPath);
              else if (result.message) dialog.showMessageBox(mainWindow, { message: result.message });
            } catch (err) {
              dialog.showErrorBox('Library location', err.message);
            }
          },
        },
        { label: 'Open Library Folder', enabled: !remote, click: () => library && shell.openPath(library.root) },
        { type: 'separator' },
        ...(remote
          ? [{ label: `Disconnect from ${remote} (use this computer's library)`, click: useLocalLibrary }]
          : NETWORK
            ? [{ label: 'Connect to Server…', click: () => notify('menu:connectServer') }]
            : []),
        { type: 'separator' },
        {
          label: 'Theme',
          submenu: [
            { label: 'Old Book (default)', type: 'radio', checked: theme === 'book', click: () => setTheme('book') },
            { label: 'Light', type: 'radio', checked: theme === 'light', click: () => setTheme('light') },
            { label: 'Dark', type: 'radio', checked: theme === 'dark', click: () => setTheme('dark') },
            { label: 'Match Windows', type: 'radio', checked: theme === 'system', click: () => setTheme('system') },
          ],
        },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    {
      label: 'Help',
      submenu: [
        { label: 'Run the Walkthrough Again', enabled: !remote, click: () => notify('menu:tour') },
        { label: 'User Guide (PDF)', click: openGuide },
        { label: 'Set Up the AI…', enabled: !remote, click: () => notify('menu:aiSetup') },
        { type: 'separator' },
        {
          label: 'About Quillkeep',
          click: () =>
            dialog.showMessageBox(mainWindow, {
              title: 'About',
              message: `Quillkeep ${app.getVersion()}`,
              detail: remote ? `Server: ${remote}` : `Library: ${library ? library.root : 'none'}`,
            }),
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ---------- Window ----------
// The same picture the .exe shows while unpacking, kept up until the app is ready.
const ICON = path.join(__dirname, '..', 'build', 'icon.ico'); // title bar and taskbar

function showSplash() {
  const splash = new BrowserWindow({ icon: ICON, width: 480, height: 280, frame: false, resizable: false, center: true, show: true, backgroundColor: '#efe4cc', title: 'Quillkeep' });
  splash.on('page-title-updated', (e) => e.preventDefault()); // keep the app's name, not the file's
  splash.loadFile(path.join(__dirname, '..', 'build', 'splash.bmp'));
  return () => !splash.isDestroyed() && splash.destroy();
}

function createWindow() {
  const remote = settings.load().serverUrl;
  // Testing hook: save downloads (e.g. Word exports) to a folder without asking.
  if (process.env.STORY_DOWNLOAD_DIR) {
    session.defaultSession.on('will-download', (_e, item) => item.setSavePath(path.join(process.env.STORY_DOWNLOAD_DIR, item.getFilename())));
  }
  mainWindow = new BrowserWindow({
    icon: ICON,
    width: 1440,
    height: 900,
    minWidth: 1000,
    minHeight: 650,
    show: false,
    backgroundColor: settings.load().theme === 'dark' ? '#16161c' : '#efe4cc',
    title: 'Quillkeep',
    webPreferences: {
      // the server's pages get no access to this computer
      preload: remote ? undefined : path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  require('./spelling.cjs').setup(mainWindow, { Menu, session, app });
  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, url) => {
    const allowed = remote || DEV_URL;
    if (!allowed || !url.startsWith(allowed)) event.preventDefault();
  });
  if (remote) {
    const win = mainWindow;
    win.webContents.on('did-fail-load', async (_e, _code, description, _url, isMainFrame) => {
      if (!isMainFrame) return;
      const { response } = await dialog.showMessageBox(win, {
        type: 'warning',
        title: 'Server unavailable',
        message: `Could not reach your story server:\n${remote}`,
        detail: description,
        buttons: ['Try Again', "Use This Computer's Library", 'Quit'],
        defaultId: 0,
        cancelId: 2,
      });
      if (response === 0) win.loadURL(remote);
      else if (response === 1) useLocalLibrary();
      else app.quit();
    });
    mainWindow.loadURL(remote);
  } else if (DEV_URL) mainWindow.loadURL(DEV_URL);
  else mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  if (SMOKE_SCREENSHOT) {
    mainWindow.webContents.once('did-finish-load', () => {
      setTimeout(async () => {
        if (process.env.STORY_SMOKE_SCRIPT) {
          await mainWindow.webContents.executeJavaScript(fs.readFileSync(process.env.STORY_SMOKE_SCRIPT, 'utf8'));
        }
        const image = await mainWindow.webContents.capturePage();
        fs.writeFileSync(SMOKE_SCREENSHOT, image.toPNG());
        app.quit();
      }, 2500);
    });
  }
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

app.setAppUserModelId('com.aistorytelling.app'); // the taskbar groups and pins it as one app

app.whenReady().then(async () => {
  protocol.handle('storyimg', (request) => {
    try {
      const url = new URL(request.url);
      const rel = decodeURIComponent(url.pathname.replace(/^\/+/, ''));
      return net.fetch(pathToFileURL(library.abs(rel)).toString());
    } catch {
      return new Response('Not found', { status: 404 });
    }
  });
  const closeSplash = showSplash();
  await openLibraryAtStartup();
  registerIpc();
  buildMenu();
  createWindow();
  mainWindow.once('show', closeSplash);
  setTimeout(closeSplash, 15000); // never leave it stuck if the page can't load
  const s = settings.load();
  // Load the local AI model in the background so the first answer is quick.
  if (s.aiEnabled && s.aiPreload && s.aiProvider === 'local' && !s.serverUrl) {
    try {
      ai.loadModel(s, s.aiModel);
    } catch {
      /* no model chosen yet */
    }
  }
  if (NETWORK && s.shareOnStart && s.sharePassword && !s.serverUrl) {
    shareOnNetwork(null, { quiet: true }).catch((err) => dialog.showErrorBox('Network sharing', `Sharing could not start: ${err.message}`));
  }
});

// release the library lock however the app ends
app.on('will-quit', () => {
  localModels.stop();
  if (web) web.close();
  if (library) library.unlock();
});

app.on('window-all-closed', () => {
  if (library) library.close();
  library = null;
  app.quit();
});
