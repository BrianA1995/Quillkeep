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
const { existing, cardJson, cardSchema, cardToAction } = require('./card-json.cjs');
const story = require('./ai-story.cjs');
const pictures = require('./ai-pictures.cjs');
const chats = require('./ai-chat.cjs');
const sections = require('./ai-sections.cjs');
const scenes = require('./ai-scenes.cjs');
const fullStory = require('./ai-fullstory.cjs');
const { taggedCards, tagWearing, tagLines } = require('./picture-tags.cjs');
const { scrub, unview, polish } = require('./ai-style.cjs');
const { styleBlock } = require('./writing-style.cjs');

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
- If the writer only asks a question, answer in "reply" with an empty "actions" list.
- You have NOT been given the written story. If the writer asks you to write, continue or change story text, do not create or update any card for it (a scene card is not the story). Use an empty "actions" list and say in "reply": "I can't edit the story yet. In Preferences → AI set Story to Can see and edit, then open a section on the Story tab."`;

const FILL_SYSTEM = `You fill in story cards in a worldbuilding app from pictures.
You are given ONE card as JSON, the list of its fields, and pictures of it (each labelled with its image id).
Look carefully at the pictures and fill in every field you can actually see or reasonably infer from them
(appearance, clothing, colours, materials, setting, mood…). Leave fields you cannot tell from the pictures out.
Describe each person, place or outfit as one whole. Never write "front view", "from the side" or which picture shows something (except in a picture's own description).
Describe the person, place or thing itself, never the picture's background, lighting or art style. For an outfit's description say only what is worn or styled: clothes, shoes, hair, makeup, accessories.
Never invent names, histories or facts that the pictures don't show. Keep existing text unless the pictures clearly contradict it.
For choice fields use one of the listed options. For list fields give an array of short strings.
Reply with a single JSON object and nothing else:
{
  "reply": "one or two sentences on what you filled in",
  "card": {"summary": "<one line, only if empty now>", "fields": {"<section key>": {"<field key>": "<value>"}}, "groups": [{"id": "<group id>", "description": "<what this outfit/area/variant looks like>"}]},
  "images": [{"id": "<image id>", "description": "<one or two sentences>", "tags": ["<short tags>"]}]
}`;

// What the writer lets the assistant do (Preferences → AI).
const accessOf = (settings) => ({ cards: settings?.aiCards || 'edit', story: settings?.aiStory || 'none' });

// The instructions for anything other than the usual "edit cards, no story".
function systemFor(access, written) {
  if (access.cards === 'edit' && !written) return SYSTEM;
  const actions = [];
  // story actions first: models lean towards what they are shown first
  if (story.canChange(written)) actions.push(...story.ACTIONS);
  if (access.cards === 'edit') actions.push(...ACTIONS.split('\n').filter((l) => l.includes('{"type"')).map((l) => l.trim().replace(/,$/, '')));
  const rules = ['- If the writer only asks a question, answer in "reply" with an empty "actions" list.'];
  if (access.cards === 'edit') rules.push('- Only use section/field keys listed in FIELDS. Only update fields the writer asked about.');
  else if (access.cards === 'read') rules.push('- You can read the cards under CONTEXT but you cannot change, create or link cards.');
  else rules.push('- You cannot see or change any story cards.');
  if (!written) {
    rules.push('- You have NOT been given the written story. If asked to write or change story text, never put it in a card; say in "reply" that the writer must set Story to Can see and edit in Preferences → AI and open a section on the Story tab.');
  } else if (story.canChange(written)) rules.push(...story.EDIT_RULES);
  else rules.push('- You can read the STORY but you cannot change it. Never put story text in a card; if asked to write, give the text in "reply".');
  if (written && access.cards !== 'none') {
    rules.push(
      '- Base anything you write or suggest about the story on the cards under CONTEXT (names, looks, personalities, relationships, places) and do not contradict them.',
      '- When asked for help (ideas, plot, dialogue, consistency, feedback), answer in "reply", using those cards and the STORY.'
    );
  }
  if (story.hasPictures(written)) rules.push(...story.PICTURE_RULES);
  return `You are a story-writing assistant inside a worldbuilding app.
You can ONLY see what is given to you below.
Reply with a single JSON object and nothing else:
{"reply": "message to the writer", "actions": [${actions.length ? `\n    ${actions.join(',\n    ')}\n  ` : ''}]}
Rules:
${rules.join('\n')}`;
}

// How much story text is sent. Local models run with little room (see local-models.cjs).
const storyRoom = (settings) => (!settings || settings.aiProvider === 'local' ? 24000 : 200000);

function buildMessages(store, { projectId, contextIds, notes, instruction, history, summary, wearing, style }, access = accessOf(), written = null, room = storyRoom(), chatRoom = chats.memory().budget) {
  if (access.cards === 'none') contextIds = [];
  const project = projectId ? store.getProject(projectId) : null;
  const cats = store.listCategories(projectId);
  const parts = [];
  parts.push(project ? `PROJECT: ${project.name}${project.description ? ` - ${project.description}` : ''}` : 'SCOPE: Global Library');
  if (notes && notes.trim()) parts.push(`WRITER'S NOTES:\n${notes.trim()}`);
  // Connections are limited to ones between context cards, so no other names leak.
  if (access.cards !== 'none') {
    // With the story open, a card's pictures (labelled front, back…) get recited
    // into the writing, so they are only sent when the writer asks about them and
    // not for writing: "write a scene from the picture" means the section's one.
    const withPictures = !written || (/\b(pictures?|images?|photos?)\b/i.test(instruction) && !/\b(write|rewrite|continue|draft|story|scenes?|chapters?)\b/i.test(instruction));
    const card = (id) => {
      const json = cardJson(store, id, { contextIds });
      if (!withPictures) {
        delete json.images;
        for (const g of json.groups) g.description = scrub(g.description);
      }
      return JSON.stringify(json);
    };
    parts.push(
      'CONTEXT (the only cards you may see or change), as JSON:\n' +
        (contextIds.length ? contextIds.map(card).join('\n') : access.cards === 'edit' ? '(none: you may only create new cards)' : '(none)')
    );
  }
  const worn = pictures.wornBlock(store, contextIds, wearing);
  if (worn) parts.push(worn);
  if (written) parts.push(story.prompt(written, room));
  if (written && style) parts.push(styleBlock(style));
  if (access.cards === 'edit') {
  parts.push('CATEGORIES you may create cards in:\n' + cats.map((c) => `- ${c.id}: ${c.name}`).join('\n'));
  const contextCats = new Set(contextIds.map((id) => store.getEntry(id).category_id));
  const lines = [];
  for (const id of contextIds) lines.push(`card ${id}:\n${cardSchema(store.getEntry(id))}`);
  for (const c of cats) if (!contextCats.has(c.id) && (c.builtin === 1 || c.builtin === true)) lines.push(`new ${c.id} cards:\n${cardSchema({ template: store.resolveTemplate(c), details: [], sections: [] })}`);
  parts.push('FIELDS ([section key] Title: field key "Label" (kind)):\n' + lines.join('\n'));
  }
  if (summary?.trim()) parts.push(chats.summaryBlock(summary));
  if (access.cards === 'edit' && cardRequest({ instruction })) {
    parts.push(
      'THIS REQUEST IS ABOUT CARDS. Answer with card actions, never story text or new chapters.\n' +
        'A new character, place or thing is a "create" action with its category id (such as cat-characters). Never create someone who already has a card under CONTEXT: invent new ones. If the writer asks for several, put one "create" action for EACH of them in this reply (five asked means five actions), keeping each short.'
    );
  }
  if (isQuestion(instruction)) {
    parts.push('THIS IS A QUESTION, NOT A REQUEST TO WRITE. Answer it in "reply" in a few plain sentences, as an editor giving advice or facts about this story. Never answer with story text, and leave "actions" empty.');
  }
  const messages = [{ role: 'system', content: `${systemFor(access, written)}\n\n${parts.join('\n\n')}` }];
  messages.push(...chats.recent(history, chatRoom - (summary?.length || 0)).turns);
  messages.push({ role: 'user', content: instruction });
  return messages;
}

// A request to write the story gets a much smaller prompt: no card JSON, field
// lists or card actions, which is what muddles small models. The material comes
// first and the task last, where they pay most attention.
const CARD_WORDS = /\b(cards?|entry|entries|profile|summary|fields?|backstory|relationships?|link)\b/i;
const STORY_WORDS = /\b(write|writing|rewrite|continue|draft|scenes?|chapters?|paragraphs?|passage|dialogue|story|expand|revise|pictures?|happens next)\b/i;

// "Create five characters for this story" asks for cards, however much it says
// "story". Making words, then (nearby) a kind of card, with no word in between
// that means writing.
const MAKE = '(?:create|make|add|generate|invent|design|come up with|give me|i need|i want|list)';
const THINGS = '(?:characters?|people|npcs?|villains?|heroe?s?|places?|locations?|cit(?:y|ies)|towns?|creatures?|monsters?|items?|weapons?|artifacts?|factions?|guilds?|races?|species|spells?|vehicles?|ships?|cards?|entr(?:y|ies))';
const WRITING = /\b(write|rewrite|continue|draft|scenes?|chapters?|paragraphs?|passage|dialogue|lines?|sentences?|section)\b/i;
function cardRequest({ focus, instruction }) {
  if (focus === 'cards') return true;
  if (focus === 'story') return false;
  if (/\b(?:scene|story)? ?cards?\b/i.test(instruction) && new RegExp(`\\b${MAKE}\\b`, 'i').test(instruction)) return true;
  const asked = new RegExp(`\\b${MAKE}\\b([^.?!]{0,60}?)\\b${THINGS}\\b`, 'i').exec(instruction);
  return !!asked && !WRITING.test(asked[1]);
}

function storyFocus(request, written) {
  const { focus, instruction } = request;
  if (!story.canChange(written) || cardRequest(request)) return false;
  return focus === 'story' || (STORY_WORDS.test(instruction) && !CARD_WORDS.test(instruction));
}

function buildStoryMessages(store, { contextIds, notes, instruction, history, summary, wearing, style }, written, room, chatRoom = chats.memory().budget) {
  const rules = [
    ...story.EDIT_RULES.filter((r) => !/card/i.test(r)),
    ...(story.hasPictures(written) ? story.PICTURE_RULES : []),
    '- Use the names and facts under PEOPLE AND PLACES and do not contradict them.',
    '- If the writer only asks a question, put the full answer in "reply" with an empty "actions" list.',
    ...(summary?.trim() ? ['- Follow the writer\'s wishes listed under EARLIER IN THIS CHAT (voice, tense, style).'] : []),
  ];
  const system = `You are a novelist's writing assistant.
Reply with a single JSON object and nothing else:
{"reply": "one short sentence", "actions": [
    ${story.ACTIONS.join(',\n    ')}
  ]}
Rules:
${rules.join('\n')}`;
  const material = [
    contextIds.length && `PEOPLE AND PLACES (what they are like, not what is happening):\n${pictures.facts(store, contextIds, wearing, `${instruction} ${notes || ''}`)}`,
    pictures.wornBlock(store, contextIds, wearing),
    notes?.trim() && `WRITER'S NOTES:\n${notes.trim()}`,
    story.prompt(written, room),
    chats.summaryBlock(summary),
    style && styleBlock(style),
    `THE WRITER'S REQUEST (do this now):\n${instruction}`,
    'Write it as story: things happening, not a description of how people look.',
  ];
  // writing needs the room for the story, so less of the chat goes with it
  const earlier = chats.recent(history, Math.floor(chatRoom / 2)).turns;
  return [{ role: 'system', content: system }, ...earlier, { role: 'user', content: material.filter(Boolean).join('\n\n') }];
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
function validate(store, raw, contextIds, projectId, { access = accessOf(), written = null, storyOnly = false } = {}) {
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
  let actions = Array.isArray(parsed.actions) ? parsed.actions.filter(Boolean) : [];
  const add = (p) => proposals.push({ id: `p${proposals.length}`, ...p });
  const storyActions = actions.filter((a) => story.isStoryAction(a));
  actions = actions.filter((a) => !story.isStoryAction(a));
  if (storyActions.length) {
    const refs = new Map(); // new sections in this reply
    if (access.story !== 'edit' || !story.canChange(written)) rejected.push('Blocked: the AI is not allowed to change the story.');
    else for (const a of storyActions) story.check(a, written, add, rejected, refs);
  }
  if (storyOnly && actions.length) {
    rejected.push('Left out a card change while writing the story. Set Task to “Work on cards” if you wanted it.');
    actions = [];
  }
  if (access.cards !== 'edit' && actions.length) {
    rejected.push('Blocked: the AI is not allowed to change story cards.');
    actions = [];
  }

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

  // small models often give a category's name ("Characters") instead of its id
  const plain = (x) => String(x || '').toLowerCase().replace(/^cat-/, '').replace(/s\b/g, '').trim();
  const categoryFor = (x) => visibleCats.get(x) || (x ? [...visibleCats.values()].find((c) => [c.name, c.id, c.kind].some((v) => plain(v) === plain(x))) : undefined);
  // names are checked here, not sent to the model
  const taken = new Set(projectId ? store.listEntries({ projectId }).map((e) => e.name.trim().toLowerCase()) : []);

  for (const a of actions) {
    if (a.type !== 'create') continue;
    const cat = categoryFor(a.category);
    if (a.name && taken.has(String(a.name).trim().toLowerCase())) {
      rejected.push(`Skipped “${a.name}”: there is already a card with that name.`);
      continue;
    }
    taken.add(String(a.name).trim().toLowerCase());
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
  return { reply: String(parsed.reply || '').slice(0, 4000), proposals, rejected: [...new Set(rejected)] };
}

const PICTURE_CHAT = `You are a story writer's assistant, talking about the pictures on their story cards.
Answer in plain text. Describe frankly and in detail what the pictures actually show, and say so when you are unsure.
You cannot change any cards in this conversation.`;

// A plain conversation about the pictures of the context cards (up to 6).
// It proposes no changes. Returns null when those cards have no pictures.
async function pictureChat(store, settings, { contextIds, notes, instruction, history, summary, wearing }) {
  const shown = contextIds
    .flatMap((id) => {
      const entry = store.getEntry(id);
      // with an outfit tagged, show its pictures
      const tagged = entry.images.filter((image) => image.group_id && image.group_id === wearing?.[id]);
      return (tagged.length ? tagged : entry.images).map((image) => ({ entry, image }));
    })
    .slice(0, 6);
  if (!shown.length) return null;
  const listing = shown.map(({ entry, image }, n) => `Picture ${n + 1}: from the card “${entry.name}”${image.view_label ? `, ${image.view_label}` : ''}`);
  const cards = contextIds.map((id) => JSON.stringify(cardJson(store, id, { contextIds }))).join('\n');
  const messages = [{ role: 'system', content: `${PICTURE_CHAT}${notes?.trim() ? `\n\nWRITER'S NOTES:\n${notes.trim()}` : ''}\n\nTHE CARDS, for background:\n${cards}` }];
  if (summary?.trim()) messages[0].content += `\n\n${chats.summaryBlock(summary)}`;
  messages.push(...chats.recent(history, chats.memory(settings).budget - (summary?.length || 0)).turns);
  messages.push({ role: 'user', content: `${listing.join('\n')}\n\n${instruction}`, images: shown.map(({ image }) => store.imageForAi(image.id)) });
  const reply = await providers.chat(settings, messages, { json: false });
  const note = 'Picture chat is ticked, so nothing was written or changed. Untick it to write.';
  return { reply: String(reply || '').trim().slice(0, 8000), proposals: [], rejected: [], note };
}

async function ask(store, settings, request) {
  const { found, missing } = existing(store, request.contextIds);
  const result = await answer(store, settings, { ...request, contextIds: found });
  return missing.length ? { ...result, missing } : result;
}

// "Who is Kael?" is asking, not asking for writing: small models otherwise add
// a passage anyway. "Can you write…?" starts differently, so it still writes.
const isQuestion = (text) => /^\s*(who|what|where|when|why|how|which|is|are|was|were|does|do|did|has|have)\b[^]*\?\s*$/i.test(text);

async function answer(store, settings, request) {
  const access = accessOf(settings);
  const contextIds = access.cards === 'none' ? [] : request.contextIds;
  // ticked in the panel: this only ever chats, even with no pictures to show
  if (request.withPictures) {
    const none = 'There are no card pictures to look at. Add a card with pictures to Context, or untick “Only chat about card pictures”.';
    return (contextIds.length && (await pictureChat(store, settings, { ...request, contextIds }))) || { reply: none, proposals: [], rejected: [] };
  }
  // Neither a question nor a request for cards may write in the story.
  const cardsOnly = cardRequest(request);
  const reading = cardsOnly || isQuestion(request.instruction) ? { ...access, story: access.story === 'none' ? 'none' : 'read' } : access;
  // "write scenes 1, 2 and 3": a plan, then one request and one new section per scene
  if (!cardsOnly && !isQuestion(request.instruction) && request.projectId) {
    const known = access.cards === 'none' ? [] : [...new Set([...contextIds, ...taggedCards(store, (storyContext(store, request, access)?.sections || []).flatMap((s) => s.node.pictures || []))])];
    const done = await scenes.writeScenes(store, settings, { ...request, contextIds: known }, {
      access,
      found: known,
      cardFacts: (asked) => (known.length ? pictures.facts(store, known, request.wearing || {}, asked) : ''),
      style: store.getStyle(request.projectId),
      validate,
      storyContext,
    });
    if (done) return done;
  }
  let written = storyContext(store, request, reading);
  const notes = [];
  if (cardsOnly && access.cards !== 'edit') notes.push('To create or change cards, set Story cards to “Can see and edit” in Preferences → AI.');
  // Pictures not looked at yet are read first, the ones being edited before others.
  const unread = written ? [...written.sections].sort((a, b) => b.edit - a.edit).flatMap((s) => s.node.pictures || []).filter((p) => !p.seen) : [];
  if (unread.length) {
    try {
      const read = await pictures.look(store, settings, unread, contextIds);
      if (read) notes.push(`Read ${read} new picture${read === 1 ? '' : 's'}. Check what it saw under Pictures on the Story tab.`);
      if (unread.length > pictures.MAX_READ) notes.push(`${unread.length - pictures.MAX_READ} pictures are not read yet; ask again to read more.`);
    } catch (err) {
      notes.push(`The pictures could not be read: ${err.message}`);
    }
    written = storyContext(store, request, reading);
  }
  const style = request.projectId ? store.getStyle(request.projectId) : null;
  const room = storyRoom(settings);
  const storyOnly = storyFocus(request, written);
  const chatRoom = chats.memory(settings).budget;
  // Cards the writer tagged in the section's pictures are read like context cards (not editable), in the outfit they tagged
  const shown = (written?.sections || []).flatMap((s) => s.node.pictures || []);
  const known = access.cards === 'none' ? contextIds : [...new Set([...contextIds, ...taggedCards(store, shown)])];
  const asked = { ...request, contextIds: known, wearing: { ...tagWearing(shown), ...request.wearing }, style };
  const messages = storyOnly
    ? buildStoryMessages(store, asked, written, room, chatRoom)
    : buildMessages(store, asked, reading, written, room, chatRoom);
  const { dropped } = chats.recent(request.history, chatRoom - (request.summary?.length || 0));
  if (dropped) notes.push('This chat is too long for the model: the oldest messages were left out. Compact it or start a new one.');
  const raw = await providers.chat(settings, messages);
  const check = (reply) => validate(store, reply, contextIds, request.projectId, { access: reading, written, storyOnly });
  let result = check(raw);
  // an answer with no change in it, to a request for one: ask again, naming the form the change must take
  const wantsChange = !isQuestion(request.instruction) && !cardsOnly && /\b(make|change|rewrite|edit|replace|add|write|fix|insert|continue|expand|shorten|remove|delete|rework|revise|update|tweak|rephrase)\b/i.test(request.instruction);
  // (or a rewrite whose quoted passage was not in the story: ask again, telling it to copy the passage exactly)
  const badQuote = result.rejected.length > 0 && result.rejected.every((r) => /^Skipped a rewrite/.test(r));
  if (!result.proposals.length && (!result.rejected.length || badQuote) && wantsChange && written && story.canChange(written)) {
    const nudge = badQuote
      ? 'The passage you put in "find" is not in the story word for word. Reply with the JSON again and copy the passage to change exactly as it is written in the story, one paragraph or less, with the new passage in "text".'
      : 'You did not make the change. The writer wants it made now. Reply with the JSON again, this time with the change as an action: story_replace (copy the exact passage into "find" and put the new passage in "text"), or story_append to add to the end.';
    try {
      const second = check(await providers.chat(settings, [...messages, { role: 'assistant', content: String(raw || '') }, { role: 'user', content: nudge }]));
      if (second.proposals.length || (!badQuote && second.rejected.length)) result = second;
    } catch {
      /* the first answer stands */
    }
  }
  if (!result.proposals.length && !result.rejected.length && wantsChange) result.rejected.push('The AI did not suggest any change. Try again, or say which passage to change.');
  // asking a question never changes anything
  if (isQuestion(request.instruction)) result.proposals = [];
  for (const p of result.proposals.filter((x) => story.isStoryProposal(x))) p.value = await polish(settings, p.value, style);
  const cut = written ? story.trimmed(written, room) : [];
  if (cut.length) notes.push(`Too long to send in full, so the AI saw only part of: ${cut.join(', ')}.`);
  if (notes.length) result.note = notes.join(' ');
  return result;
}

// "Create a full story": chapters and scenes written one request at a time, as new sections.
const writeFullStory = (store, settings, request) => fullStory.writeFullStory(store, settings, request, { accessOf });

// The story parts the writer put in context, capped by the Story setting.
// With none chosen, the section they have open (nodeId) is used.
function storyContext(store, { projectId, storyParts, nodeId }, access) {
  if (access.story === 'none') return null;
  const parts = storyParts?.length ? storyParts : nodeId ? [{ id: nodeId, edit: true, only: true }] : [];
  const ctx = story.context(store, projectId, parts, access.story === 'edit');
  // who the writer tagged in each picture, as text for the AI
  for (const s of ctx?.sections || []) for (const p of s.node.pictures || []) p.tagText = tagLines(store, p).join('; ');
  return ctx;
}

const FILL_TEXT = `You fill in story cards in a worldbuilding app. This card has no pictures.
You are given ONE card as JSON, the list of its fields, and sometimes lines from the story that name it.
Fill in EMPTY fields with details that fit what is already written. Never change existing text. Keep each value short.
For choice fields use one of the listed options. For list fields give an array of short strings.
Reply with a single JSON object and nothing else:
{
  "reply": "one or two sentences on what you filled in",
  "card": {"summary": "<one line, only if empty now>", "fields": {"<section key>": {"<field key>": "<value>"}}, "groups": [{"id": "<group id>", "description": "<what this outfit/area/variant looks like>"}]}
}`;

// Sentences of the story that name the card.
function storyMentions(store, projectId, name) {
  if (!projectId) return '';
  const wanted = name.toLowerCase();
  return store
    .storyData(projectId)
    .nodes.flatMap((n) => (n.plain || '').split(/(?<=[.!?])\s+|\n+/))
    .filter((line) => line.toLowerCase().includes(wanted))
    .join(' ')
    .slice(0, 2000);
}

// Propose how to fill in a card: from its pictures, or, when it has none, from
// what is already written about it.
//   imageIds: which pictures (default: all of them, up to 6)
//   section: fill in only this section of the card
async function fillFromImages(store, settings, { projectId, entryId, imageIds, section, instruction }) {
  const access = accessOf(settings);
  if (access.cards !== 'edit') throw new Error('The AI is not allowed to change story cards (Preferences → AI).');
  const entry = store.getEntry(entryId);
  // One section is its own request, with its own message (see section-prompts.cjs).
  if (section && entry.template.sections.some((s) => s.key === section)) {
    return sections.fillSection(store, settings, { projectId, entryId, section }, { validate, parseReply, storyMentions, accessOf });
  }
  // The card's own fields come from its main pictures; outfit pictures belong to the outfits.
  const main = entry.images.filter((i) => !i.group_id);
  const pool = !imageIds && entry.template.groups && main.length ? main : entry.images;
  const images = pool.filter((i) => !imageIds || imageIds.includes(i.id)).slice(0, 6);
  const schema = cardSchema(entry)
    .split('\n')
    .filter((line) => !section || line.startsWith(`[${section}]`))
    .join('\n');
  if (!schema) throw new Error('That section has no fields for the AI to fill in.');
  const only = section ? `\nFill in ONLY the fields of section [${section}]. Leave out the summary, groups and everything else.` : '';
  const system = `${images.length ? `${FILL_SYSTEM}\n\nWHAT TO LOOK FOR:\n${lookFor(entry)}` : FILL_TEXT}\n\nCARD (category ${entry.category_name}):\n${JSON.stringify(cardJson(store, entryId, { contextIds: [] }))}\n\nFIELDS ([section key] Title: field key "Label" (kind)):\n${schema}`;

  let user;
  if (images.length) {
    const groupName = (i) => entry.groups.find((g) => g.id === i.group_id)?.name;
    const listing = images.map((i, n) => `Picture ${n + 1}: image id ${i.id}${groupName(i) ? `, ${entry.template.groups?.singular || 'group'} “${groupName(i)}” (group id ${i.group_id})` : ''}${i.view_label ? `, ${i.view_label}` : ''}${i.ai_description ? `. Described as: ${i.ai_description}` : ''}`);
    user = { content: `${listing.join('\n')}\n\n${instruction?.trim() || 'Fill in this card from the pictures.'}${only}`, images: images.map((i) => store.imageForAi(i.id)) };
  } else {
    const said = access.story === 'none' ? '' : storyMentions(store, projectId, entry.name);
    user = { content: `${said ? `FROM THE STORY:\n${said}\n\n` : ''}${instruction?.trim() || 'Fill in the empty fields of this card.'}${only}` };
  }

  const raw = await providers.chat(settings, [{ role: 'system', content: system }, { role: 'user', ...user }]);
  let parsed;
  try {
    parsed = parseReply(raw);
  } catch {
    return { reply: String(raw || '').slice(0, 2000), proposals: [], rejected: ['The AI reply was not valid JSON.'] };
  }
  const action = cardToAction(store, entryId, parsed.card || {});
  if (section) {
    action.changes = action.changes.filter((c) => c.section === section);
    action.groups = [];
    action.summary = undefined;
  }
  // without pictures there is nothing to correct existing text against
  if (!images.length) {
    const now = cardJson(store, entryId);
    action.changes = action.changes.filter((c) => !String(now.fields[c.section]?.[c.field] || '').length);
    if (now.summary) action.summary = undefined;
    action.groups = action.groups.filter((g) => !now.groups.find((x) => x.id === g.id)?.description);
  }
  const seen = images.length && !section && Array.isArray(parsed.images) ? parsed.images : [];
  const imageActions = seen.map((i) => ({ type: 'image', image: i.id, description: i.description, tags: i.tags }));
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
  // First, so that a passage that has since changed stops everything.
  const storyIds = story.apply(store, projectId, proposals.filter((x) => story.isStoryProposal(x) && selection[x.id]));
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
  return { created: Object.values(created), touched: [...new Set(touched)], story: storyIds };
}

module.exports = {
  ask, writeFullStory, stopFullStory: fullStory.stop, fillFromImages, proposalsFromJson, apply, selectAll, validate, buildMessages, buildStoryMessages, storyFocus, cardRequest, storyContext,
  memory: chats.memory, compact: chats.compact,
  readStoryPictures: pictures.readStoryPictures,
  describeCardPicture: pictures.describeCardPicture,
  describeOutfit: pictures.describeOutfit,
  writeFromPictures: async (store, settings, request) => {
    const { found, missing } = existing(store, request.contextIds);
    const result = await pictures.writeFromPictures(store, settings, { ...request, contextIds: found });
    return missing.length ? { ...result, missing } : result;
  },
  status: providers.status, download: localModels.download, cancelDownload: localModels.cancel, loadModel: localModels.load, jobs: localModels.jobList, scan: localModels.scan,
};
