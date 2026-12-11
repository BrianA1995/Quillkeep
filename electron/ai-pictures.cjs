// Story pictures and the AI. Small models get lost when given many pictures and
// a lot of text at once, so the work is split up: each picture is looked at on
// its own and what it shows is saved as a few sentences; writing then works from
// that numbered text, and "write from pictures" does one moment at a time.
const providers = require('./ai-providers.cjs');
const { cardJson } = require('./card-json.cjs');
const story = require('./ai-story.cjs');
const { PROSE_RULES, scrub, polish } = require('./ai-style.cjs');
const { activeSlots } = require('./outfit.cjs');
const { styleBlock } = require('./writing-style.cjs');
const { checked } = require('./ai-check.cjs');
const { taggedCards, tagWearing, tagLines } = require('./picture-tags.cjs');
const { momentsOf } = require('./moments.cjs');
const { short, plainReply, echoed } = require('./text.cjs');

const MAX_READ = 12; // pictures looked at, or written from, in one go

const LOOK = `You describe one picture for a novelist who will write a scene from it.
In 3 to 5 short sentences say: who is there (what they look like), what each one is doing, where it is, and the light and mood.
Describe only what is visible. Treat it as a real scene: never mention the picture, art style, lines or shapes.
Never say front, side, back, view or angle: just say what is there and what is happening.
Plain text, no headings, no lists.`;

// Pictures on a character card: the person or the outfit, never the picture's setting.
// Small models narrate a scene unless the answer is made a plain list.
const LOOK_PERSON = `You write the appearance entry of a character card from one picture.
Reply with ONE line of comma-separated features of the person: age, build, skin, face, eyes, hair (length, colour, style), then what they wear.
Example: young woman, slim, fair skin, waist-length wavy auburn hair, fitted pale grey turtleneck, flared black skirt, dark sneakers.
Never write a sentence about what she is doing, how she stands, the light, the mood, the setting or the picture itself.
Even if the picture is from behind or the side, describe the person and never mention the view, a turned back or an angle.`;

const LOOK_OUTFIT = `You write the outfit entry of a character card from one picture.
Reply with ONE line of comma-separated items, only what is worn or styled: each piece of clothing (colour, material, cut, length), shoes, hair style and colour, makeup, jewellery, accessories, anything carried.
Example: fitted pale grey turtleneck, flared black skirt ending above the knee, dark sneakers with white soles, long wavy auburn hair worn loose.
Do not describe the person (no "a young woman"), her pose, what she is doing, the light, the mood, the background or the picture itself.
If the picture is from behind or the side, list the same items and never mention the view, a turned back or an angle. If something is hidden, leave it out.`;

// Anything that still reads like a scene (pose, light, mood, setting) is dropped.
const COLOURS = 'teal|blue|green|grey|gray|brown|pink|yellow|purple|red|orange|cream|tan|beige|silver|gold|violet|lilac|coloured|colored';
const SCENE_WORDS = new RegExp(`\\b(stands?|standing|walks?|gazes?|looks? (?:at|away|out)|turned|facing|posed?|air|light(?!\\s+(?:${COLOURS}))|glow\\w*|shadows?|silhouette|background|backdrop|mood|atmosphere|intimate|alone|rests?|sides?|view|angle)\\b`, 'i');
// the words that are never about clothes, for when the stricter list would leave nothing
const STRONG_SCENE_WORDS = /\b(silhouette|glow\w*|shadows?|background|backdrop|behind the|mood|atmosphere|view|angle|stands?|standing)\b/i;
const without = (clean, words) =>
  clean
    .split(/(?<=[.!?])\s+/)
    .map((s) => (s.split(',').length > 2 ? s.split(',').filter((item) => !words.test(item)).join(',') : words.test(s) ? '' : s))
    .filter((s) => s.trim())
    .join(' ')
    .trim();
const outfitOnly = (text) => {
  const clean = scrub(text);
  return without(clean, SCENE_WORDS) || without(clean, STRONG_SCENE_WORDS) || clean;
};

const WRITE = `You are a novelist's writing assistant. Reply with story prose only: no headings, no notes, no list, no mention of pictures.
Use the names and facts given and never contradict them. When the writer says what happens in a moment, that is what happens: follow it exactly and do not change or skip it. Match the tense, point of view and tone of the story so far.
Write in plain, concrete language, in short paragraphs.
HOW TO USE A DESCRIPTION OF A PICTURE: it only tells you the situation at one instant: who is there, where, and roughly what is going on. It is NOT the text to write.
Never retell it, never go through its details one by one, and never reword it. Write the STORY around it: what the characters want, what they say out loud, what they do, think and notice, what just happened to lead here, and what it sets in motion.
Invent dialogue, actions, reactions and small events that fit the characters and the story so far. Most of what you write must be new things the description does not say. Use at most one or two of its details, in passing.
${PROSE_RULES.join('\n')}`;

const MERGE = `You are given several notes about ONE single moment, seen by different people.
Combine them into one short paragraph saying who is there, what is happening, where, and the mood.
Say each thing once. Never mention notes, pictures, views, angles, front, side or back. Plain text only.`;

// The outfit (or area, variant…) the writer tagged for each card, as lines.
// wearing: card id -> image group id.
function wornLines(store, contextIds, wearing) {
  return contextIds
    .map((id) => {
      const entry = wearing?.[id] && store.getEntry(id);
      const group = entry && entry.groups.find((g) => g.id === wearing[id]);
      if (!group) return null;
      // with no description of its own, one picture's description stands in
      const pictured = entry.images.find((i) => i.group_id === group.id && i.ai_description)?.ai_description;
      const about = [scrub(group.description || short(pictured, 300)), group.usage && `used: ${group.usage}`].filter(Boolean).join('; ');
      return `- ${entry.name}: ${(entry.template.groups?.singular || 'Outfit').toLowerCase()} “${group.name}”${about ? `: ${short(about, 400)}` : ''}`;
    })
    .filter(Boolean)
    .join('\n');
}

const wornBlock = (store, contextIds, wearing) => {
  const lines = wornLines(store, contextIds, wearing);
  return lines ? `TAGGED BY THE WRITER (use exactly these now, not their other outfits or versions):\n${lines}` : '';
};

// The context cards as a few plain lines each: much easier on a small model than
// their full JSON. Only links between the context cards are included.
// asked: the writer's words. An outfit is only described when they tag or name
// it, because small models otherwise dress people in all of them at once.
function facts(store, contextIds, wearing = {}, asked = '') {
  const said = String(asked).toLowerCase();
  return contextIds
    .map((id) => {
      const card = cardJson(store, id, { contextIds });
      const details = Object.values(card.fields)
        .flatMap((section) => Object.entries(section))
        .map(([key, value]) => [key, Array.isArray(value) ? value.join(', ') : value])
        .filter(([, value]) => value)
        .map(([key, value]) => `${key.startsWith('custom-') ? 'note' : key}: ${short(value, 200)}`);
      // a tagged outfit is listed on its own (see wornBlock)
      const tagged = card.groups.some((g) => g.id === wearing[id]);
      const worn = tagged ? [] : card.groups.filter((g) => g.description && said.includes(g.name.toLowerCase())).map((g) => `${g.name}: ${short(scrub(g.description), 120)}`);
      const links = card.links.map((l) => `${l.role || 'connected to'} ${l.name}`);
      return `- ${card.name} (${card.category}): ${short(scrub([card.summary, ...details, ...worn, ...links].filter(Boolean).join('; ')), 900)}`;
    })
    .join('\n');
}

// Who might be in a picture, so the description can use their names.
function lookalikes(store, contextIds) {
  return contextIds
    .map((id) => {
      const card = cardJson(store, id, { contextIds });
      const looks = Object.values(card.fields.appearance || {}).flat().filter(Boolean).join(', ');
      return `- ${card.name}: ${short([card.summary, looks].filter(Boolean).join('; '), 200)}`;
    })
    .join('\n');
}

// Look at the pictures that have no description yet (all of them with redo),
// one request each, and save what was seen. Returns how many were read.
async function look(store, settings, pictures, contextIds, { redo = false } = {}) {
  const known = contextIds.length ? lookalikes(store, contextIds) : '';
  let read = 0;
  for (const picture of pictures.filter((p) => redo || !p.seen).slice(0, MAX_READ)) {
    const tagged = tagLines(store, picture);
    const ask = [
      tagged.length && `The writer says these are in this picture, so use their names: ${tagged.join('; ')}.${tagged.some((l) => /wearing, in full/.test(l)) ? ' What the writer says they wear is true even where the picture is cut off or hidden (a dress that runs below the edge is still a dress, not a top): describe the clothes as the writer says, and add only what you can really see, such as colour and fit.' : ''}`,
      picture.note && `The writer's note about this picture. It says what is happening, so treat it as true and describe the picture to fit it: ${picture.note}`,
      known && `People and places the story knows (use a name only if the note says it or it clearly matches):\n${known}`,
      'Describe this picture.',
    ];
    const raw = await providers.chat(
      settings,
      [{ role: 'system', content: LOOK }, { role: 'user', content: ask.filter(Boolean).join('\n\n'), images: [store.storyImageForAi(picture.id)] }],
      { json: false }
    );
    const seen = plainReply(raw);
    if (!seen) continue;
    store.updateStoryImage(picture.id, { seen });
    read += 1;
  }
  return read;
}

const allowedCards = (settings, contextIds) => ((settings.aiCards || 'edit') === 'none' ? [] : contextIds || []);

function sectionOf(store, projectId, nodeId) {
  const nodes = store.storyData(projectId).nodes;
  const order = story.outline(nodes);
  const at = order.findIndex((x) => x.node.id === nodeId);
  if (at < 0) throw new Error('Open a section on the Story tab first.');
  return { order, at, node: order[at].node, trail: order[at].trail };
}

// The "Read pictures" button: describe one section's pictures.
async function readStoryPictures(store, settings, { projectId, nodeId, imageIds, contextIds, redo }) {
  if ((settings.aiStory || 'none') === 'none') throw new Error('The AI is not allowed to see the story (Preferences → AI).');
  const { node } = sectionOf(store, projectId, nodeId);
  const pictures = node.pictures.filter((p) => !imageIds || imageIds.includes(p.id));
  if (!pictures.length) throw new Error('Add a picture to this section first.');
  return { read: await look(store, settings, pictures, allowedCards(settings, contextIds), { redo }) };
}

// Which instructions describe a card picture: characters get the outfit or the
// person only; places and other things keep the whole scene.
const lookPrompt = (entry, group) => (entry.category_kind !== 'characters' ? LOOK : group ? LOOK_OUTFIT : LOOK_PERSON);

// An outfit's pieces (top, bottom, shoes, makeup…), filled in from its pictures.
// Pieces already written are kept; only the empty ones are filled.
const PARTS_ASK = `You fill in the OUTFIT form of a character card from pictures of one outfit.
Reply with a single JSON object and nothing else. Every value is a short phrase (colour, material, cut), never a sentence:
{"onePiece": <true if the outfit is a single garment such as a dress, leotard or jumpsuit, else false>, "top": "", "bottom": "", "piece": "<the dress, leotard or jumpsuit, only if onePiece>", "outerwear": "", "shoes": "", "hair": "<length, colour, style>", "makeup": "", "jewellery": "", "accessories": ""}
Leave a value "" when it is not visible or the outfit has none. If onePiece is true leave top and bottom "".
Describe only what is worn or styled. Never the person's pose, expression, the light, the background or the picture itself, and never mention a view, front, back or side.`;

async function describeParts(store, settings, entry, group, shown, overwrite) {
  const have = group.parts;
  if (!overwrite && have.onePiece !== undefined && activeSlots(have).every((s) => have[s.key])) return { skipped: true, description: group.description };
  const ask = [
    `These pictures are of the outfit “${group.name}” on the card “${entry.name}”. They show the same outfit from different angles.`,
    shown.some((i) => i.ai_description) && `Notes on them: ${shown.map((i) => scrub(i.ai_description)).filter(Boolean).join(' | ')}`,
    'Fill in the outfit form.',
  ];
  const raw = plainReply(
    await providers.chat(settings, [{ role: 'system', content: PARTS_ASK }, { role: 'user', content: ask.filter(Boolean).join('\n'), images: shown.map((i) => store.imageForAi(i.id)) }])
  );
  let said;
  try {
    said = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1));
  } catch {
    throw new Error('The AI did not answer in the outfit form. Try again.');
  }
  const next = {};
  if (have.onePiece === undefined || overwrite) next.onePiece = !!said.onePiece;
  const onePiece = next.onePiece ?? have.onePiece;
  for (const s of activeSlots({ onePiece })) {
    if (have[s.key] && !overwrite) continue;
    const value = typeof said[s.key] === 'string' ? outfitOnly(said[s.key]) : '';
    if (value) next[s.key] = value;
  }
  const saved = store.updateGroup(group.id, { parts: next });
  return { parts: saved.parts, description: saved.description };
}

// "Fill all outfits": the outfit's own description, written from its pictures.
async function describeOutfit(store, settings, { entryId, groupId, overwrite = false }) {
  if ((settings.aiCards || 'edit') !== 'edit') throw new Error('The AI is not allowed to change story cards (Preferences → AI).');
  const entry = store.getEntry(entryId);
  const group = entry.groups.find((g) => g.id === groupId);
  if (!group) throw new Error('That outfit is no longer on this card.');
  const shown = entry.images.filter((i) => i.group_id === groupId).slice(0, 4);
  if (!shown.length) return { description: '', skipped: true };
  if (entry.template.groups?.parts) return describeParts(store, settings, entry, group, shown, overwrite);
  if (group.description && !overwrite) return { description: group.description, skipped: true };
  const noun = (entry.template.groups?.singular || 'Outfit').toLowerCase();
  const ask = [
    `These pictures are of the ${noun} “${group.name}” on the card “${entry.name}”. They show the same ${noun} from different angles.`,
    shown.some((i) => i.ai_description) && `Notes on them: ${shown.map((i) => scrub(i.ai_description)).filter(Boolean).join(' | ')}`,
    `Describe the ${noun} once, as a whole.`,
  ];
  const system = entry.category_kind === 'characters' ? LOOK_OUTFIT : LOOK;
  const raw = await providers.chat(
    settings,
    [{ role: 'system', content: system }, { role: 'user', content: ask.filter(Boolean).join('\n'), images: shown.map((i) => store.imageForAi(i.id)) }],
    { json: false }
  );
  const description = (entry.category_kind === 'characters' ? outfitOnly(plainReply(raw)) : scrub(plainReply(raw))).slice(0, 1000);
  if (!description) throw new Error('The AI sent no description. Try again.');
  store.updateGroup(groupId, { description });
  return { description };
}

// The "Fill with AI" button on one card picture: describe it and save that.
async function describeCardPicture(store, settings, { entryId, imageId }) {
  if ((settings.aiCards || 'edit') !== 'edit') throw new Error('The AI is not allowed to change story cards (Preferences → AI).');
  const entry = store.getEntry(entryId);
  const image = entry.images.find((i) => i.id === imageId);
  if (!image) throw new Error('That picture is no longer on this card.');
  const group = entry.groups.find((g) => g.id === image.group_id);
  const ask = [
    `This picture is from the card “${entry.name}” (${entry.category_name}).`,
    group && `It shows the ${(entry.template.groups?.singular || 'set').toLowerCase()} “${group.name}”.`,
    image.caption && `The writer's note about this picture: ${image.caption}`,
    'Describe this picture.',
  ];
  const raw = await providers.chat(
    settings,
    [{ role: 'system', content: lookPrompt(entry, group) }, { role: 'user', content: ask.filter(Boolean).join('\n'), images: [store.imageForAi(imageId)] }],
    { json: false }
  );
  const plain = plainReply(raw);
  const description = (entry.category_kind === 'characters' ? outfitOnly(plain) : plain).slice(0, 2000);
  if (!description) throw new Error('The AI sent no description. Try again.');
  let tags = [];
  try {
    tags = JSON.parse(image.ai_tags || '[]');
  } catch {
    /* keep none */
  }
  store.describeImage(imageId, { description, tags, model: providers.visionFor(settings) || null });
  return { description };
}

// The writer's own words are what happens; what the picture was read to show only adds to them.
const momentText = (p) =>
  [
    p.note && `WHAT HAPPENS (the writer's words: follow them exactly, they beat the picture): ${p.note}`,
    p.tagText && `WHO AND WHAT IS IN IT (tagged by the writer, so use exactly these): ${p.tagText}`,
    p.seen && `${p.note ? 'The picture also shows (setting and looks only, to draw on; never contradict the writer, never retell it)' : 'What the picture shows (the situation, to draw on; do not retell it)'}: ${scrub(p.seen)}`,
  ]
    .filter(Boolean)
    .join('\n');

// Write a section from its pictures, to be added to its end once approved.
async function writeFromPictures(store, settings, { projectId, nodeId, contextIds, notes, instruction, wearing: chosen }) {
  if (settings.aiStory !== 'edit') throw new Error('The AI is not allowed to change the story (Preferences → AI).');
  let cards = allowedCards(settings, contextIds);
  let wearing = chosen;
  const style = store.getStyle(projectId);
  let section = sectionOf(store, projectId, nodeId);
  if (!section.node.pictures.length) throw new Error('Add a picture to this section first.');
  await look(store, settings, section.node.pictures, cards);
  section = sectionOf(store, projectId, nodeId);
  const { node, order, at, trail } = section;
  // the cards and outfits the writer tagged in these pictures
  if ((settings.aiCards || 'edit') !== 'none') cards = [...new Set([...cards, ...taggedCards(store, node.pictures)])];
  wearing = { ...tagWearing(node.pictures), ...wearing };
  for (const p of node.pictures) p.tagText = tagLines(store, p).join('; ');
  const pictures = node.pictures.slice(0, MAX_READ).filter(momentText);
  if (!pictures.length) throw new Error('The AI could not tell what the pictures show. Add a note under each one.');

  const before = order.slice(0, at).reverse().find((x) => x.node.plain?.trim());
  const common = [
    cards.length && `PEOPLE AND PLACES (what they are like, not what is happening):\n${facts(store, cards, wearing, [instruction, notes, ...node.pictures.map((p) => p.note)].join(' '))}`,
    wornBlock(store, cards, wearing),
    notes?.trim() && `WRITER'S NOTES:\n${notes.trim()}`,
    styleBlock(style),
    `SECTION BEING WRITTEN: ${trail.map((n) => n.title).join(' › ')}`,
    before && `HOW THE PREVIOUS SECTION ENDED:\n${before.node.plain.slice(-1200)}`,
  ].filter(Boolean);
  const extra = instruction?.trim() ? `The writer also asks: ${instruction.trim()}` : '';

  const written = [];
  // One model for everything gets each moment twice over: the words about it and
  // the picture. A separate writing model gets the words only.
  const wordsOnly = providers.separateVision(settings);
  const send = async (parts, shown, source = '', rules = '') => {
    const soFar = [node.plain?.trim(), ...written].filter(Boolean).join('\n\n');
    const attached = `The attached picture${shown.length > 1 ? 's show' : ' shows'} this moment. Use what you see together with the words about it; where they differ, the writer is right.`;
    const user = [...common, soFar && `THE STORY SO FAR (end):\n${soFar.slice(-3000)}`, !wordsOnly && attached, ...parts, extra].filter(Boolean).join('\n\n');
    const images = wordsOnly ? [] : shown.map((p) => store.storyImageForAi(p.id));
    const ask = async (more = '') =>
      plainReply(await providers.chat(settings, [{ role: 'system', content: WRITE }, { role: 'user', content: more ? `${user}\n\n${more}` : user, images }], { json: false }));
    // the writer's own words about the moment are checked against what was written; once more if they are broken
    let text = rules ? await checked(settings, { rules: `${common.join('\n')}\n${rules}`, write: ask }) : await ask();
    // a retelling of the description is not a story: one more go, told what was wrong
    if (source && echoed(text, source) > 0.2) {
      const again = await ask('YOUR LAST ATTEMPT JUST REWORDED THE DESCRIPTION. Do not do that. Write what happens in this moment as a story: what the characters say and do, what they feel, and what comes of it. New dialogue and action, not the details listed above.');
      if (again && echoed(again, source) < echoed(text, source)) text = again;
    }
    // models often start by repeating the last paragraph they were shown
    const last = soFar.split(/\n+/).pop();
    if (last.length > 15 && text.startsWith(last)) text = text.slice(last.length).trim();
    if (text) written.push(text);
  };

  const moments = momentsOf(pictures);
  for (let i = 0; i < moments.length; i++) {
    const group = moments[i];
    if (group.length > 1) {
      // The writing step never sees separate views: they are merged first.
      const notes = group.map(momentText).join('\n\n');
      const merged = plainReply(await providers.chat(settings, [{ role: 'system', content: MERGE }, { role: 'user', content: notes }], { json: false }));
      const said = group.map((p) => p.note).filter(Boolean).join('; ');
      await send([
        `WRITE THIS MOMENT NOW${moments.length > 1 ? ` (${i + 1} of ${moments.length})` : ''}:\n${[said && `WHAT HAPPENS (the writer's words: follow them exactly, they beat the picture): ${said}`, scrub(merged) || notes].filter(Boolean).join('\n')}`,
        i + 1 < moments.length && `What comes after, which you must NOT write yet: ${short(moments[i + 1][0].note || scrub(moments[i + 1][0].seen), 160)}`,
        'Write it as one story scene with the characters speaking and acting, not as a description of the picture.',
      ], group.slice(0, 4), `${notes} ${merged}`, said || notes);
      continue;
    }
    const next = moments[i + 1]?.[0];
    await send([
      `WRITE THIS MOMENT NOW (${i + 1} of ${moments.length}):\n${momentText(group[0])}`,
      next && `What comes after, which you must NOT write yet: ${short(next.note || scrub(next.seen), 160)}`,
      `Write this moment as a story scene in about 100 to 220 words${i ? ', following straight on from the story so far' : ''}: have the characters speak and act, show what they want and feel, and move the story forward. Do not describe the picture. Stop when this moment is over. Leave earlier places and objects behind unless this moment shows them.`,
    ], [group[0]], [group[0].seen, group[0].note].filter(Boolean).join(' '), [group[0].note, group[0].tagText].filter(Boolean).join('; '));
  }
  if (!written.length) throw new Error('The AI sent no story text. Try again.');
  for (let i = 0; i < written.length; i++) written[i] = await polish(settings, written[i], style);

  const left = node.pictures.length - Math.min(node.pictures.length, MAX_READ);
  return {
    reply: `Wrote ${moments.length} moment${moments.length === 1 ? '' : 's'} from ${pictures.length} picture${pictures.length === 1 ? '' : 's'}, in picture order.`,
    proposals: [{ id: 'p0', type: 'story_append', nodeId: node.id, title: node.title, value: written.join('\n\n') }],
    rejected: [],
    note: left ? `Only the first ${MAX_READ} pictures were used.` : undefined,
  };
}

module.exports = { MAX_READ, momentText, facts, wornBlock, look, readStoryPictures, describeCardPicture, describeOutfit, writeFromPictures };
