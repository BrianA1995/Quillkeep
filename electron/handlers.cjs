// Every action the UI can ask for, by name. Shared by the desktop app (IPC)
// and the web server (HTTP), which only add their own host-specific actions.
const { cardJson, projectJson } = require('./card-json.cjs');
const { createExampleProject } = require('./example-project.cjs');
const { publicSettings } = require('./settings-core.cjs');

function createHandlers({ store, settings, ai, notify = () => {} }) {
  // AI assistant: refuses to run while switched off
  const aiOn = () => {
    const s = settings.load();
    if (!s.aiEnabled) throw new Error('The AI assistant is switched off');
    return s;
  };
  // With review switched off, AI changes are saved straight away.
  const reviewOrApply = async (projectId, pending) => {
    const res = await pending;
    // Changes to the writing always wait for the writer, whatever the review setting.
    if (settings.load().aiReview !== false || !res.proposals.length || res.proposals.some((p) => p.type.startsWith('story'))) return res;
    const applied = ai.apply(store, projectId, res.proposals, ai.selectAll(res.proposals));
    notify('data:changed', applied);
    return { ...res, applied };
  };

  return {
    'settings:set': (patch) => settings.update(patch),

    'projects:list': () => store.listProjects(),
    'projects:get': (id) => store.getProject(id),
    'projects:create': (data) => store.createProject(data),
    'projects:update': (id, data) => store.updateProject(id, data),
    'projects:getStyle': (id) => store.getStyle(id),
    'projects:setStyle': (id, style) => store.setStyle(id, style),
    'projects:delete': (id) => store.deleteProject(id),
    'projects:createExample': () => createExampleProject(store),
    'projects:importFromBook': (target, source, ids, opts) => store.importFromBook(target, source, ids, opts),

    'series:list': () => store.listSeries(),
    'series:create': (data) => store.createSeries(data),
    'series:update': (id, data) => store.updateSeries(id, data),
    'series:delete': (id) => store.deleteSeries(id),
    'series:reorderBooks': (ids) => store.reorderBooks(ids),

    'categories:list': (projectId, opts) => store.listCategories(projectId, opts),
    'categories:setHidden': (projectId, categoryId, hidden) => store.setCategoryHidden(projectId, categoryId, hidden),
    'categories:applyPreset': (projectId, preset) => store.applyPreset(projectId, preset),
    'categories:create': (data) => store.createCategory(data),
    'categories:update': (id, data) => store.updateCategory(id, data),
    'categories:delete': (id) => store.deleteCategory(id),

    'entries:refOptions': (projectId, categoryId) => store.refOptions(projectId, categoryId),
    'entries:list': (query) => store.listEntries(query),
    'entries:get': (id) => store.getEntry(id),
    'entries:create': (data) => store.createEntry(data),
    'entries:update': (id, patch) => store.updateEntry(id, patch),
    'entries:delete': (id) => store.deleteEntry(id),
    'entries:reorder': (ids) => store.reorderEntries(ids),
    'entries:makeGlobal': (id, projectId) => store.makeGlobal(id, projectId),
    'entries:copy': (id, projectId) => store.copyEntry(id, projectId),
    'entries:linkGlobals': (projectId, ids) => store.linkGlobals(projectId, ids),
    'entries:unlinkGlobal': (id, projectId) => store.unlinkGlobal(id, projectId),
    'entries:availableGlobals': (projectId) => store.availableGlobals(projectId),
    'entries:profile': (id, opts) => store.entryProfile(id, opts),
    'entries:profileText': (id) => store.entryProfileText(id),

    'images:update': (id, patch) => store.updateImage(id, patch),
    'images:delete': (id) => store.deleteImage(id),
    'images:reorder': (entryId, ids) => store.reorderImages(entryId, ids),
    'images:setPrimary': (entryId, imageId) => store.setPrimaryImage(entryId, imageId),
    'images:setGroup': (imageId, groupId) => store.setImageGroup(imageId, groupId),

    'templates:get': () => store.templates(),
    'details:set': (entryId, sectionKey, fieldKey, value) => store.setDetail(entryId, sectionKey, fieldKey, value),
    'details:addCustom': (entryId, sectionKey, label) => store.addCustomField(entryId, sectionKey, label),
    'details:rename': (id, label) => store.renameDetail(id, label),
    'details:remove': (id) => store.removeDetail(id),
    'sections:add': (entryId, title) => store.addSection(entryId, title),
    'sections:rename': (id, title) => store.renameSection(id, title),
    'sections:remove': (id) => store.removeSection(id),
    'groups:create': (entryId, name) => store.createGroup(entryId, name),
    'groups:update': (id, patch) => store.updateGroup(id, patch),
    'groups:delete': (id, opts) => store.deleteGroup(id, opts),
    'groups:reorder': (entryId, ids) => store.reorderGroups(entryId, ids),

    'story:data': (projectId) => store.storyData(projectId),
    'story:create': (data) => store.createStoryNode(data),
    'story:update': (id, patch) => store.updateStoryNode(id, patch),
    'story:delete': (id) => store.deleteStoryNode(id),
    'story:reorder': (ids) => store.reorderStoryNodes(ids),
    'story:setTerm': (projectId, term, entryId, groupId) => store.setStoryTerm(projectId, term, entryId, groupId),
    'story:removeTerm': (projectId, term) => store.removeStoryTerm(projectId, term),

    'storyImages:update': (id, patch) => store.updateStoryImage(id, patch),
    'storyImages:delete': (id) => store.deleteStoryImage(id),
    'storyImages:reorder': (nodeId, ids) => store.reorderStoryImages(nodeId, ids),
    'story:pictureMode': (nodeId, mode) => store.setPictureMode(nodeId, mode),

    'chats:list': (projectId) => store.listChats(projectId),
    'chats:get': (id) => store.getChat(id),
    'chats:save': (chat) => store.saveChat(chat),
    'chats:delete': (id) => store.deleteChat(id),

    'links:add': (fromId, toId, role) => store.addLink(fromId, toId, role),
    'links:update': (id, role) => store.updateLink(id, role),
    'links:remove': (id) => store.removeLink(id),
    'links:candidates': (entryId, projectId) => store.linkCandidates(entryId, projectId),

    'ai:status': async () => ({ ...(await ai.status(settings.load())), memory: ai.memory(settings.load()) }),
    'ai:compact': (request) => ai.compact(aiOn(), request),
    'ai:writeStory': async (request) => {
      try {
        return await ai.writeFullStory(store, aiOn(), { ...request, onProgress: (text) => notify('ai:progress', text) });
      } finally {
        notify('data:changed', { story: true }); // sections made before an error are still there
      }
    },
    'ai:stopStory': () => ai.stopFullStory(),
    'ai:ask': (request) => reviewOrApply(request.projectId, ai.ask(store, aiOn(), { ...request, onProgress: (text) => notify('ai:progress', text) })),
    'ai:fillFromImages': (request) => reviewOrApply(request.projectId, ai.fillFromImages(store, aiOn(), request)),
    'ai:describePicture': (request) => ai.describeCardPicture(store, aiOn(), request),
    'ai:getSectionPrompt': (request) => store.sectionPrompt(request.entryId, request.section),
    'ai:setSectionPrompt': (request) => store.setSectionPrompt(request.entryId, request.section, request),
    'ai:describeOutfit': (request) => ai.describeOutfit(store, aiOn(), request),
    'ai:readPictures': (request) => ai.readStoryPictures(store, aiOn(), request),
    'ai:writeFromPictures': (request) => ai.writeFromPictures(store, aiOn(), request),
    'ai:download': (model) =>
      ai.download(settings.load(), model, () => {
        // the first model downloaded becomes the one in use
        const s = settings.load();
        if (model === 'engine') {
          // a chosen engine that has gone missing would hide the new one
          if (s.enginePath) settings.save({ enginePath: '' });
          return;
        }
        if (s.aiProvider === 'local' && !ai.scan(s).some((m) => m.id === s.aiModel)) {
          settings.save({ aiModel: model });
          notify('settings:changed', publicSettings(settings.load()));
        }
      }),
    'ai:cancel': (model) => ai.cancelDownload(model),
    'ai:load': (model) => ai.loadModel(settings.load(), model),
    'ai:jobs': () => ai.jobs(),
    'cards:json': (id) => cardJson(store, id),
    'cards:fromJson': (projectId, entryId, json) => ai.proposalsFromJson(store, projectId, entryId, json),
    'projects:json': (projectId) => projectJson(store, projectId),
    // Also applies changes from a pasted card JSON, so it works with the AI off.
    'ai:apply': (projectId, proposals, selection) => {
      if (proposals.some((p) => p.type.startsWith('story') && selection[p.id]) && aiOn().aiStory !== 'edit') {
        throw new Error('The AI is not allowed to change the story (Preferences → AI).');
      }
      const result = ai.apply(store, projectId, proposals, selection);
      notify('data:changed', result);
      return result;
    },
  };
}

// Same {ok, data} | {ok, error} reply shape for IPC and HTTP.
async function runHandler(fn, args) {
  try {
    return { ok: true, data: await fn(...args) };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : String(err) };
  }
}

module.exports = { createHandlers, runHandler };
