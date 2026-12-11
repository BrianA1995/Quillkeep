// What the AI may see and change follows the Story and Story cards settings.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Library } = require('../electron/library.cjs');
const { createStore } = require('../electron/store.cjs');
const { createHandlers } = require('../electron/handlers.cjs');
const { createSettings } = require('../electron/settings-core.cjs');
const ai = require('../electron/ai.cjs');

const tools = { makeThumbnail: () => ({ width: 10, height: 20, data: Buffer.from('t'), ext: '.jpg' }) };

async function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'story-access-'));
  const lib = await Library.open(dir, tools);
  const s = createStore(() => lib);
  const p = s.createProject({ name: 'Saga', preset: 'fantasy' });
  const kael = s.createEntry({ projectId: p.id, categoryId: 'cat-characters', name: 'Kael-CARD' });
  const node = s.createStoryNode({ projectId: p.id, title: 'Chapter 1' });
  s.updateStoryNode(node.id, { content: '<p>The <strong>old</strong> gate stood open &amp; silent.</p>' });
  const current = () => s.storyData(p.id).nodes[0];
  return { dir, lib, s, p, kael, node: current(), current };
}
const select = (proposals) => Object.fromEntries(proposals.map((x) => [x.id, true]));
// the context the AI gets when no story parts are chosen: the open section
const open = (s, p, node, access) => ai.storyContext(s, { projectId: p.id, nodeId: node.id }, access);

test('repeated opening text is left out of an addition', async () => {
  const { s, p, node } = await setup();
  const access = { cards: 'edit', story: 'edit' };
  const written = open(s, p, node, access);
  const add = (text) => ai.validate(s, { actions: [{ type: 'story_append', text }] }, [], p.id, { access, written });
  assert.strictEqual(add(`${node.plain.trim()}\n\nRain fell.`).proposals[0].value, 'Rain fell.');
  const nothing = add(node.plain);
  assert.strictEqual(nothing.proposals.length, 0);
  assert.match(nothing.rejected[0], /only repeated what was already written/);
});
const prompt = (s, p, kael, access, node) =>
  ai.buildMessages(s, { projectId: p.id, contextIds: [kael.id], instruction: 'hi' }, access, node && open(s, p, node, access))[0].content;

test('the prompt holds only what the settings allow', async () => {
  const { lib, s, p, kael, node } = await setup();
  const usual = prompt(s, p, kael);
  assert.ok(usual.includes('Kael-CARD') && !usual.includes('gate stood') && !usual.includes('story_append'));
  const readStory = prompt(s, p, kael, { cards: 'none', story: 'read' }, node);
  assert.ok(readStory.includes('gate stood') && !readStory.includes('Kael-CARD') && !readStory.includes('story_append') && !readStory.includes('"type": "create"'));
  const both = prompt(s, p, kael, { cards: 'edit', story: 'edit' }, node);
  assert.ok(both.includes('story_append') && both.includes('"type": "create"') && both.includes('Kael-CARD'));
  lib.close();
});

test('changes the settings do not allow are blocked', async () => {
  const { lib, s, p, kael, node } = await setup();
  const raw = { reply: '', actions: [
    { type: 'story_append', text: 'More.' },
    { type: 'update', entry: kael.id, changes: [{ section: 'personality', field: 'fears', value: 'Fire' }] },
  ] };
  const access = { cards: 'read', story: 'read' };
  const none = ai.validate(s, raw, [kael.id], p.id, { access, written: open(s, p, node, access) });
  assert.deepStrictEqual([none.proposals.length, none.rejected.length], [0, 2]);
  const usual = ai.validate(s, raw, [kael.id], p.id);
  assert.deepStrictEqual(usual.proposals.map((x) => x.type), ['update']);
  lib.close();
});

test('approved story changes keep formatting and refuse stale passages', async () => {
  const { lib, s, p, node, current } = await setup();
  const access = { cards: 'edit', story: 'edit' };
  const edit = { access, written: open(s, p, node, access) };
  const res = ai.validate(s, { actions: [
    { type: 'story_replace', find: 'open & silent', text: 'shut <fast>' },
    { type: 'story_append', text: 'Rain began.\n\nNobody came.' },
    { type: 'story_replace', find: 'The old gate', text: 'x' }, // crosses bold text
    { type: 'story_replace', find: 'strong', text: 'x' }, // only inside a tag
  ] }, [], p.id, edit);
  assert.deepStrictEqual([res.proposals.length, res.rejected.length], [2, 1]);
  const out = ai.apply(s, p.id, res.proposals, select(res.proposals));
  assert.deepStrictEqual(out.story, [node.id]);
  assert.strictEqual(current().content, '<p>The <strong>old</strong> gate stood shut &lt;fast&gt;.</p><p>Rain began.</p><p>Nobody came.</p>');
  assert.strictEqual(current().plain, 'The old gate stood shut <fast>.\nRain began.\nNobody came.');
  const before = current().content;
  assert.throws(() => ai.apply(s, p.id, res.proposals, select(res.proposals)), /has changed/);
  assert.strictEqual(current().content, before);
  lib.close();
});

test('"creating" the section being written in adds to it instead', async () => {
  const { lib, s, p, node } = await setup();
  const access = { cards: 'edit', story: 'edit' };
  const written = open(s, p, node, access);
  const res = ai.validate(s, { actions: [{ type: 'story_new_section', title: 'chapter 1', text: 'Rain.' }] }, [], p.id, { access, written });
  assert.deepStrictEqual(res.proposals.map((x) => [x.type, x.nodeId, x.value]), [['story_append', node.id, 'Rain.']]);
  lib.close();
});

test('story parts: see the whole story, edit one chapter, add scenes inside it', async () => {
  const { lib, s, p, node } = await setup();
  const two = s.createStoryNode({ projectId: p.id, title: 'Chapter 2' });
  s.updateStoryNode(two.id, { content: '<p>Rain at the mill.</p>' });
  const scene = s.createStoryNode({ projectId: p.id, parentId: two.id, title: 'Scene A' });
  const access = { cards: 'edit', story: 'edit' };
  const storyParts = [{ id: 'all', edit: false }, { id: two.id, edit: true }];
  const written = ai.storyContext(s, { projectId: p.id, storyParts }, access);
  assert.deepStrictEqual(written.sections.map((x) => [x.ref, x.node.id, x.edit]), [['s1', node.id, false], ['s2', two.id, true], ['s3', scene.id, true]]);
  const text = ai.buildMessages(s, { projectId: p.id, contextIds: [], instruction: 'hi' }, access, written)[0].content;
  assert.ok(text.includes('gate stood') && text.includes('Rain at the mill') && text.includes('Chapter 2 › Scene A'));
  // the Story setting caps what the parts ask for
  const readOnly = ai.storyContext(s, { projectId: p.id, storyParts }, { cards: 'edit', story: 'read' });
  assert.ok(readOnly.sections.every((x) => !x.edit));

  const res = ai.validate(s, { actions: [
    { type: 'story_append', section: 's1', text: 'Not allowed.' },
    { type: 'story_append', section: 's2', text: 'Allowed.' },
    { type: 'story_append', text: 'Which one?' },
    { type: 'story_new_section', ref: 'n1', inside: 's2', title: 'Scene B', text: 'He ran.' },
    { type: 'story_new_section', ref: 'n2', inside: 'n1', title: 'Beat', text: '' },
    { type: 'story_new_section', inside: '', title: 'Chapter 3', text: 'x' }, // whole story is read only
  ] }, [], p.id, { access, written });
  assert.deepStrictEqual([res.proposals.length, res.rejected.length], [3, 3]);
  ai.apply(s, p.id, res.proposals, select(res.proposals));
  const nodes = s.storyData(p.id).nodes;
  const made = nodes.find((n) => n.title === 'Scene B');
  assert.deepStrictEqual([made.parent_id, made.plain], [two.id, 'He ran.']);
  assert.strictEqual(nodes.find((n) => n.title === 'Beat').parent_id, made.id);
  assert.ok(nodes.find((n) => n.id === two.id).plain.endsWith('Allowed.'));
  assert.ok(!nodes.find((n) => n.id === node.id).plain.includes('Not allowed'));
  lib.close();
});

test('with edit access to the whole story the AI can start it', async () => {
  const { lib, s } = await setup();
  const p = s.createProject({ name: 'Empty', preset: 'fantasy' });
  const access = { cards: 'edit', story: 'edit' };
  const written = ai.storyContext(s, { projectId: p.id, storyParts: [{ id: 'all', edit: true }] }, access);
  const res = ai.validate(s, { actions: [{ type: 'story_new_section', title: 'Chapter 1', text: 'Begin.' }] }, [], p.id, { access, written });
  ai.apply(s, p.id, res.proposals, select(res.proposals));
  assert.deepStrictEqual(s.storyData(p.id).nodes.map((n) => [n.title, n.plain]), [['Chapter 1', 'Begin.']]);
  lib.close();
});

test('the story is only written when the setting allows editing', async () => {
  const { dir, lib, s, p, node, current } = await setup();
  const settings = createSettings({ file: path.join(dir, 'settings.json') });
  const handlers = createHandlers({ store: s, settings, ai });
  const proposals = [{ id: 'p0', type: 'story_append', nodeId: node.id, value: 'Added.' }];
  settings.update({ aiEnabled: true });
  assert.strictEqual(settings.load().aiStory, 'none');
  assert.throws(() => handlers['ai:apply'](p.id, proposals, select(proposals)), /not allowed/);
  settings.update({ aiStory: 'bogus' });
  assert.strictEqual(settings.load().aiStory, 'none');
  settings.update({ aiStory: 'edit' });
  handlers['ai:apply'](p.id, proposals, select(proposals));
  assert.ok(current().plain.endsWith('Added.'));
  lib.close();
});

test('a plain question cannot add to the story', async (t) => {
  const { lib, s, p, node } = await setup();
  const providers = require('../electron/ai-providers.cjs');
  const real = providers.chat;
  providers.chat = async () => JSON.stringify({ reply: 'A miller.', actions: [{ type: 'story_append', text: 'He stood.' }] });
  t.after(() => {
    providers.chat = real;
  });
  const settings = { aiProvider: 'local', aiStory: 'edit', aiCards: 'edit' };
  const ask = (instruction) => ai.ask(s, settings, { projectId: p.id, contextIds: [], nodeId: node.id, instruction });
  assert.deepStrictEqual((await ask('Who is Kael?')).proposals, []);
  assert.strictEqual((await ask('Can you write what happens next?')).proposals.length, 1);
  lib.close();
});

test('asking for characters makes cards, not a chapter', async (t) => {
  const { lib, s, p, node } = await setup();
  const mine = 'I want you to create a bunch of characters for this story 5 of them';
  for (const yes of [mine, 'Create a grumpy dwarf named Borin as a character', 'Make a scene card for the fight', 'Give me three places in this story']) {
    assert.ok(ai.cardRequest({ instruction: yes }), yes);
  }
  for (const no of ['Create a new scene in Chapter 2', 'Add a paragraph about the characters', 'I want you to write about the ship', 'Continue the story']) {
    assert.ok(!ai.cardRequest({ instruction: no }), no);
  }
  const providers = require('../electron/ai-providers.cjs');
  const real = providers.chat;
  let system;
  providers.chat = async (_settings, messages) => {
    system = messages[0].content;
    const create = (name) => ({ type: 'create', category: 'cat-characters', name });
    return JSON.stringify({ reply: 'Done', actions: [create('A'), create('B'), { type: 'story_new_section', title: 'Chapter 2', text: 'x' }] });
  };
  t.after(() => {
    providers.chat = real;
  });
  const res = await ai.ask(s, { aiProvider: 'local', aiStory: 'edit', aiCards: 'edit' }, { projectId: p.id, contextIds: [], storyParts: [{ id: 'all', edit: true }], nodeId: node.id, instruction: mine });
  assert.ok(system.includes('THIS REQUEST IS ABOUT CARDS') && !system.includes('story_new_section'));
  assert.deepStrictEqual(res.proposals.map((x) => x.type), ['create', 'create']);
  lib.close();
});

test('a category given by name works, and existing names are not duplicated', async () => {
  const { lib, s, p } = await setup();
  const create = (name, category) => ({ type: 'create', category, name });
  const res = ai.validate(s, { actions: [create('Ann', 'Characters'), create('Bo', 'character'), create('Kael-CARD', 'cat-characters'), create('ann', 'cat-characters'), create('Z', 'nonsense')] }, [], p.id);
  assert.deepStrictEqual(res.proposals.map((x) => [x.name, x.categoryId]), [['Ann', 'cat-characters'], ['Bo', 'cat-characters']]);
  assert.strictEqual(res.rejected.length, 3);
  lib.close();
});

test('any sections can be picked on their own, in any chapter, and a chapter can take what is inside it', async (t) => {
  const { lib, s, p } = await setup();
  t.after(() => lib.close());
  const ch1 = s.createStoryNode({ projectId: p.id, title: 'Chapter A' });
  const a4 = s.createStoryNode({ projectId: p.id, parentId: ch1.id, title: 'Scene 4' });
  const ch3 = s.createStoryNode({ projectId: p.id, title: 'Chapter B' });
  const b1 = s.createStoryNode({ projectId: p.id, parentId: ch3.id, title: 'Scene 1' });
  s.createStoryNode({ projectId: p.id, parentId: ch3.id, title: 'Scene 2' });
  const titles = (parts) => ai.storyContext(s, { projectId: p.id, storyParts: parts }, { story: 'edit', cards: 'edit' })?.sections.map((x) => `${x.node.title}${x.edit ? '*' : ''}`);
  assert.deepStrictEqual(titles([{ id: a4.id, edit: false, only: true }, { id: b1.id, edit: true, only: true }]), ['Scene 4', 'Scene 1*']);
  // a chapter on its own is just that chapter; with everything inside it brings its scenes
  assert.deepStrictEqual(titles([{ id: ch3.id, edit: true, only: true }]), ['Chapter B*']);
  assert.deepStrictEqual(titles([{ id: ch3.id, edit: false }]), ['Chapter B', 'Scene 1', 'Scene 2']);
});

test('a rewrite that quotes the passage a little wrong is matched to the one paragraph meant', async (t) => {
  const { lib, s, p } = await setup();
  t.after(() => lib.close());
  const node = s.createStoryNode({ projectId: p.id, title: 'Back Door' });
  s.updateStoryNode(node.id, { content: '<p>Earl locked the front door and turned the sign.</p><p>He poured two glasses of whiskey and set them on the counter.</p><p>Kristen smiled and said nothing about the key on his belt.</p>' });
  const access = { cards: 'edit', story: 'edit' };
  const edit = { access, written: ai.storyContext(s, { projectId: p.id, nodeId: node.id }, access) };
  const res = ai.validate(s, { actions: [
    { type: 'story_replace', find: 'He poured two glasses of whisky, and put them on the counter', text: 'His hand shook as he poured the whiskey.' },
    { type: 'story_replace', find: 'The sun rose over a distant hill', text: 'x' }, // matches nothing
  ] }, [], p.id, edit);
  assert.strictEqual(res.proposals.length, 1);
  assert.strictEqual(res.proposals[0].before, 'He poured two glasses of whiskey and set them on the counter.');
  assert.strictEqual(res.rejected.length, 1);
});
