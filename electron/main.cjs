const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const { app, BrowserWindow, Menu, dialog, ipcMain, protocol, net, shell } = require('electron');
const settings = require('./settings.cjs');
const { Library, copyLibrary, IMAGE_EXTENSIONS, LIBRARY_ITEMS } = require('./library.cjs');
const { createStore } = require('./store.cjs');
const ai = require('./ai.cjs');

const DEV_URL = process.env.VITE_DEV_SERVER_URL;
// Testing hooks: run with an isolated profile and/or save a screenshot then quit.
if (process.env.STORY_USER_DATA) app.setPath('userData', process.env.STORY_USER_DATA);
const SMOKE_SCREENSHOT = process.env.STORY_SMOKE_SCREENSHOT;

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
  const dest = path.join(pick.filePaths[0], `AI Story Telling Backup ${stamp}`);
  if (isInside(dest, library.root)) throw new Error('Choose a folder outside the library itself.');
  copyLibrary(library.root, dest);
  shell.showItemInFolder(path.join(dest, 'library.db'));
  return { done: true, path: dest };
}

// ---------- IPC ----------
function handle(channel, fn) {
  ipcMain.handle(channel, async (_event, ...args) => {
    try {
      return { ok: true, data: await fn(...args) };
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : String(err) };
    }
  });
}

function notify(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, payload);
}

function registerIpc() {
  handle('app:info', () => ({
    version: app.getVersion(),
    libraryPath: library ? library.root : null,
    settings: settings.load(),
  }));
  handle('settings:set', (patch) => {
    const allowed = {};
    if (['book', 'system', 'light', 'dark'].includes(patch.theme)) allowed.theme = patch.theme;
    if (['small', 'medium', 'large'].includes(patch.gridSize)) allowed.gridSize = patch.gridSize;
    if (typeof patch.aiEnabled === 'boolean') allowed.aiEnabled = patch.aiEnabled;
    if (patch.aiProvider === 'ollama') allowed.aiProvider = patch.aiProvider;
    if (typeof patch.aiUrl === 'string' && /^https?:\/\//.test(patch.aiUrl)) allowed.aiUrl = patch.aiUrl.trim();
    if (typeof patch.aiModel === 'string' && patch.aiModel.trim()) allowed.aiModel = patch.aiModel.trim().slice(0, 100);
    const saved = settings.save(allowed);
    buildMenu();
    return saved;
  });
  handle('library:change', async () => {
    const result = await changeLibraryLocation();
    if (result.changed) notify('library:changed', result.libraryPath);
    return result;
  });
  handle('library:openFolder', () => shell.openPath(library.root));
  handle('library:backup', () => backupLibrary());

  handle('projects:list', () => store.listProjects());
  handle('projects:get', (id) => store.getProject(id));
  handle('projects:create', (data) => store.createProject(data));
  handle('projects:update', (id, data) => store.updateProject(id, data));
  handle('projects:delete', (id) => store.deleteProject(id));

  handle('categories:list', (projectId, opts) => store.listCategories(projectId, opts));
  handle('categories:setHidden', (projectId, categoryId, hidden) => store.setCategoryHidden(projectId, categoryId, hidden));
  handle('categories:applyPreset', (projectId, preset) => store.applyPreset(projectId, preset));
  handle('entries:refOptions', (projectId, categoryId) => store.refOptions(projectId, categoryId));
  handle('categories:create', (data) => store.createCategory(data));
  handle('categories:update', (id, data) => store.updateCategory(id, data));
  handle('categories:delete', (id) => store.deleteCategory(id));

  handle('entries:list', (query) => store.listEntries(query));
  handle('entries:get', (id) => store.getEntry(id));
  handle('entries:create', (data) => store.createEntry(data));
  handle('entries:update', (id, patch) => store.updateEntry(id, patch));
  handle('entries:delete', (id) => store.deleteEntry(id));
  handle('entries:reorder', (ids) => store.reorderEntries(ids));
  handle('entries:makeGlobal', (id, projectId) => store.makeGlobal(id, projectId));
  handle('entries:copy', (id, projectId) => store.copyEntry(id, projectId));
  handle('entries:linkGlobals', (projectId, ids) => store.linkGlobals(projectId, ids));
  handle('entries:unlinkGlobal', (id, projectId) => store.unlinkGlobal(id, projectId));
  handle('entries:availableGlobals', (projectId) => store.availableGlobals(projectId));

  handle('images:pick', async (entryId, groupId) => {
    const pick = await dialog.showOpenDialog(mainWindow, {
      title: 'Add images',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Images', extensions: IMAGE_EXTENSIONS.map((e) => e.slice(1)) }],
    });
    if (pick.canceled) return { imported: 0, errors: [] };
    return store.importImages(entryId, pick.filePaths, groupId);
  });
  handle('images:import', (entryId, paths, groupId) => store.importImages(entryId, paths, groupId));
  handle('images:setGroup', (imageId, groupId) => store.setImageGroup(imageId, groupId));

  handle('templates:get', () => store.templates());

  handle('series:list', () => store.listSeries());
  handle('series:create', (data) => store.createSeries(data));
  handle('series:update', (id, data) => store.updateSeries(id, data));
  handle('series:delete', (id) => store.deleteSeries(id));
  handle('series:reorderBooks', (ids) => store.reorderBooks(ids));
  handle('projects:importFromBook', (target, source, ids, opts) => store.importFromBook(target, source, ids, opts));
  handle('story:data', (projectId) => store.storyData(projectId));
  handle('story:create', (data) => store.createStoryNode(data));
  handle('story:update', (id, patch) => store.updateStoryNode(id, patch));
  handle('story:delete', (id) => store.deleteStoryNode(id));
  handle('story:reorder', (ids) => store.reorderStoryNodes(ids));
  handle('story:setTerm', (projectId, term, entryId) => store.setStoryTerm(projectId, term, entryId));
  handle('story:removeTerm', (projectId, term) => store.removeStoryTerm(projectId, term));

  // AI assistant: refuses to run while switched off
  const aiOn = () => {
    const s = settings.load();
    if (!s.aiEnabled) throw new Error('The AI assistant is switched off');
    return s;
  };
  handle('ai:status', () => ai.status(settings.load()));
  handle('ai:ask', (request) => ai.ask(store, aiOn(), request));
  handle('ai:apply', (projectId, proposals, selection) => {
    aiOn();
    const result = ai.apply(store, projectId, proposals, selection);
    notify('data:changed', result);
    return result;
  });
  handle('details:set', (entryId, sectionKey, fieldKey, value) => store.setDetail(entryId, sectionKey, fieldKey, value));
  handle('details:addCustom', (entryId, sectionKey, label) => store.addCustomField(entryId, sectionKey, label));
  handle('details:rename', (id, label) => store.renameDetail(id, label));
  handle('details:remove', (id) => store.removeDetail(id));
  handle('sections:add', (entryId, title) => store.addSection(entryId, title));
  handle('sections:rename', (id, title) => store.renameSection(id, title));
  handle('sections:remove', (id) => store.removeSection(id));
  handle('groups:create', (entryId, name) => store.createGroup(entryId, name));
  handle('groups:update', (id, patch) => store.updateGroup(id, patch));
  handle('groups:delete', (id, opts) => store.deleteGroup(id, opts));
  handle('groups:reorder', (entryId, ids) => store.reorderGroups(entryId, ids));
  handle('entries:profile', (id, opts) => store.entryProfile(id, opts));
  handle('entries:profileText', (id) => store.entryProfileText(id));
  handle('images:update', (id, patch) => store.updateImage(id, patch));
  handle('images:delete', (id) => store.deleteImage(id));
  handle('images:reorder', (entryId, ids) => store.reorderImages(entryId, ids));
  handle('images:setPrimary', (entryId, imageId) => store.setPrimaryImage(entryId, imageId));
  handle('images:showInFolder', (id) => shell.showItemInFolder(library.abs(store.getImage(id).file_path)));
  handle('images:openExternal', (id) => shell.openPath(library.abs(store.getImage(id).file_path)));

  handle('links:add', (fromId, toId, role) => store.addLink(fromId, toId, role));
  handle('links:update', (id, role) => store.updateLink(id, role));
  handle('links:remove', (id) => store.removeLink(id));
  handle('links:candidates', (entryId, projectId) => store.linkCandidates(entryId, projectId));
}

// ---------- Menu ----------
function buildMenu() {
  const theme = settings.load().theme;
  const setTheme = (value) => {
    settings.save({ theme: value });
    notify('settings:changed', settings.load());
    buildMenu();
  };
  const template = [
    {
      label: 'File',
      submenu: [
        { label: 'New Project…', accelerator: 'CmdOrCtrl+N', click: () => notify('menu:newProject') },
        { type: 'separator' },
        {
          label: 'Back Up Library…',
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
        { label: 'Open Library Folder', click: () => library && shell.openPath(library.root) },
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
        {
          label: 'About AI Story Telling',
          click: () =>
            dialog.showMessageBox(mainWindow, {
              title: 'About',
              message: `AI Story Telling ${app.getVersion()}`,
              detail: `Library: ${library ? library.root : 'none'}`,
            }),
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ---------- Window ----------
function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1000,
    minHeight: 650,
    show: false,
    backgroundColor: settings.load().theme === 'dark' ? '#16161c' : '#efe4cc',
    title: 'AI Story Telling',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!DEV_URL || !url.startsWith(DEV_URL)) event.preventDefault();
  });
  if (DEV_URL) mainWindow.loadURL(DEV_URL);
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
  await openLibraryAtStartup();
  registerIpc();
  buildMenu();
  createWindow();
});

app.on('window-all-closed', () => {
  if (library) library.close();
  library = null;
  app.quit();
});
