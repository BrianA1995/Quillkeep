// Every call returns data or throws. In the desktop app calls go over the
// preload bridge; in a browser they go to the web server.
const bridge = window.storyApi;
export const isWeb = !bridge;

// In the browser, events come from this page itself (e.g. after the AI changes cards).
const listeners = {};
const emit = (event, payload) => (listeners[event] || []).forEach((cb) => cb(payload));

async function post(url, body, contentType = 'application/json') {
  let res;
  try {
    res = await fetch(url, { method: 'POST', headers: { 'Content-Type': contentType, 'X-Story': '1' }, body });
  } catch {
    throw new Error('Can’t reach Quillkeep. If you started it with "npm run web", check that window is still running.');
  }
  const data = await res.json().catch(() => ({ ok: false, error: `Server error ${res.status}` }));
  if (res.status === 401 && data.auth) emit('auth:required');
  return data;
}

// JSON turns a left-out argument (undefined) into null, which would skip the
// action's defaults. Mark them so the server can restore them (see server.cjs).
const encodeArgs = (args) => JSON.stringify(args.map((a) => (a === undefined ? { $undefined: true } : a)));

async function call(channel, ...args) {
  const res = bridge ? await bridge.invoke(channel, ...args) : await post(`api/call/${channel}`, encodeArgs(args));
  if (!res.ok) throw new Error(res.error);
  if (isWeb && (channel === 'ai:apply' || res.data?.applied)) emit('data:changed', res.data);
  return res.data;
}

// Add image files (from a picker or a drop) to an entry.
async function addImageFiles(entryId, files, groupId) {
  if (bridge) return call('images:import', entryId, files.map((f) => bridge.pathForFile(f)).filter(Boolean), groupId);
  const total = { imported: 0, errors: [], ids: [] };
  for (const file of files) {
    const q = new URLSearchParams({ entryId, name: file.name, ...(groupId ? { groupId } : {}) });
    const res = await post(`api/upload?${q}`, file, 'application/octet-stream');
    if (res.ok) {
      total.imported += res.data.imported;
      total.ids.push(...(res.data.ids || []));
      total.errors.push(...res.data.errors);
    } else total.errors.push(`${file.name}: ${res.error}`);
  }
  return total;
}

// Add pictures to a story section.
async function addStoryImageFiles(projectId, nodeId, files) {
  // natural order, so 1, 2, … 10 stay in sequence
  const sorted = [...files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  if (bridge) return call('storyImages:import', nodeId, sorted.map((f) => bridge.pathForFile(f)).filter(Boolean));
  const total = { imported: 0, errors: [] };
  for (const file of sorted) {
    const q = new URLSearchParams({ projectId, nodeId, name: file.name });
    const res = await post(`api/upload?${q}`, file, 'application/octet-stream');
    if (res.ok) {
      total.imported += res.data.imported;
      total.errors.push(...res.data.errors);
    } else total.errors.push(`${file.name}: ${res.error}`);
  }
  return total;
}

function chooseFiles() {
  return new Promise((resolve) => {
    const input = Object.assign(document.createElement('input'), { type: 'file', multiple: true, accept: 'image/*' });
    input.addEventListener('change', () => resolve([...input.files]));
    input.addEventListener('cancel', () => resolve([]));
    input.click();
  });
}

export const api = {
  appInfo: () => call('app:info'),
  setSettings: (patch) => call('settings:set', patch),
  connectServer: (url) => call('desktop:connectServer', url),
  openGuide: () => (bridge ? call('desktop:openGuide') : window.open('user-guide.pdf', '_blank', 'noopener')),
  webStatus: () => call('desktop:webStatus'),
  openWeb: () => call('desktop:openWeb'),
  shareWeb: (password) => call('desktop:shareWeb', password || null),
  stopWeb: () => call('desktop:stopWeb'),

  // web server sign-in
  session: () => fetch('api/session').then((r) => r.json()),
  login: async (password) => {
    const res = await post('api/login', JSON.stringify({ password }));
    if (!res.ok) throw new Error(res.error);
  },
  logout: () => post('api/logout', '{}'),
  changeLibrary: () => call('library:change'),
  openLibraryFolder: () => call('library:openFolder'),
  backupLibrary: () => call('library:backup'),

  listProjects: () => call('projects:list'),
  getProject: (id) => call('projects:get', id),
  createProject: (data) => call('projects:create', data),
  updateProject: (id, data) => call('projects:update', id, data),
  getStyle: (id) => call('projects:getStyle', id),
  setStyle: (id, style) => call('projects:setStyle', id, style),
  deleteProject: (id) => call('projects:delete', id),

  listCategories: (projectId, opts) => call('categories:list', projectId, opts),
  setCategoryHidden: (projectId, categoryId, hidden) => call('categories:setHidden', projectId, categoryId, hidden),
  applyPreset: (projectId, preset) => call('categories:applyPreset', projectId, preset),
  refOptions: (projectId, categoryId) => call('entries:refOptions', projectId, categoryId),
  createCategory: (data) => call('categories:create', data),
  updateCategory: (id, data) => call('categories:update', id, data),
  deleteCategory: (id) => call('categories:delete', id),

  listEntries: (query) => call('entries:list', query),
  getEntry: (id) => call('entries:get', id),
  createEntry: (data) => call('entries:create', data),
  updateEntry: (id, patch) => call('entries:update', id, patch),
  deleteEntry: (id) => call('entries:delete', id),
  reorderEntries: (ids) => call('entries:reorder', ids),
  makeGlobal: (id, projectId) => call('entries:makeGlobal', id, projectId),
  copyEntry: (id, projectId) => call('entries:copy', id, projectId),
  linkGlobals: (projectId, ids) => call('entries:linkGlobals', projectId, ids),
  unlinkGlobal: (id, projectId) => call('entries:unlinkGlobal', id, projectId),
  availableGlobals: (projectId) => call('entries:availableGlobals', projectId),

  pickImages: async (entryId, groupId) => (bridge ? call('images:pick', entryId, groupId) : addImageFiles(entryId, await chooseFiles(), groupId)),
  addImageFiles,
  setImageGroup: (imageId, groupId) => call('images:setGroup', imageId, groupId),

  templates: () => call('templates:get'),
  setDetail: (entryId, sectionKey, fieldKey, value) => call('details:set', entryId, sectionKey, fieldKey, value),
  addCustomDetail: (entryId, sectionKey, label) => call('details:addCustom', entryId, sectionKey, label),
  renameDetail: (id, label) => call('details:rename', id, label),
  removeDetail: (id) => call('details:remove', id),
  addSection: (entryId, title) => call('sections:add', entryId, title),
  renameSection: (id, title) => call('sections:rename', id, title),
  removeSection: (id) => call('sections:remove', id),
  createGroup: (entryId, name) => call('groups:create', entryId, name),
  updateGroup: (id, patch) => call('groups:update', id, patch),
  deleteGroup: (id, opts) => call('groups:delete', id, opts),
  reorderGroups: (entryId, ids) => call('groups:reorder', entryId, ids),
  entryProfile: (id, opts) => call('entries:profile', id, opts),
  entryProfileText: (id) => call('entries:profileText', id),

  listSeries: () => call('series:list'),
  createSeries: (data) => call('series:create', data),
  updateSeries: (id, data) => call('series:update', id, data),
  deleteSeries: (id) => call('series:delete', id),
  reorderBooks: (ids) => call('series:reorderBooks', ids),
  importFromBook: (target, source, ids, opts) => call('projects:importFromBook', target, source, ids, opts),

  pickStoryImages: async (projectId, nodeId) =>
    bridge ? call('storyImages:pick', nodeId) : addStoryImageFiles(projectId, nodeId, await chooseFiles()),
  addStoryImageFiles: (projectId, nodeId, files) => addStoryImageFiles(projectId, nodeId, files),
  updateStoryImage: (id, patch) => call('storyImages:update', id, patch),
  deleteStoryImage: (id) => call('storyImages:delete', id),
  reorderStoryImages: (nodeId, ids) => call('storyImages:reorder', nodeId, ids),
  aiDescribePicture: (request) => call('ai:describePicture', request),
  aiDescribeOutfit: (request) => call('ai:describeOutfit', request),
  aiGetSectionPrompt: (request) => call('ai:getSectionPrompt', request),
  aiSetSectionPrompt: (request) => call('ai:setSectionPrompt', request),
  aiReadPictures: (request) => call('ai:readPictures', request),
  aiWriteFromPictures: (request) => call('ai:writeFromPictures', request),

  storyData: (projectId) => call('story:data', projectId),
  createStoryNode: (data) => call('story:create', data),
  updateStoryNode: (id, patch) => call('story:update', id, patch),
  deleteStoryNode: (id) => call('story:delete', id),
  reorderStoryNodes: (ids) => call('story:reorder', ids),
  setStoryTerm: (projectId, term, entryId, groupId) => call('story:setTerm', projectId, term, entryId, groupId),
  removeStoryTerm: (projectId, term) => call('story:removeTerm', projectId, term),

  aiStatus: () => call('ai:status'),
  aiCompact: (request) => call('ai:compact', request),
  listChats: (projectId) => call('chats:list', projectId),
  getChat: (id) => call('chats:get', id),
  saveChat: (chat) => call('chats:save', chat),
  deleteChat: (id) => call('chats:delete', id),
  aiAsk: (request) => call('ai:ask', request),
  aiWriteStory: async (request) => {
    const res = await call('ai:writeStory', request);
    if (isWeb) emit('data:changed', { story: res.ids }); // the browser gets no push from the server
    return res;
  },
  aiStopStory: () => call('ai:stopStory'),
  aiApply: (projectId, proposals, selection) => call('ai:apply', projectId, proposals, selection),
  aiFillFromImages: (request) => call('ai:fillFromImages', request),
  aiDownload: (model) => call('ai:download', model),
  aiCancel: (model) => call('ai:cancel', model),
  openModelsDir: () => call('desktop:openModelsDir'),
  chooseModelsDir: () => call('desktop:chooseModelsDir'),
  chooseEngine: () => call('desktop:chooseEngine'),
  aiLoad: (model) => call('ai:load', model),
  aiJobs: () => call('ai:jobs'),
  cardJson: (id) => call('cards:json', id),
  cardFromJson: (projectId, entryId, json) => call('cards:fromJson', projectId, entryId, json),
  projectJson: (projectId) => call('projects:json', projectId),
  createExampleProject: () => call('projects:createExample'),
  updateImage: (id, patch) => call('images:update', id, patch),
  deleteImage: (id) => call('images:delete', id),
  reorderImages: (entryId, ids) => call('images:reorder', entryId, ids),
  setPrimaryImage: (entryId, imageId) => call('images:setPrimary', entryId, imageId),
  showImageInFolder: (id) => call('images:showInFolder', id),
  openImageExternal: (id) => call('images:openExternal', id),

  addLink: (fromId, toId, role) => call('links:add', fromId, toId, role),
  updateLink: (id, role) => call('links:update', id, role),
  removeLink: (id) => call('links:remove', id),
  linkCandidates: (entryId, projectId) => call('links:candidates', entryId, projectId),
};

export function onEvent(event, cb) {
  if (bridge) return bridge.on(event, cb);
  (listeners[event] ||= []).push(cb);
  return () => (listeners[event] = listeners[event].filter((x) => x !== cb));
}

// Library-relative path -> URL (desktop: private protocol; browser: the server).
export function imgUrl(rel) {
  if (!rel) return null;
  const encoded = rel.split('/').map(encodeURIComponent).join('/');
  return bridge ? `storyimg://lib/${encoded}` : `files/${encoded}`;
}

export const VIEW_LABELS = [
  'Front', 'Back', 'Left side', 'Right side', '3/4 view', 'Close-up', 'Full body', 'Expression',
  'Outfit', 'Action pose', 'Wide shot', 'Establishing shot', 'Interior', 'Exterior', 'Day', 'Night',
  'Map', 'Concept art', 'Reference', 'Mood',
];
