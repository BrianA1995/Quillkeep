// Thin wrapper over the preload bridge. Every call returns data or throws.
const bridge = window.storyApi;

async function call(channel, ...args) {
  const res = await bridge.invoke(channel, ...args);
  if (!res.ok) throw new Error(res.error);
  return res.data;
}

export const api = {
  appInfo: () => call('app:info'),
  setSettings: (patch) => call('settings:set', patch),
  changeLibrary: () => call('library:change'),
  openLibraryFolder: () => call('library:openFolder'),
  backupLibrary: () => call('library:backup'),

  listProjects: () => call('projects:list'),
  getProject: (id) => call('projects:get', id),
  createProject: (data) => call('projects:create', data),
  updateProject: (id, data) => call('projects:update', id, data),
  deleteProject: (id) => call('projects:delete', id),

  listCategories: (projectId) => call('categories:list', projectId),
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

  pickImages: (entryId) => call('images:pick', entryId),
  importImages: (entryId, paths) => call('images:import', entryId, paths),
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

export const onEvent = (event, cb) => bridge.on(event, cb);
export const pathForFile = (file) => bridge.pathForFile(file);

// Library-relative path -> URL served by the main process.
export function imgUrl(rel) {
  if (!rel) return null;
  return 'storyimg://lib/' + rel.split('/').map(encodeURIComponent).join('/');
}

export const VIEW_LABELS = [
  'Front', 'Back', 'Left side', 'Right side', '3/4 view', 'Close-up', 'Full body', 'Expression',
  'Outfit', 'Action pose', 'Wide shot', 'Establishing shot', 'Interior', 'Exterior', 'Day', 'Night',
  'Map', 'Concept art', 'Reference', 'Mood',
];
