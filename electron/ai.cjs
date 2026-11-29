// AI assistant: builds a prompt from ONLY the cards the user put in context,
// asks the model for structured proposals, and validates every proposal so the
// AI can never touch a card outside that context. Nothing is written until the
// proposals are applied (by the user, or straight away when review is off).
//
// Cards travel as JSON (card-json.cjs) in both directions: the model reads each
// card's JSON and its field list, and replies with changes, which may also come
// from a whole card JSON (filled from pictures, or pasted by the writer).
const providers = require('./ai-providers.cjs');
const localModels = require('./local-models.cjs');
const { cardJson, cardSchema, cardToAction } = require('./card-json.cjs');

const ACTIONS = `Reply with a single JSON object and nothing else:
{
  "reply": "short message to the writer",
  "actions": [
    {"type": "update", "entry": "<context card id>", "changes": [{"section": "<section key>", "field": "<field key>", "value": "<text, or array of strings for list fields>"}], "summary": "<optional new one-line summary>", "groups": [{"id": "<group id>", "description": "<text>", "usage": "<text>"}]},
    {"type": "create", "ref": "new1", "category": "<category id>", "name": "<name>", "summary": "<one line>", "changes": [{"section": "...", "field": "...", "value": "..."}]},
    {"type": "link", "from": "<context card id or new ref>", "to": "<context card id or new ref>", "role": "<relationship, e.g. uncle>"},
    {"type": "image", "image": "<image id of a context card>", "description": "<what the picture shows>", "tags": ["<short tags>"]}
  ]
}`;

const SYSTEM = `You are a story-writing assistant inside a worldbuilding app.
You can ONLY see and change the cards listed under CONTEXT. Never mention, change or link any other card.
${ACTIONS}
Rules:
- Use only section/field keys listed in FIELDS for that card's category (or under that card).
- Only update fields the writer asked about; leave everything else alone.
- For choice fields prefer one of the listed options.
- If the writer only asks a question, answer in "reply" with an empty "actions" list.`;

const FILL_SYSTEM = `You fill in story cards in a worldbuilding app from pictures.
You are given ONE card as JSON, the list of its fields, and pictures of it (each labelled with its image id).
Look carefully at the pictures and fill in every field you can actually see or reasonably infer from them
(appearance, clothing, colours, materials, setting, mood…). Leave fields you cannot tell from the pictures out.
Never invent names, histories or facts that the pictures don't show. Keep existing text unless the pictures clearly contradict it.
For choice fields use one of the listed options. For list fields give an array of short strings.
Reply with a single JSON object and nothing else:
{
  "reply": "one or two sentences on what you filled in",
  "card": {"summary": "<one line, only if empty now>", "fields": {"<section key>": {"<field key>": "<value>"}}, "groups": [{"id": "<group id>", "description": "<what this outfit/area/variant looks like>"}]},
  "images": [{"id": "<image id>", "description": "<one or two sentences>", "tags": ["<short tags>"]}]
}`;

function buildMessages(store, { projectId, contextIds, notes, instruction, history }) {
  const project = projectId ? store.getProject(projectId) : null;
  const cats = store.listCategories(projectId);
  const parts = [];
  parts.push(project ? `PROJECT: ${project.name}${project.description ? ` - ${project.description}` : ''}` : 'SCOPE: Global Library');
  if (notes && notes.trim()) parts.push(`WRITER'S NOTES:\n${notes.trim()}`);
  // Connections are limited to ones between context cards, so no other names leak.
  parts.push(
    'CONTEXT (the only cards you may see or change), as JSON:\n' +
      (contextIds.length ? contextIds.map((id) => JSON.stringify(cardJson(store, id, { contextIds }))).join('\n') : '(none: you may only create new cards)')
  );
  parts.push('CATEGORIES you may create cards in:\n' + cats.map((c) => `- ${c.id}: ${c.name}`).join('\n'));
  const contextCats = new Set(contextIds.map((id) => store.getEntry(id).category_id));
  const lines = [];
  for (const id of contextIds) lines.push(`card ${id}:\n${cardSchema(store.getEntry(id))}`);
  for (const c of cats) if (!contextCats.has(c.id) && (c.builtin === 1 || c.builtin === true)) lines.push(`new ${c.id} cards:\n${cardSchema({ template: store.resolveTemplate(c), details: [], sections: [] })}`);
  parts.push('FIELDS ([section key] Title: field key "Label" (kind)):\n' + lines.join('\n'));
  const messages = [{ role: 'system', content: `${SYSTEM}\n\n${parts.join('\n\n')}` }];
  for (const h of (history || []).slice(-6)) messages.push({ role: h.role, content: h.content });
  messages.push({ role: 'user', content: instruction });
  return messages;
}

// What to look for in pictures, by the kind of card being filled in.
const LOOK_FOR = {
  characters: `This card is a CHARACTER (a person in the story). Describe what is visible: apparent age, build and height, skin, hair, eyes, face,
distinguishing marks (scars, tattoos), clothing and armour, weapons and accessories, posture and expression, and the personality or role
they suggest (but say "appears"/"seems"). Pictures grouped into an outfit show that outfit: describe the outfit in that group's description.
Do not guess a name, backstory or relationships.`,
  races: `This card is a RACE or SPECIES. Describe the shared physical traits the pictures show (size, build, skin/fur/scales, ears, eyes,
features that set them apart from humans), typical dress and gear, and what their look suggests about culture or habitat. Treat
individual details as examples of the race, not a single person.`,
  creatures: `This card is a CREATURE or monster. Describe size (compared to a person), body shape, limbs, covering (fur, scales, chitin…),
colouring, head and face, natural weapons (claws, horns, teeth), any magical or unusual features, posture, and the habitat or
behaviour the picture suggests. Estimate how dangerous it looks.`,
  world: `This card is a PLACE (a building, city, region or landscape). Describe the type of place, architecture and materials, scale,
landscape and climate, plants, lighting and time of day, mood and atmosphere, signs of who lives or works there, and notable landmarks.
Pictures grouped into an area show that part of the place: describe the area in that group's description.`,
  items: `This card is an ITEM or prop. Describe what kind of object it is, size, materials, colours, craftsmanship and condition (new, worn,
ancient), decorations, inscriptions or symbols, and any magical or unusual signs. Pictures grouped into a variant show that version.`,
  factions: `This card is a FACTION or organisation. Describe the emblems, banners, colours, uniforms and gear the pictures show, and what
they suggest about the group's wealth, values and role.`,
  magic: `This card is MAGIC or a power. Describe how it looks when used: colours, light, shapes, effects on the surroundings and the user,
and the mood it gives (holy, dark, wild…).`,
  technology: `This card is TECHNOLOGY. Describe the device's form, size, materials, controls, power source or glow, condition, and what
it seems to be for.`,
  vehicles: `This card is a VEHICLE or ship. Describe its type, size, shape, materials, colours and markings, propulsion (sails, engines,
animals…), weapons or cargo space, condition, and the era or technology level it suggests.`,
  scenes: `This card is a SCENE. Describe the setting, who and what is visible (by appearance only), the action taking place, lighting,
mood, and the camera view. Pictures grouped into shots are different moments or angles of the scene.`,
  lore: `This card holds lore or notes. Describe what the picture shows (a map, document, artwork, symbol…) and what it suggests.`,
};
const lookFor = (entry) =>
  LOOK_FOR[entry.category_kind] ||
  `This card is in the writer's own category “${entry.category_name}”. Describe whatever the pictures show that fits its fields.`;

const parseReply =(raw) => (typeof raw === 'string' ? JSON.parse(raw.trim().replace(/^```(?:json)?\s*|\s*```$/g, '')) : raw);
const multiText = (v) => {
  try {
    return JSON.parse(v).join(', ');
  } catch {
    return v || '';
  }
};

// Turn raw model output into safe proposals. Anything outside the context is dropped.
function validate(store, raw, contextIds, projectId) {
  let parsed;
  try {
    parsed = parseReply(raw); // some models wrap JSON in a ```json fence
  } catch {
    return { reply: String(raw || '').slice(0, 2000), proposals: [], rejected: ['The AI reply was not valid JSON.'] };
  }
  const allowed = new Set(contextIds);
  const visibleCats = new Map(store.listCategories(projectId).map((c) => [c.id, c]));
  const newRefs = new Set();
  const rejected = [];
  const proposals = [];
  const actions = Array.isArray(parsed.actions) ? parsed.actions : [];
  const add = (p) => proposals.push({ id: `p${proposals.length}`, ...p });

  // custom: the card's own extra details (section.field -> label), allowed as text
  const checkChanges = (template, changes, label, custom = {}) => {
    const out = [];
    for (const ch of Array.isArray(changes) ? changes : []) {
      const section = template.sections.find((s) => s.key === ch.section);
      let field = section && section.fields.find((f) => f.key === ch.field);
      const extra = custom[`${ch.section}.${ch.field}`];
      if (!field && extra) field = { key: ch.field, label: extra.label, type: 'text' };
      if (!field) {
        rejected.push(`${label}: unknown field ${ch.section}.${ch.field}`);
        continue;
      }
      let value = ch.value;
      if (field.type === 'multi') value = Array.isArray(value) ? value.map(String) : String(value || '').split(',').map((v) => v.trim()).filter(Boolean);
      else value = Array.isArray(value) ? value.join(', ') : String(value ?? '');
      out.push({ section: ch.section, sectionTitle: section ? section.title : extra.sectionTitle, field: field.key, label: field.label, type: field.type, value });
    }
    return out;
  };

  for (const a of actions) {
    if (a.type !== 'create') continue;
    const cat = visibleCats.get(a.category);
    if (!cat || !a.name) {
      rejected.push(`Create "${a.name || '?'}": unknown or hidden category`);
      continue;
    }
    const ref = String(a.ref || `new${proposals.length + 1}`);
    newRefs.add(ref);
    const changes = checkChanges(store.resolveTemplate(cat), a.changes, a.name);
    add({ type: 'create', ref, categoryId: cat.id, categoryName: cat.name, categoryIcon: cat.icon, name: String(a.name).slice(0, 120), summary: String(a.summary || '').slice(0, 200), changes });
  }

  for (const a of actions) {
    if (a.type === 'update') {
      if (!allowed.has(a.entry)) {
        rejected.push(`Blocked: the AI tried to change a card that is not in your context (${a.entry}).`);
        continue;
      }
      const entry = store.getEntry(a.entry);
      const current = {};
      const custom = {};
      for (const d of entry.details) {
        current[`${d.section_key}.${d.field_key}`] = d.value;
        if (d.field_key.startsWith('custom-')) {
          const own = entry.sections.find((s) => s.id === d.section_key);
          const tpl = entry.template.sections.find((s) => s.key === d.section_key);
          custom[`${d.section_key}.${d.field_key}`] = { label: d.label, sectionTitle: own?.title || tpl?.title || '' };
        }
      }
      const changes = checkChanges(entry.template, a.changes, entry.name, custom).map((c) => {
        const before = current[`${c.section}.${c.field}`] || '';
        return { ...c, before: c.type === 'multi' ? multiText(before) : before };
      });
      const summary = a.summary && String(a.summary) !== entry.summary ? String(a.summary).slice(0, 200) : null;
      if (changes.length || summary) {
        add({ type: 'update', entryId: entry.id, name: entry.name, categoryIcon: entry.category_icon, summary, summaryBefore: entry.summary, changes });
      }
      for (const g of Array.isArray(a.groups) ? a.groups : []) {
        const group = entry.groups.find((x) => x.id === g.id);
        if (!group) {
          rejected.push(`${entry.name}: unknown ${entry.template.groups?.singular?.toLowerCase() || 'group'} ${g.id}`);
          continue;
        }
        const gChanges = ['description', 'usage']
          .filter((k) => typeof g[k] === 'string' && g[k].trim() && g[k] !== (group[k] || ''))
          .map((k) => ({ field: k, label: k === 'description' ? 'Description' : 'When it is used', sectionTitle: group.name, before: group[k] || '', value: g[k].slice(0, 4000) }));
        if (gChanges.length) add({ type: 'group', entryId: entry.id, groupId: group.id, name: entry.name, groupName: group.name, categoryIcon: entry.category_icon, changes: gChanges });
      }
    } else if (a.type === 'link') {
      const ok = (x) => allowed.has(x) || newRefs.has(x);
      if (!ok(a.from) || !ok(a.to) || a.from === a.to) {
        rejected.push('Blocked: the AI tried to link a card that is not in your context.');
        continue;
      }
      const label = (x) => (newRefs.has(x) ? proposals.find((p) => p.ref === x).name : store.getEntry(x).name);
      add({ type: 'link', from: a.from, to: a.to, fromName: label(a.from), toName: label(a.to), role: String(a.role || '').slice(0, 80) });
    } else if (a.type === 'image') {
      let img;
      try {
        img = store.getImage(a.image);
      } catch {
        img = null;
      }
      if (!img || !allowed.has(img.entry_id)) {
        rejected.push('Blocked: the AI tried to describe a picture that is not in your context.');
        continue;
      }
      const description = String(a.description || '').trim().slice(0, 2000);
      const tags = (Array.isArray(a.tags) ? a.tags : []).map((t) => String(t).trim().slice(0, 40)).filter(Boolean).slice(0, 20);
      if (!description && !tags.length) continue;
      add({ type: 'image', imageId: img.id, entryId: img.entry_id, name: store.getEntry(img.entry_id).name, thumb: img.thumb_path || img.file_path, label: img.view_label || img.original_name, before: img.ai_description || '', description, tags });
    }
  }
  return { reply: String(parsed.reply || '').slice(0, 4000), proposals, rejected };
}

const PICTURE_CHAT = `You are a story writer's assistant, talking about the pictures on their story cards.
Answer in plain text. Describe frankly and in detail what the pictures actually show, and say so when you are unsure.
You cannot change any cards in this conversation.`;

// A plain conversation about the pictures of the context cards (up to 6).
// It proposes no changes. Returns null when those cards have no pictures.
async function pictureChat(store, settings, { contextIds, notes, instruction, history }) {
  const pictures = contextIds
    .flatMap((id) => {
      const entry = store.getEntry(id);
      return entry.images.map((image) => ({ entry, image }));
    })
    .slice(0, 6);
  if (!pictures.length) return null;
  const listing = pictures.map(({ entry, image }, n) => `Picture ${n + 1}: from the card “${entry.name}”${image.view_label ? `, ${image.view_label}` : ''}`);
  const cards = contextIds.map((id) => JSON.stringify(cardJson(store, id, { contextIds }))).join('\n');
  const messages = [{ role: 'system', content: `${PICTURE_CHAT}${notes?.trim() ? `\n\nWRITER'S NOTES:\n${notes.trim()}` : ''}\n\nTHE CARDS, for background:\n${cards}` }];
  for (const h of (history || []).slice(-6)) messages.push({ role: h.role, content: h.content });
  messages.push({ role: 'user', content: `${listing.join('\n')}\n\n${instruction}`, images: pictures.map(({ image }) => store.imageForAi(image.id)) });
  const reply = await providers.chat(settings, messages, { json: false });
  return { reply: String(reply || '').trim().slice(0, 8000), proposals: [], rejected: [] };
}

async function ask(store, settings, request) {
  for (const id of request.contextIds) store.getEntry(id); // throws if missing
  const aboutPictures = request.withPictures && (await pictureChat(store, settings, request));
  if (aboutPictures) return aboutPictures;
  const raw = await providers.chat(settings, buildMessages(store, request));
  return validate(store, raw, request.contextIds, request.projectId);
}

// Look at a card's pictures and propose how to fill in the card from them.
// imageIds: which pictures (default: all of them, up to 6).
async function fillFromImages(store, settings, { projectId, entryId, imageIds, instruction }) {
  const entry = store.getEntry(entryId);
  const images = entry.images.filter((i) => !imageIds || imageIds.includes(i.id)).slice(0, 6);
  if (!images.length) throw new Error('Add a picture to this card first.');
  const groupName = (i) => entry.groups.find((g) => g.id === i.group_id)?.name;
  const prepared = images.map((i) => store.imageForAi(i.id));
  const listing = images.map((i, n) => `Picture ${n + 1}: image id ${i.id}${groupName(i) ? `, ${entry.template.groups?.singular || 'group'} “${groupName(i)}” (group id ${i.group_id})` : ''}${i.view_label ? `, ${i.view_label}` : ''}`);
  const messages = [
    { role: 'system', content: `${FILL_SYSTEM}\n\nWHAT TO LOOK FOR:\n${lookFor(entry)}\n\nCARD (category ${entry.category_name}):\n${JSON.stringify(cardJson(store, entryId, { contextIds: [] }))}\n\nFIELDS ([section key] Title: field key "Label" (kind)):\n${cardSchema(entry)}` },
    { role: 'user', content: `${listing.join('\n')}\n\n${instruction?.trim() || 'Fill in this card from the pictures.'}`, images: prepared },
  ];
  const raw = await providers.chat(settings, messages);
  let parsed;
  try {
    parsed = parseReply(raw);
  } catch {
    return { reply: String(raw || '').slice(0, 2000), proposals: [], rejected: ['The AI reply was not valid JSON.'] };
  }
  const action = cardToAction(store, entryId, parsed.card || {});
  const imageActions = (Array.isArray(parsed.images) ? parsed.images : []).map((i) => ({ type: 'image', image: i.id, description: i.description, tags: i.tags }));
  return validate(store, { reply: parsed.reply, actions: [action, ...imageActions] }, [entryId], projectId);
}

// A card JSON written by the writer or another AI tool -> proposals to review.
function proposalsFromJson(store, projectId, entryId, json) {
  let card = json;
  if (typeof json === 'string') {
    try {
      card = parseReply(json);
    } catch (err) {
      throw new Error(`That isn't valid JSON: ${err.message}`);
    }
  }
  if (!card || typeof card !== 'object') throw new Error('Paste a card JSON object.');
  const res = validate(store, { reply: '', actions: [cardToAction(store, entryId, card)] }, [entryId], projectId);
  return { ...res, reply: res.proposals.length ? '' : 'Nothing to change: the JSON matches the card.' };
}

// Every proposal, with every change ticked (used when review is switched off).
function selectAll(proposals) {
  return Object.fromEntries(proposals.map((p) => [p.id, ['summary', ...(p.changes || []).map((_, i) => i)]]));
}

// Apply the proposals the user approved. `selection` maps proposal id -> array of
// approved change indexes (or true for the whole proposal). Returns created card ids.
function apply(store, projectId, proposals, selection) {
  const created = {};
  const touched = [];
  const picked = (p, i) => selection[p.id] === true || selection[p.id].includes(i);
  for (const p of proposals.filter((x) => x.type === 'create' && selection[x.id])) {
    const e = store.createEntry({ projectId, categoryId: p.categoryId, name: p.name });
    if (p.summary) store.updateEntry(e.id, { summary: p.summary });
    p.changes.forEach((c, i) => picked(p, i) && store.setDetail(e.id, c.section, c.field, c.value));
    created[p.ref] = e.id;
    touched.push(e.id);
  }
  for (const p of proposals.filter((x) => x.type === 'update' && selection[x.id])) {
    p.changes.forEach((c, i) => picked(p, i) && store.setDetail(p.entryId, c.section, c.field, c.value));
    if (p.summary && picked(p, 'summary')) store.updateEntry(p.entryId, { summary: p.summary });
    touched.push(p.entryId);
  }
  for (const p of proposals.filter((x) => x.type === 'group' && selection[x.id])) {
    const patch = {};
    p.changes.forEach((c, i) => picked(p, i) && (patch[c.field] = c.value));
    if (Object.keys(patch).length) store.updateGroup(p.groupId, patch);
    touched.push(p.entryId);
  }
  for (const p of proposals.filter((x) => x.type === 'image' && selection[x.id])) {
    store.describeImage(p.imageId, { description: p.description, tags: p.tags });
    touched.push(p.entryId);
  }
  const newRefs = new Set(proposals.filter((x) => x.type === 'create').map((x) => x.ref));
  const resolve = (x) => (newRefs.has(x) ? created[x] : x); // undefined if its create was not approved
  for (const p of proposals.filter((x) => x.type === 'link' && selection[x.id])) {
    const from = resolve(p.from);
    const to = resolve(p.to);
    if (!from || !to) continue;
    store.addLink(from, to, p.role);
    touched.push(from);
  }
  return { created: Object.values(created), touched: [...new Set(touched)] };
}

module.exports = {
  ask, fillFromImages, proposalsFromJson, apply, selectAll, validate, buildMessages,
  status: providers.status, download: localModels.download, cancelDownload: localModels.cancel, loadModel: localModels.load, jobs: localModels.jobList, scan: localModels.scan,
};
