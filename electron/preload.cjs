// Exposes a small, explicit API to the UI. The renderer has no Node access.
const { contextBridge, ipcRenderer, webUtils } = require('electron');

const CHANNELS = [
  'app:info', 'settings:set', 'desktop:connectServer',
  'desktop:webStatus', 'desktop:openWeb', 'desktop:shareWeb', 'desktop:stopWeb', 'desktop:openGuide',
  'desktop:openModelsDir', 'desktop:chooseModelsDir', 'desktop:chooseEngine',
  'library:change', 'library:openFolder', 'library:backup',
  'projects:list', 'projects:get', 'projects:create', 'projects:update', 'projects:getStyle', 'projects:setStyle', 'projects:delete',
  'categories:list', 'categories:create', 'categories:update', 'categories:delete',
  'categories:setHidden', 'categories:applyPreset', 'entries:refOptions',
  'entries:list', 'entries:get', 'entries:create', 'entries:update', 'entries:delete', 'entries:reorder',
  'entries:makeGlobal', 'entries:copy', 'entries:linkGlobals', 'entries:unlinkGlobal', 'entries:availableGlobals',
  'images:pick', 'images:import', 'images:update', 'images:delete', 'images:reorder', 'images:setPrimary',
  'images:showInFolder', 'images:openExternal', 'images:setGroup',
  'templates:get', 'details:set', 'details:addCustom', 'details:rename', 'details:remove',
  'sections:add', 'sections:rename', 'sections:remove',
  'groups:create', 'groups:update', 'groups:delete', 'groups:reorder',
  'entries:profile', 'entries:profileText',
  'series:list', 'series:create', 'series:update', 'series:delete', 'series:reorderBooks', 'projects:importFromBook',
  'story:data', 'story:create', 'story:update', 'story:delete', 'story:reorder', 'story:setTerm', 'story:removeTerm',
  'storyImages:pick', 'storyImages:import', 'storyImages:update', 'storyImages:delete', 'storyImages:reorder', 'story:pictureMode',
  'ai:readPictures', 'ai:describePicture', 'ai:describeOutfit', 'ai:getSectionPrompt', 'ai:setSectionPrompt', 'ai:writeFromPictures', 'ai:compact', 'chats:list', 'chats:get', 'chats:save', 'chats:delete',
  'ai:status', 'ai:ask', 'ai:writeStory', 'ai:stopStory', 'ai:apply', 'ai:fillFromImages', 'ai:download', 'ai:cancel', 'ai:load', 'ai:jobs',
  'cards:json', 'cards:fromJson', 'projects:json', 'projects:createExample',
  'links:add', 'links:update', 'links:remove', 'links:candidates',
];

const EVENTS = ['menu:newProject', 'menu:preferences', 'menu:connectServer', 'menu:shareWeb', 'menu:tour', 'menu:aiSetup', 'library:changed', 'settings:changed', 'ai:progress', 'data:changed'];

contextBridge.exposeInMainWorld('storyApi', {
  invoke: (channel, ...args) => {
    if (!CHANNELS.includes(channel)) return Promise.reject(new Error(`Unknown channel ${channel}`));
    return ipcRenderer.invoke(channel, ...args);
  },
  on: (event, callback) => {
    if (!EVENTS.includes(event)) return () => {};
    const listener = (_e, payload) => callback(payload);
    ipcRenderer.on(event, listener);
    return () => ipcRenderer.removeListener(event, listener);
  },
  // Files dropped from Explorer -> absolute paths (File.path was removed in Electron 32)
  pathForFile: (file) => webUtils.getPathForFile(file),
});
