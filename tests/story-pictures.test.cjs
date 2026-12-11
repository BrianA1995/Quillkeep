// Pictures on story sections, and how they reach the AI.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Library } = require('../electron/library.cjs');
const { createStore } = require('../electron/store.cjs');
const providers = require('../electron/ai-providers.cjs');
const ai = require('../electron/ai.cjs');

const tools = { makeThumbnail: () => ({ width: 1, height: 1, data: Buffer.from('t'), ext: '.jpg' }) };

async function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'story-pics-'));
  const lib = await Library.open(dir, tools);
  const s = createStore(() => lib);
  const p = s.createProject({ name: 'Saga', preset: 'fantasy' });
  const node = s.createStoryNode({ projectId: p.id, title: 'Chapter 1' });
  const file = (name) => {
    const full = path.join(dir, name);
    fs.writeFileSync(full, `picture ${name}`);
    return full;
  };
  const section = () => s.storyData(p.id).nodes.find((n) => n.id === node.id);
  return { lib, s, p, node, file, section };
}

// Stands in for the model: remembers what it was asked.
function model(t, answer) {
  const asked = [];
  const real = providers.chat;
  providers.chat = async (_settings, messages) => {
    // the second look at the text (ai-check) is not one of the requests these tests count
    if (/You check a piece of story text/.test(messages[0].content)) return String(model.judge ? model.judge(messages) : 'NONE');
    asked.push(messages);
    return answer(messages, asked.length);
  };
  t.after(() => {
    providers.chat = real;
  });
  return asked;
}

const settings = { aiProvider: 'local', aiStory: 'edit', aiCards: 'edit' };
// Filler words, different for each n, so a made-up scene is long enough and does not repeat another.
const fill = (n, size = 100) => Array.from({ length: size }, (_, i) => `${String.fromCharCode(97 + ((n * 5 + i * 3) % 26))}${String.fromCharCode(97 + ((n + i * 7) % 26))}z`).join(' ');
const looking = (messages) => !!messages.at(-1).images;
const user = (messages) => messages.at(-1).content;

test('story pictures keep their order and shared files survive', async () => {
  const { lib, s, p, node, file, section } = await setup();
  s.addStoryImages(node.id, [file('10.png'), file('2.png'), file('1.png')]);
  assert.deepStrictEqual(section().pictures.map((x) => x.original_name), ['1.png', '2.png', '10.png']);
  const ids = section().pictures.map((x) => x.id);
  s.reorderStoryImages(node.id, [ids[2], ids[0], ids[1]]);
  assert.deepStrictEqual(section().pictures.map((x) => x.original_name), ['10.png', '1.png', '2.png']);

  // the same file on a card: removing the card picture must not delete it
  const card = s.createEntry({ projectId: p.id, categoryId: 'cat-characters', name: 'Kael' });
  const [imageId] = s.importImages(card.id, [file('1.png')]).ids;
  const stored = lib.abs(s.getImage(imageId).file_path);
  s.deleteImage(imageId);
  assert.ok(fs.existsSync(stored));
  // removing the section takes the files with it
  s.deleteStoryNode(node.id);
  assert.ok(!fs.existsSync(stored));
  lib.close();
});

test('a writing request gets read pictures as a numbered storyboard in a small prompt', async (t) => {
  const { lib, s, p, node, file, section } = await setup();
  s.addStoryImages(node.id, [file('1.png'), file('2.png')]);
  s.updateStoryImage(section().pictures[0].id, { note: 'Kael finds the key' });
  const asked = model(t, (m, n) => (looking(m) ? `Seen thing ${n}.` : JSON.stringify({ reply: 'Done', actions: [{ type: 'story_append', text: 'He ran.' }, { type: 'create', category: 'cat-scenes', name: 'Scene' }] })));
  const res = await ai.ask(s, settings, { projectId: p.id, contextIds: [], nodeId: node.id, instruction: 'Write the next scene' });
  // one request per picture, then the writing without any pictures
  assert.deepStrictEqual(asked.map(looking), [true, true, false]);
  assert.strictEqual(asked[0][1].images.length, 1);
  assert.deepStrictEqual(section().pictures.map((x) => x.seen), ['Seen thing 1.', 'Seen thing 2.']);
  const text = user(asked[2]);
  assert.match(text, /moments in story order\nMoment 1: WRITER SAYS \(this is what happens; follow it exactly\): Kael finds the key \| seen: Seen thing 1\.\nMoment 2: seen: Seen thing 2\./);
  assert.match(text, /\(do this now\):\nWrite the next scene\n/);
  assert.ok(!asked[2][0].content.includes('"type": "create"'));
  assert.deepStrictEqual(res.proposals.map((x) => x.type), ['story_append']);
  assert.match(res.note, /Read 2 new pictures/);

  // views of one moment are said to be so, and pictures are not read twice
  s.setPictureMode(node.id, 'views');
  await ai.ask(s, settings, { projectId: p.id, contextIds: [], nodeId: node.id, instruction: 'Write it' });
  assert.strictEqual(asked.length, 4);
  assert.match(user(asked[3]), /\(details of ONE single moment\):\n- WRITER SAYS \(this is what happens; follow it exactly\): Kael finds the key/);
  assert.ok(!/view/i.test(user(asked[3])));
  lib.close();
});

test('card requests keep the full prompt', () => {
  const written = { top: false, sections: [{ edit: true }] };
  const focus = (instruction, extra) => ai.storyFocus({ instruction, ...extra }, written);
  assert.ok(focus('Continue the chapter'));
  assert.ok(!focus('Create a scene card'));
  assert.ok(!focus('Create a grumpy dwarf named Borin'));
  assert.ok(!focus('Continue the chapter', { focus: 'cards' }));
  assert.ok(focus('He opens the door', { focus: 'story' }));
});

test('writing from pictures goes one moment at a time, or once for views', async (t) => {
  const { lib, s, p, node, file, section } = await setup();
  s.addStoryImages(node.id, [file('1.png'), file('2.png'), file('3.png')]);
  section().pictures.forEach((x, i) => s.updateStoryImage(x.id, { seen: `Event ${i + 1}.` }));
  let part = 0;
  const asked = model(t, () => `Paragraph ${++part}.`);
  const res = await ai.writeFromPictures(s, settings, { projectId: p.id, nodeId: node.id, contextIds: [] });
  assert.strictEqual(asked.length, 3);
  assert.match(user(asked[0]), /\(1 of 3\):\nWhat the picture shows \(the situation, to draw on; do not retell it\): Event 1\.\n\nWhat comes after, which you must NOT write yet: Event 2\./);
  assert.ok(!user(asked[0]).includes('Event 3'));
  assert.match(user(asked[2]), /THE STORY SO FAR \(end\):\nParagraph 1\.\n\nParagraph 2\./);
  assert.strictEqual(res.proposals[0].value, 'Paragraph 1.\n\nParagraph 2.\n\nParagraph 3.');
  ai.apply(s, p.id, res.proposals, { p0: true });
  assert.strictEqual(section().plain, 'Paragraph 1.\nParagraph 2.\nParagraph 3.');

  s.setPictureMode(node.id, 'views');
  await ai.writeFromPictures(s, settings, { projectId: p.id, nodeId: node.id, contextIds: [] });
  // one request merges the views, so the writing step sees a single moment
  assert.strictEqual(asked.length, 5);
  assert.match(asked[3][0].content, /ONE single moment/);
  assert.match(user(asked[4]), /WRITE THIS MOMENT NOW:\nParagraph 4\./);
  assert.ok(!/View \d/.test(user(asked[4])));
  await assert.rejects(ai.writeFromPictures(s, { ...settings, aiStory: 'read' }, { projectId: p.id, nodeId: node.id }), /not allowed/);
  lib.close();
});

test('card pictures can be described, and a card or section can be filled without pictures', async (t) => {
  const os = require('os');
  const path = require('path');
  const fs = require('fs');
  const { Library } = require('../electron/library.cjs');
  const { createStore } = require('../electron/store.cjs');
  const ai = require('../electron/ai.cjs');
  const providers = require('../electron/ai-providers.cjs');
  const lib = await Library.open(fs.mkdtempSync(path.join(os.tmpdir(), 'fill-')), { makeThumbnail: () => null });
  const s = createStore(() => lib);
  const p = s.createProject({ name: 'P', preset: 'fantasy' });
  const kael = s.createEntry({ projectId: p.id, categoryId: 'cat-characters', name: 'Kael' });
  const node = s.createStoryNode({ projectId: p.id, title: 'One' });
  s.updateStoryNode(node.id, { content: '<p>Kael ground the flour. Nobody else came.</p>' });
  const real = providers.chat;
  t.after(() => {
    providers.chat = real;
    lib.close();
  });
  let sent;
  providers.chat = async (_settings, messages) => {
    sent = messages;
    return JSON.stringify({ reply: 'ok', card: { summary: 'A miller', fields: { basics: { full_name: 'Kael Reed' }, appearance: { height: 'Tall' } } } });
  };
  const settings = { aiCards: 'edit', aiStory: 'read' };
  const whole = await ai.fillFromImages(s, settings, { projectId: p.id, entryId: kael.id });
  assert.ok(sent[1].content.includes('Kael ground the flour') && !sent[1].content.includes('Nobody'));
  assert.ok(!sent[1].images && whole.proposals[0].changes.length >= 1);
  const one = await ai.fillFromImages(s, settings, { projectId: p.id, entryId: kael.id, section: 'basics' });
  assert.deepStrictEqual(one.proposals[0].changes.map((c) => c.section), ['basics']);
  assert.ok(!one.proposals[0].summary && !sent[0].content.includes('[appearance]'));
  await assert.rejects(ai.describeCardPicture(s, { aiCards: 'read' }, { entryId: kael.id, imageId: 'x' }), /not allowed/);
});

test('character pictures are described as the person or the outfit only, and outfits get their own description', async (t) => {
  const { lib, s, p, file } = await setup();
  const kael = s.createEntry({ projectId: p.id, categoryId: 'cat-characters', name: 'Kael' });
  const main = s.importImages(kael.id, [file('a.png')]).ids[0];
  const outfit = s.createGroup(kael.id, 'Scout Leathers');
  const worn = s.importImages(kael.id, [file('b.png'), file('c.png')], outfit.id).ids;
  const asked = model(t, (m) => (/OUTFIT form/.test(m[0].content) ? '{"onePiece": false, "top": "leather jerkin", "shoes": "tall boots"}' : 'Brown leather jerkin, tall boots.'));
  t.after(() => lib.close());
  const settings = { aiCards: 'edit' };

  await ai.describeCardPicture(s, settings, { entryId: kael.id, imageId: main });
  assert.match(asked[0][0].content, /appearance entry/);
  await ai.describeCardPicture(s, settings, { entryId: kael.id, imageId: worn[0] });
  assert.match(asked[1][0].content, /outfit entry/);
  assert.match(asked[1][0].content, /Do not describe the person/);

  const done = await ai.describeOutfit(s, settings, { entryId: kael.id, groupId: outfit.id });
  assert.strictEqual(asked[2][1].images.length, 2);
  assert.strictEqual(s.getEntry(kael.id).groups[0].description, done.description);
  assert.match(done.description, /Top: leather jerkin; Shoes: tall boots/);
  // a second go only fills pieces that are still empty
  await ai.describeOutfit(s, settings, { entryId: kael.id, groupId: outfit.id });
  assert.match(s.getEntry(kael.id).groups[0].description, /Top: leather jerkin/);
  await assert.rejects(ai.describeOutfit(s, { aiCards: 'read' }, { entryId: kael.id, groupId: outfit.id }), /not allowed/);
});

test('filling a card from pictures uses its main pictures, not its outfits', async (t) => {
  const { lib, s, p, file } = await setup();
  const kael = s.createEntry({ projectId: p.id, categoryId: 'cat-characters', name: 'Kael' });
  s.importImages(kael.id, [file('a.png')]);
  const outfit = s.createGroup(kael.id, 'Scout Leathers');
  s.importImages(kael.id, [file('b.png')], outfit.id);
  const asked = model(t, () => JSON.stringify({ reply: 'ok', card: { fields: {} } }));
  t.after(() => lib.close());
  await ai.fillFromImages(s, { aiCards: 'edit' }, { projectId: p.id, entryId: kael.id, section: 'appearance' });
  assert.strictEqual(asked[0][1].images.length, 1);
});

test('an outfit description drops pose, light and mood even when the model writes them', async (t) => {
  const { lib, s, p, file } = await setup();
  const kael = s.createEntry({ projectId: p.id, categoryId: 'cat-characters', name: 'Kael' });
  const outfit = s.createGroup(kael.id, 'Casual');
  const [img] = s.importImages(kael.id, [file('b.png')], outfit.id).ids;
  model(t, () => 'A young woman stands alone, her back turned, in the warm light. She wears a fitted grey turtleneck and a flared black skirt. Her hands rest at her sides. The air around her is still and intimate.');
  t.after(() => lib.close());
  const { description } = await ai.describeCardPicture(s, { aiCards: 'edit' }, { entryId: kael.id, imageId: img });
  assert.match(description, /grey turtleneck/);
  assert.doesNotMatch(description, /stands|light|hands|air|turned/);
});

test('an outfit is kept as pieces, with a one-piece option, and the AI fills only empty pieces', async (t) => {
  const { lib, s, p, file } = await setup();
  const kael = s.createEntry({ projectId: p.id, categoryId: 'cat-characters', name: 'Kael' });
  const outfit = s.createGroup(kael.id, 'Casual');
  s.importImages(kael.id, [file('b.png')], outfit.id);
  s.updateGroup(outfit.id, { parts: { top: 'grey turtleneck' } });
  const asked = model(t, () => '```json\n{"onePiece": false, "top": "red shirt", "bottom": "flared black skirt", "shoes": "dark sneakers with white soles", "hair": "long wavy auburn", "makeup": "", "piece": "ignored"}\n```');
  t.after(() => lib.close());
  const done = await ai.describeOutfit(s, { aiCards: 'edit' }, { entryId: kael.id, groupId: outfit.id });
  assert.match(asked[0][0].content, /OUTFIT form/);
  const g = s.getEntry(kael.id).groups[0];
  assert.strictEqual(g.parts.top, 'grey turtleneck'); // written by the writer: kept
  assert.strictEqual(g.parts.bottom, 'flared black skirt');
  assert.strictEqual(g.parts.piece, undefined);
  assert.match(g.description, /Top: grey turtleneck; Bottom: flared black skirt/);
  assert.strictEqual(done.description, g.description);
  // one-piece outfits have no top and bottom
  s.updateGroup(outfit.id, { parts: { onePiece: true, piece: 'red dress' } });
  assert.strictEqual(s.getEntry(kael.id).groups[0].description.includes('Top:'), false);
  assert.match(s.getEntry(kael.id).groups[0].description, /One-piece: red dress/);
  // an old outfit with only a description keeps it as a note
  const old = s.createGroup(kael.id, 'Old');
  s.updateGroup(old.id, { description: 'Navy greatcoat' });
  assert.strictEqual(s.getEntry(kael.id).groups[1].parts.notes, 'Navy greatcoat');
});

test('a story has its own writing style that reaches the prompt and the forbidden words are rewritten out', async (t) => {
  const { lib, s, p, node } = await setup();
  t.after(() => lib.close());
  assert.strictEqual(s.getStyle(p.id).detail, 'spare'); // plain by default
  s.setStyle(p.id, { detail: 'spare', tone: 'dry and wry', avoid: 'sun-kissed, gleaming', use: 'swayed', sample: 'The dog barked. We left.' });
  assert.strictEqual(s.getStyle(p.id).tone, 'dry and wry');
  const asked = model(t, (m) => (/You edit a passage/.test(m[0].content) ? 'The yellow flower swayed in the wind.' : JSON.stringify({ reply: 'ok', actions: [{ type: 'story_append', section: 's1', text: 'The gleaming, translucent flower swayed.' }] })));
  const res = await ai.ask(s, { aiCards: 'edit', aiStory: 'edit' }, { projectId: p.id, contextIds: [], instruction: 'Write a flower scene.', nodeId: node.id, storyParts: [{ id: node.id, edit: true }], focus: 'story' });
  const first = asked[0].map((m) => m.content).join('\n');
  assert.match(first, /WRITING STYLE FOR THIS STORY/);
  assert.match(first, /Tone: dry and wry/);
  assert.match(first, /Never use these words or phrases: sun-kissed, gleaming/);
  assert.match(first, /The dog barked\. We left\./);
  assert.strictEqual(res.proposals[0].value, 'The yellow flower swayed in the wind.');
  // an unrelated story is not affected
  const other = s.createProject({ name: 'Other' });
  assert.strictEqual(s.getStyle(other.id).tone, '');
});

test('each section is its own request with its own message; only looks sections get pictures; left-out fields are asked for again', async (t) => {
  const { lib, s, p, file } = await setup();
  t.after(() => lib.close());
  const kael = s.createEntry({ projectId: p.id, categoryId: 'cat-characters', name: 'Kael' });
  s.importImages(kael.id, [file('a.png')]);
  const keys = ['traits', 'fears'];
  const asked = model(t, (m, n) => JSON.stringify({ reply: 'ok', fields: n === 1 ? { traits: ['Brave'] } : { fears: 'Deep water' } }));
  const settings = { aiCards: 'edit' };

  const res = await ai.fillFromImages(s, settings, { projectId: p.id, entryId: kael.id, section: 'personality' });
  assert.strictEqual(asked[0][1].images, undefined); // personality is not about the picture
  assert.match(asked[0][0].content, /do only this section/i);
  assert.match(asked[0][0].content, /Base it on their role in the story/);
  assert.strictEqual(asked.length, 2); // everything else it left out was asked for once more
  assert.match(asked[1][1].content, /You left these fields empty: /);
  const written = res.proposals[0].changes.map((c) => c.field);
  for (const k of keys) assert.ok(written.includes(k));

  // what the writer already wrote, on the card and in the story, is in the message
  s.setDetail(kael.id, 'background', 'backstory', 'Raised in the salt flats');
  const chapter = s.createStoryNode({ projectId: p.id, title: 'The Flats' });
  s.updateStoryNode(chapter.id, { content: '<p>Kael walked out at dawn.</p><p>Nobody else did.</p>' });
  await ai.fillFromImages(s, { aiCards: 'edit', aiStory: 'read' }, { projectId: p.id, entryId: kael.id, section: 'personality' });
  const said = asked.at(-1)[1].content;
  assert.match(said, /Raised in the salt flats/);
  assert.match(said, /In “The Flats”:\nKael walked out at dawn\./);
  assert.ok(!said.includes('Nobody else did'));

  await ai.fillFromImages(s, settings, { projectId: p.id, entryId: kael.id, section: 'appearance' });
  assert.strictEqual(asked.at(-2)[1].images.length, 1); // appearance looks at the picture
  assert.match(asked.at(-2)[0].content, /Never mention or describe a picture/);

  // the writer's own prompt replaces the built-in one, for every card of the category
  assert.strictEqual(s.sectionPrompt(kael.id, 'personality').isDefault, true);
  s.setSectionPrompt(kael.id, 'personality', { prompt: 'Make them grumpy.', usePictures: true });
  const mine = s.sectionPrompt(kael.id, 'personality');
  assert.deepStrictEqual([mine.prompt, mine.usePictures, mine.isDefault], ['Make them grumpy.', true, false]);
  const asked2 = model(t, () => JSON.stringify({ fields: { traits: ['Grumpy'] } }));
  await ai.fillFromImages(s, settings, { projectId: p.id, entryId: s.createEntry({ projectId: p.id, categoryId: 'cat-characters', name: 'Borin' }).id, section: 'personality' });
  assert.match(asked2[0][0].content, /Make them grumpy\./);
  s.setSectionPrompt(kael.id, 'personality', { prompt: '', usePictures: false });
  assert.strictEqual(s.sectionPrompt(kael.id, 'personality').isDefault, true);
});

test('cards tagged in a picture are told to the AI, with their outfit, and bad tags are dropped', async (t) => {
  const { lib, s, p, node, file } = await setup();
  t.after(() => lib.close());
  const kael = s.createEntry({ projectId: p.id, categoryId: 'cat-characters', name: 'Kael' });
  s.updateEntry(kael.id, { summary: 'A scout from the salt flats' });
  const outfit = s.createGroup(kael.id, 'Scout Leathers');
  s.updateGroup(outfit.id, { parts: { top: 'brown leather jerkin' } });
  const { ids } = s.addStoryImages(node.id, [file('a.png')]);
  const saved = s.updateStoryImage(ids[0], {
    note: 'The knight kneels.',
    tags: [
      { entryId: kael.id, groupId: outfit.id, word: 'the knight', where: 'on the left' },
      { entryId: 'gone', word: 'ghost' },
      { entryId: kael.id, groupId: 'not-his-outfit' },
    ],
  });
  assert.strictEqual(saved.tags.length, 2); // the card that does not exist is dropped
  assert.strictEqual(saved.tags[1].groupId, null); // an outfit that is not his is dropped
  assert.strictEqual(s.storyData(p.id).nodes.find((n) => n.id === node.id).pictures[0].tags[0].word, 'the knight');

  const asked = model(t, (m) => (m[0].content.includes('describe one picture') || m[0].content.includes('You describe one picture') ? 'A man kneels.' : 'Kael knelt.'));
  // no card is put in context by hand: the tag is what brings Kael in
  await ai.writeFromPictures(s, { aiCards: 'edit', aiStory: 'edit' }, { projectId: p.id, nodeId: node.id, contextIds: [], notes: '', instruction: '' });
  const seen = asked[0][1].content;
  assert.match(seen, /these are in this picture, so use their names: “the knight” is Kael, on the left, outfit “Scout Leathers”/);
  const written = asked.at(-1)[1].content;
  assert.match(written, /WHO AND WHAT IS IN IT \(tagged by the writer, so use exactly these\): “the knight” is Kael/);
  assert.match(written, /A scout from the salt flats/); // his card came along
  assert.match(written, /brown leather jerkin/); // in the outfit that was tagged
});

test('a story that only rewords the picture description is sent back once', async (t) => {
  const { lib, s, p, node, file } = await setup();
  t.after(() => lib.close());
  const { ids } = s.addStoryImages(node.id, [file('a.png')]);
  s.updateStoryImage(ids[0], { note: 'The queen stands in the cold stone hall beside the tall window', seen: 'A queen in a long blue dress stands by a tall arched window in a stone hall' });
  let calls = 0;
  const asked = model(t, () => {
    calls += 1;
    return calls === 1 ? 'The queen stands in the cold stone hall beside the tall window in a long blue dress.' : '“You came,” Maren said, turning from the glass. He had not expected her to be waiting.';
  });
  const r = await ai.writeFromPictures(s, { aiCards: 'edit', aiStory: 'edit' }, { projectId: p.id, nodeId: node.id, contextIds: [], notes: '', instruction: '' });
  assert.ok(calls >= 2, 'asked again');
  assert.ok(asked.some((m) => /JUST REWORDED THE DESCRIPTION/.test(m[1].content)));
  assert.match(JSON.stringify(r), /You came/);
});

test('the Overview section is filled when the model sends the plain field, and fills the summary', async (t) => {
  const { lib, s, p } = await setup();
  const kael = s.createEntry({ projectId: p.id, categoryId: 'cat-characters', name: 'Kael' });
  t.after(() => lib.close());
  model(t, () => '{"reply": "ok", "fields": {"overview": "Kael mines the dry sea bed to keep his sister safe. He fears the tide."}}');
  const r = await ai.fillFromImages(s, { aiCards: 'edit' }, { projectId: p.id, entryId: kael.id, section: 'overview' });
  assert.strictEqual(r.proposals[0].changes.find((c) => c.field === 'overview')?.value, 'Kael mines the dry sea bed to keep his sister safe. He fears the tide.');
  assert.strictEqual(r.proposals[0].summary, 'Kael mines the dry sea bed to keep his sister safe.'); // no summary sent: the first sentence
});

test('"write scene 1, 2 and 3 in chapter 3" is a plan and one new section per scene', async (t) => {
  const { lib, s, p } = await setup();
  t.after(() => lib.close());
  const kr = s.createEntry({ projectId: p.id, categoryId: 'cat-characters', name: 'Kristen' });
  s.updateEntry(kr.id, { summary: 'A thief' });
  const ch3 = s.createStoryNode({ projectId: p.id, title: 'Chapter 3' });
  s.setStyle(p.id, { sceneWords: 100 });
  const asked = model(t, (m) => {
    if (/plan scenes/.test(m[0].content)) return '1. Kristen arrives and flirts.\n2. Earl relaxes and talks.\n3. They reach the back door.';
    const n = (m[1].content.match(/Write Scene (\d)/) || [])[1];
    return `Text of scene ${["", "one", "two", "three"][n]}. “Hello,” said Kristen. ${fill(Number(n))}`;
  });
  const r = await ai.ask(s, { aiCards: 'edit', aiStory: 'edit' }, { projectId: p.id, contextIds: [kr.id], notes: '', history: [], summary: '', focus: 'story', instruction: 'Write scene 1, 2, and 3 in chapter 3. Be descriptive. add dialogue', nodeId: ch3.id, storyParts: [] });
  assert.strictEqual(asked.length, 4, JSON.stringify(asked.map((m) => m[1].content.slice(-120)))); // the plan, then three scenes
  assert.deepStrictEqual(r.proposals.map((x) => [x.type, x.title]), [['story_new_section', 'Scene 1'], ['story_new_section', 'Scene 2'], ['story_new_section', 'Scene 3']]);
  assert.match(r.proposals[0].value, /Text of scene one/);
  assert.match(asked[2][1].content, /SCENES ALREADY WRITTEN[^]*Text of scene one/); // scene 2 follows scene 1
  assert.match(asked[1][1].content, /Stop there: Scene 2 comes next/);
  assert.ok(r.proposals.every((x) => x.parentTitle === 'Chapter 3'));
  const ids = ai.apply(s, p.id, r.proposals, ai.selectAll(r.proposals));
  assert.strictEqual(s.storyData(p.id).nodes.filter((n) => n.parent_id === ch3.id).length, 3);
  void ids;
});

test('a scene that breaks what the writer asked for is written again once, with the problem named', async (t) => {
  const { lib, s, p } = await setup();
  t.after(() => lib.close());
  const kr = s.createEntry({ projectId: p.id, categoryId: 'cat-characters', name: 'Kristen' });
  const ch = s.createStoryNode({ projectId: p.id, title: 'Chapter 3' });
  let judged = 0;
  model.judge = () => {
    judged += 1;
    return judged === 1 ? '“The safe is in there,” Kristen says aloud, but Earl must not know about the safe.' : 'NONE';
  };
  t.after(() => delete model.judge);
  const asked = model(t, (m) => {
    if (/plan scenes/.test(m[0].content)) return '1. She flirts.\n2. He relaxes.';
    return /THE LAST ATTEMPT BROKE/.test(m[1].content) ? 'FIXED scene text.' : 'BROKEN scene text.';
  });
  const r = await ai.ask(s, { aiCards: 'edit', aiStory: 'edit' }, { projectId: p.id, contextIds: [kr.id], notes: '', history: [], summary: '', focus: 'story', instruction: 'Write scene 1 and 2 in chapter 3. Earl must not know about the safe.', nodeId: ch.id, storyParts: [] });
  assert.strictEqual(r.proposals[0].value, 'FIXED scene text.');
  assert.match(asked.find((m) => /THE LAST ATTEMPT BROKE/.test(m[1].content))[1].content, /The safe is in there/);
  assert.strictEqual(r.proposals[1].value, 'BROKEN scene text.'); // the second scene passed its check
});

test('a request to change the story that comes back with no change is asked again, and a question changes nothing', async (t) => {
  const { lib, s, p } = await setup();
  t.after(() => lib.close());
  const node = s.createStoryNode({ projectId: p.id, title: 'Back Door' });
  s.updateStoryNode(node.id, { content: '<p>Earl locked the door.</p><p>He poured two glasses of whiskey.</p>' });
  let n = 0;
  const asked = model(t, (m) => {
    n += 1;
    if (n === 1) return '{"reply": "Done, I made Earl nervous.", "actions": []}';
    return '{"reply": "ok", "actions": [{"type": "story_replace", "find": "He poured two glasses of whiskey.", "text": "His hand shook as he poured."}]}';
  });
  const base = { projectId: p.id, contextIds: [], notes: '', history: [], summary: '', focus: 'story', nodeId: node.id, storyParts: [] };
  const r = await ai.ask(s, { aiCards: 'edit', aiStory: 'edit' }, { ...base, instruction: 'Make Earl nervous when he pours.' });
  assert.strictEqual(r.proposals.length, 1);
  assert.match(asked[1].at(-1).content, /You did not make the change/);
  // a question that comes back with an edit anyway: nothing is proposed
  model(t, () => '{"reply": "Earl pours whiskey.", "actions": [{"type": "story_append", "text": "More."}]}');
  const q = await ai.ask(s, { aiCards: 'edit', aiStory: 'edit' }, { ...base, instruction: 'What does Earl pour?' });
  assert.strictEqual(q.proposals.length, 0);
});

test('scene length is a story setting, and a scene far over it is cut back to a whole paragraph', () => {
  const scenes = require('../electron/ai-scenes.cjs');
  const { cleanStyle } = require('../electron/writing-style.cjs');
  assert.strictEqual(cleanStyle({}).sceneWords, 500);
  assert.strictEqual(cleanStyle({ sceneWords: 50 }).sceneWords, 100);
  assert.strictEqual(cleanStyle({ sceneWords: 9000 }).sceneWords, 2000);
  assert.strictEqual(cleanStyle({ sceneWords: 300 }).sceneWords, 300);
  const para = (n, w) => Array.from({ length: n }, () => w).join(' ');
  const text = [para(40, 'a'), para(40, 'b'), para(40, 'c')].join('\n\n');
  assert.strictEqual(scenes.capWords(text, 100), [para(40, 'a'), para(40, 'b')].join('\n\n'));
  assert.strictEqual(scenes.capWords(text, 200), text); // within the cap: untouched
  assert.strictEqual(scenes.capWords(para(300, 'x'), 100), para(300, 'x')); // one long paragraph: not cut mid-sentence
});

test('a full story is made chapter by chapter: a plan, then one request per scene, each saved as its own section', async (t) => {
  const { lib, s, p } = await setup();
  t.after(() => lib.close());
  const kael = s.createEntry({ projectId: p.id, categoryId: 'cat-characters', name: 'Kael' });
  s.setStyle(p.id, { sceneWords: 200 });
  let scene = 0;
  const asked = model(t, (m) => {
    if (/plan scenes/.test(m[0].content)) return '1. Kael sets out.\n2. Kael finds the flower.';
    scene += 1;
    return `Scene text ${['zero', 'one', 'two', 'three', 'four', 'five'][scene]}.\n\nKael walked on.\n\n${fill(scene)}`;
  });
  const said = [];
  const r = await ai.writeFullStory(s, { aiCards: 'edit', aiStory: 'edit' }, {
    projectId: p.id,
    premise: 'The tide is gone.',
    chapters: [{ title: 'The Flats', about: 'Kael walks the sea bed.' }, { title: 'The Flower', about: 'He finds something alive.' }, { title: '', about: '' }],
    scenesPerChapter: 2,
    contextIds: [kael.id],
    onProgress: (x) => said.push(x),
  });
  assert.deepStrictEqual([r.chapters, r.scenes, r.stopped], [2, 4, false]);
  const nodes = s.storyData(p.id).nodes.filter((n) => n.title !== 'Chapter 1' || n.parent_id !== null || n.plain);
  const top = nodes.filter((n) => !n.parent_id && ['The Flats', 'The Flower'].includes(n.title));
  assert.strictEqual(top.length, 2);
  const kids = (id) => s.storyData(p.id).nodes.filter((n) => n.parent_id === id);
  assert.deepStrictEqual(kids(top[0].id).map((n) => n.title), ['Scene 1', 'Scene 2']);
  assert.match(kids(top[0].id)[0].content, /<p>Scene text one\.<\/p><p>Kael walked on\.<\/p>/);
  // later scenes are told what came before and what the whole story is
  const last = asked.at(-1)[1].content;
  assert.match(last, /THE WHOLE STORY, CHAPTER BY CHAPTER:[^]*1\. The Flats[^]*2\. The Flower/);
  assert.match(last, /WHAT HAS HAPPENED SO FAR[^]*Chapter 1 \(The Flats\)/);
  assert.match(last, /THE STORY SO FAR[^]*Scene text three/);
  assert.ok(said.some((x) => /Chapter 2 of 2, scene 2 of 2/.test(x)));
  await assert.rejects(ai.writeFullStory(s, { aiCards: 'edit', aiStory: 'read' }, { projectId: p.id, chapters: [{ about: 'x' }] }), /Can see and edit/);
});

test('a chapter of the full story can hold pictures: they and their tags reach the AI, and the chapter is written into, not duplicated', async (t) => {
  const { lib, s, p, node, file } = await setup();
  t.after(() => lib.close());
  const kael = s.createEntry({ projectId: p.id, categoryId: 'cat-characters', name: 'Kael', summary: 'A tall ferryman with a limp.' });
  const { ids } = s.addStoryImages(node.id, [file('a.png')]);
  s.updateStoryImage(ids[0], { note: 'The ferryman waits at the dock', seen: 'A man on a wooden dock at dusk.', tags: [{ entryId: kael.id, groupId: null, word: 'the ferryman', where: '' }] });
  const asked = model(t, (m) => (/plan scenes/.test(m[0].content) ? '1. He waits.\n2. A boat comes.' : 'He waited, and then he spoke.'));
  const r = await ai.writeFullStory(s, { aiCards: 'edit', aiStory: 'edit' }, {
    projectId: p.id,
    chapters: [{ title: 'The Dock', about: 'Kael waits for a boat.', nodeId: node.id }],
    scenesPerChapter: 2,
    contextIds: [],
  });
  assert.strictEqual(r.scenes, 2);
  const nodes = s.storyData(p.id).nodes;
  assert.strictEqual(nodes.filter((n) => !n.parent_id).length, 1, 'the chapter holding the pictures is reused');
  assert.strictEqual(nodes.find((n) => n.id === node.id).title, 'The Dock');
  assert.strictEqual(nodes.filter((n) => n.parent_id === node.id).length, 2);
  const plan = asked.find((m) => /plan scenes/.test(m[0].content))[1].content;
  assert.match(plan, /PICTURES IN THIS CHAPTER[^]*The ferryman waits at the dock[^]*Kael/);
  assert.match(plan, /PEOPLE AND PLACES:[^]*Kael[^]*ferryman/);
  assert.match(asked.at(-1)[0].content, /NOT text to write/);
});

test('one long paragraph is cut back to its last whole sentence, and a rewrite that quotes the wrong passage is asked again', async (t) => {
  const scenes = require('../electron/ai-scenes.cjs');
  const sentence = (n) => `${Array.from({ length: n }, (_, i) => `w${i}`).join(' ')}.`;
  const long = [sentence(30), sentence(30), sentence(30), sentence(30)].join(' ');
  const cut = scenes.capWords(long, 100);
  assert.strictEqual(cut, [sentence(30), sentence(30), sentence(30)].join(' '));
  assert.ok(cut.endsWith('.'));

  const { lib, s, p } = await setup();
  t.after(() => lib.close());
  const node = s.createStoryNode({ projectId: p.id, title: 'Back Door' });
  s.updateStoryNode(node.id, { content: '<p>Earl locked the door.</p><p>He poured two glasses of whiskey.</p>' });
  let n = 0;
  const asked = model(t, () => {
    n += 1;
    const find = n === 1 ? 'He opened a bottle of rum.' : 'He poured two glasses of whiskey.';
    return `{"reply": "ok", "actions": [{"type": "story_replace", "find": "${find}", "text": "His hand shook as he poured."}]}`;
  });
  const r = await ai.ask(s, { aiCards: 'edit', aiStory: 'edit' }, { projectId: p.id, contextIds: [], notes: '', history: [], summary: '', focus: 'story', nodeId: node.id, storyParts: [], instruction: 'Make Earl nervous when he pours.' });
  assert.strictEqual(r.proposals.length, 1);
  assert.deepStrictEqual(r.rejected, []);
  assert.match(asked[1].at(-1).content, /not in the story word for word/);

  // a question is answered as advice, not as story
  const advice = model(t, () => '{"reply": "Cut the first line.", "actions": []}');
  await ai.ask(s, { aiCards: 'edit', aiStory: 'edit' }, { projectId: p.id, contextIds: [], notes: '', history: [], summary: '', focus: 'story', nodeId: node.id, storyParts: [], instruction: 'How could I make this chapter more tense?' });
  assert.match(advice[0][0].content, /THIS IS A QUESTION, NOT A REQUEST TO WRITE/);
});

test('a scene that repeats the one before it is written again, and the model folder may be a shortcut to another drive', async (t) => {
  const { lib, s, p } = await setup();
  t.after(() => lib.close());
  s.setStyle(p.id, { sceneWords: 100 });
  const old = `Kael stood at the edge of the flats and watched the water pull back from the stones. ${fill(1, 60)}`;
  let calls = 0;
  const asked = model(t, (m) => {
    if (/plan scenes/.test(m[0].content)) return '1. He watches the water.\n2. He walks out onto the sea bed.';
    calls += 1;
    return calls === 2 ? old : calls === 1 ? old : `He stepped onto the wet salt, and it cracked under his boots like old glass. ${fill(2, 60)}`;
  });
  const r = await ai.writeFullStory(s, { aiCards: 'edit', aiStory: 'edit' }, { projectId: p.id, chapters: [{ title: 'The Edge', about: 'Kael at the water.' }], scenesPerChapter: 2, contextIds: [] });
  assert.strictEqual(r.scenes, 2);
  assert.ok(asked.some((m) => /REPEATED THE SCENE BEFORE IT/.test(m[1].content)));
  const kids = s.storyData(p.id).nodes.filter((n) => n.parent_id);
  assert.match(kids[1].plain, /wet salt/);

  // a link to a folder counts as a folder when models are listed
  const local = require('../electron/local-models.cjs');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'models-'));
  const away = fs.mkdtempSync(path.join(os.tmpdir(), 'elsewhere-'));
  fs.mkdirSync(path.join(away, 'Story-Model'));
  fs.writeFileSync(path.join(away, 'Story-Model', 'Story-Model-Q4.gguf'), 'x');
  try {
    fs.symlinkSync(path.join(away, 'Story-Model'), path.join(root, 'Story-Model'), 'junction');
    assert.deepStrictEqual(local.scan({ modelsDir: root }).map((m) => m.id), ['Story-Model']);
  } catch (err) {
    if (err.code !== 'EPERM') throw err; // no permission to make a link here
  }
});

test('a section the model answered with no usable fields is asked again with the form spelled out, and reported if it still gives nothing', async (t) => {
  const { lib, s, p } = await setup();
  t.after(() => lib.close());
  const kael = s.createEntry({ projectId: p.id, categoryId: 'cat-characters', name: 'Kael' });
  const asked = model(t, (m) => (/exactly this JSON/.test(m.at(-1).content) ? JSON.stringify({ reply: 'ok', fields: { traits: ['Brave'], fears: 'Deep water' } }) : JSON.stringify({ reply: 'ok', fields: { nonsense: 'x' } })));
  const res = await ai.fillFromImages(s, { aiCards: 'edit' }, { projectId: p.id, entryId: kael.id, section: 'personality' });
  assert.ok(res.proposals[0].changes.some((c) => c.field === 'traits'));
  assert.ok(asked.some((m) => /exactly this JSON/.test(m.at(-1).content)));

  model(t, () => JSON.stringify({ reply: 'ok', fields: { nonsense: 'x' } }));
  const none = await ai.fillFromImages(s, { aiCards: 'edit' }, { projectId: p.id, entryId: kael.id, section: 'background' });
  assert.deepStrictEqual(none.proposals, []);
  assert.match(none.rejected[0], /did not fill in any field/);
});

test('a scene far shorter than asked is written again, once', async () => {
  const { longEnough } = require('../electron/ai-check.cjs');
  const calls = [];
  const write = async (extra) => {
    calls.push(extra);
    return fill(3, 80);
  };
  assert.strictEqual(await longEnough('Too short.', 100, write), fill(3, 80));
  assert.match(calls[0], /FAR TOO SHORT \(2 words\)/);
  assert.strictEqual(await longEnough(fill(4, 60), 100, write), fill(4, 60)); // long enough: left alone
  assert.strictEqual(calls.length, 1);
});

test('a card that was tagged in a picture and then deleted does not break the AI', async (t) => {
  const { lib, s, p, node, file } = await setup();
  t.after(() => lib.close());
  const kael = s.createEntry({ projectId: p.id, categoryId: 'cat-characters', name: 'Kael' });
  const { ids } = s.addStoryImages(node.id, [file('a.png')]);
  s.updateStoryImage(ids[0], { note: 'He waits.', tags: [{ entryId: kael.id, word: 'the knight' }] });
  s.deleteEntry(kael.id);
  const asked = model(t, () => JSON.stringify({ reply: 'Fine.', actions: [] }));
  const res = await ai.ask(s, { aiCards: 'edit', aiStory: 'read' }, { projectId: p.id, storyNodeIds: [node.id], instruction: 'What happens next?' });
  assert.ok(asked.length >= 1);
  assert.ok(res);
});

test('a whole new outfit description replaces its pieces instead of hiding behind them', async (t) => {
  const { lib, s, p } = await setup();
  t.after(() => lib.close());
  const kael = s.createEntry({ projectId: p.id, categoryId: 'cat-characters', name: 'Kael' });
  const outfit = s.createGroup(kael.id, 'Scout Leathers');
  s.updateGroup(outfit.id, { parts: { top: 'brown jerkin' } });
  const after = s.updateGroup(outfit.id, { description: 'A grey travelling cloak over a linen shirt.' });
  assert.match(after.description, /grey travelling cloak/);
  const edited = s.updateGroup(outfit.id, { parts: { shoes: 'worn boots' } });
  assert.match(edited.description, /grey travelling cloak/); // the new text survives a later edit of a piece
  assert.match(edited.description, /worn boots/);
});

test('one section can mix a sequence with several views of one moment', async (t) => {
  const { lib, s, p, node, file, section } = await setup();
  t.after(() => lib.close());
  s.addStoryImages(node.id, [file('1.png'), file('2.png'), file('3.png'), file('4.png')]);
  const [a, b, c, d] = section().pictures;
  s.updateStoryImage(a.id, { seen: 'Seen.', note: 'Kael arrives.' });
  s.updateStoryImage(b.id, { seen: 'Seen.', note: 'Kael opens the door.' });
  s.updateStoryImage(c.id, { seen: 'Seen.', note: 'Close on the lock.', sameMoment: true }); // another view of the door moment
  s.updateStoryImage(d.id, { seen: 'Seen.', note: 'Kael leaves.' });
  const { momentsOf } = require('../electron/moments.cjs');
  assert.deepStrictEqual(momentsOf(section().pictures).map((g) => g.length), [1, 2, 1]);
  assert.strictEqual(momentsOf([{ same_moment: 1 }]).length, 1); // a first picture cannot be "the same as the one before"

  let n = 0;
  const asked = model(t, () => `Part ${++n}.`);
  const res = await ai.writeFromPictures(s, settings, { projectId: p.id, nodeId: node.id, contextIds: [] });
  assert.match(res.reply, /3 moments from 4 pictures/);
  // 1 request for moment 1, merge + write for moment 2, 1 for moment 3
  assert.strictEqual(asked.length, 4);
  assert.match(asked[1][0].content, /ONE single moment/);

  // the "views" mode of old still works: all pictures are one moment
  s.setPictureMode(node.id, 'views');
  assert.deepStrictEqual(momentsOf(section().pictures).map((g) => g.length), [4]);
  s.setPictureMode(node.id, 'sequence');
  assert.deepStrictEqual(momentsOf(section().pictures).map((g) => g.length), [1, 1, 1, 1]);
});

test('what a tagged character wears in a picture reaches the AI as the truth, even when the picture is cut off', async (t) => {
  const { lib, s, p, node, file, section } = await setup();
  t.after(() => lib.close());
  const kael = s.createEntry({ projectId: p.id, categoryId: 'cat-characters', name: 'Kael' });
  const gown = s.createGroup(kael.id, 'Green Gown');
  s.updateGroup(gown.id, { description: 'a long green dress to the floor' });
  const { ids } = s.addStoryImages(node.id, [file('a.png')]);
  const saved = s.updateStoryImage(ids[0], { note: 'Kael waits.', tags: [{ entryId: kael.id, groupId: gown.id, word: 'she', wears: 'with a silver belt' }] });
  assert.strictEqual(saved.tags[0].wears, 'with a silver belt');
  const asked = model(t, () => 'A woman in a long green dress stands at a door.');
  await require('../electron/ai-pictures.cjs').readStoryPictures(s, { aiStory: 'edit', aiCards: 'edit' }, { projectId: p.id, nodeId: node.id, contextIds: [kael.id], redo: true });
  const said = asked[0][1].content;
  assert.match(said, /wearing, in full: Green Gown: a long green dress to the floor; with a silver belt/);
  assert.match(said, /a dress that runs below the edge is still a dress/);
});
