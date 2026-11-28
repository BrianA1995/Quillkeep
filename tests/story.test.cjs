// Story sections and automatic name tagging.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Library } = require('../electron/library.cjs');
const { createStore } = require('../electron/store.cjs');

async function setup() {
  const lib = await Library.open(fs.mkdtempSync(path.join(os.tmpdir(), 'story-txt-')), {});
  const s = createStore(() => lib);
  const p = s.createProject({ name: 'Saga' });
  const mk = (name, categoryId = 'cat-characters') => s.createEntry({ projectId: p.id, categoryId, name });
  return { lib, s, p, mk, ...(await import('../src/mentions.mjs')) };
}

test('nested sections are saved, reordered and deleted with their children', async () => {
  const { lib, s, p } = await setup();
  const story = s.createStoryNode({ projectId: p.id, title: 'Saga' });
  const act1 = s.createStoryNode({ projectId: p.id, parentId: story.id, title: 'Act 1' });
  const act2 = s.createStoryNode({ projectId: p.id, parentId: story.id, title: 'Act 2' });
  const ch = s.createStoryNode({ projectId: p.id, parentId: act1.id, title: 'Chapter 1' });
  s.updateStoryNode(ch.id, { content: 'Once upon a time' });
  s.reorderStoryNodes([act2.id, act1.id]);
  let nodes = s.storyData(p.id).nodes;
  assert.strictEqual(nodes.find((n) => n.id === ch.id).content, 'Once upon a time');
  assert.deepStrictEqual(nodes.filter((n) => n.parent_id === story.id).map((n) => n.title), ['Act 2', 'Act 1']);
  s.deleteStoryNode(act1.id);
  nodes = s.storyData(p.id).nodes;
  assert.deepStrictEqual(nodes.map((n) => n.title).sort(), ['Act 2', 'Saga']);
  lib.close();
});

test('names, aliases, nicknames and ambiguity are tagged correctly', async () => {
  const { lib, s, p, mk, buildTerms, findMentions } = await setup();
  const lucy = mk('Queen Lucy Vale');
  const will = mk('Will Stone');
  const tom = mk('Tom Vale');
  const wood = mk('The Dark Wood', 'cat-world');
  s.setDetail(lucy.id, 'basics', 'aliases', ['the Red Fox']);
  const tags = (text) => {
    const d = s.storyData(p.id);
    return findMentions(text, buildTerms(d.entries, d.terms)).map((m) => [text.slice(m.start, m.end), m.entryIds]);
  };

  assert.deepStrictEqual(tags('Lucy’s dog saw The Red Fox in the dark wood.'), [
    ['Lucy', [lucy.id]], ['The Red Fox', [lucy.id]], ['the dark wood', [wood.id]],
  ]);
  // ordinary lowercase words and parts of words are left alone
  assert.deepStrictEqual(tags('I will go. Lucyfer left.'), []);
  assert.deepStrictEqual(tags('Will went.'), [['Will', [will.id]]]);
  // a shared surname is ambiguous until the writer chooses
  assert.strictEqual(tags('Vale rode on.')[0][1].length, 2);
  s.setStoryTerm(p.id, 'Vale', tom.id);
  assert.deepStrictEqual(tags('Vale rode on.'), [['Vale', [tom.id]]]);
  // manual nickname, then "don't tag"
  s.setStoryTerm(p.id, 'the old man', tom.id);
  s.setStoryTerm(p.id, 'will', null);
  assert.deepStrictEqual(tags('Will met The Old Man.'), [['The Old Man', [tom.id]]]);
  s.removeStoryTerm(p.id, 'WILL');
  assert.strictEqual(tags('Will.').length, 1);
  // deleting a card drops its manual tags
  s.deleteEntry(tom.id);
  assert.strictEqual(s.storyData(p.id).terms.length, 0);
  lib.close();
});

test('outfits are tagged with their character', async () => {
  const { lib, s, p, mk, buildTerms, findMentions } = await setup();
  const kael = mk('Kael Ardent');
  const g = s.createGroup(kael.id, 'Scout Leathers');
  const node = s.createStoryNode({ projectId: p.id, title: 'One' });
  s.updateStoryNode(node.id, { content: 'Kael pulled on his Scout Leathers. Later, the old coat tore.' });
  let data = s.storyData(p.id);
  assert.deepStrictEqual(data.entries.find((e) => e.id === kael.id).groups.map((x) => x.name), ['Scout Leathers']);
  assert.strictEqual(data.entries.find((e) => e.id === kael.id).groupLabel, 'Outfit');
  let found = findMentions(data.nodes[0].content, buildTerms(data.entries, data.terms));
  assert.deepStrictEqual(found.map((m) => [m.term, m.groupId || null]), [['Kael', null], ['Scout Leathers', g.id]]);
  s.setStoryTerm(p.id, 'the old coat', kael.id, g.id);
  data = s.storyData(p.id);
  found = findMentions(data.nodes[0].content, buildTerms(data.entries, data.terms));
  assert.strictEqual(found.find((m) => m.term === 'the old coat').groupId, g.id);
  const other = mk('Lyra Venn');
  assert.throws(() => s.setStoryTerm(p.id, 'x', other.id, g.id), /another card/);
  s.deleteGroup(g.id);
  assert.strictEqual(s.storyData(p.id).terms.find((t) => t.term === 'the old coat').group_id, null);
  lib.close();
});

test('the walkthrough example project has cards, an outfit and a formatted story', async () => {
  const { createExampleProject } = require('../electron/example-project.cjs');
  const lib = await Library.open(fs.mkdtempSync(path.join(os.tmpdir(), 'story-ex-')), { makeThumbnail: () => null });
  const s = createStore(() => lib);
  const p = createExampleProject(s);
  const entries = s.listEntries({ projectId: p.id });
  assert.strictEqual(entries.length, 4);
  const mira = s.getEntry(entries.find((e) => e.name === 'Mira Holt').id);
  assert.strictEqual(mira.groups[0].name, 'Storm Oilskins');
  const { nodes } = s.storyData(p.id);
  const ch1 = nodes.find((n) => n.title.startsWith('Chapter 1'));
  assert.ok(ch1.content.includes('<strong>Storm Oilskins</strong>') && ch1.plain.includes('Mira Holt pulled on'));
  lib.close();
});

test('an outfit chosen in one section carries on until a later section changes it', async () => {
  const { lib, s, p, mk } = await setup();
  const { wearingAt } = await import('../src/wearing.mjs');
  const mira = mk('Mira');
  const coat = s.createGroup(mira.id, 'Storm Oilskins');
  const dress = s.createGroup(mira.id, 'Harbour Dress');
  const story = s.createStoryNode({ projectId: p.id, title: 'Story' });
  const ch1 = s.createStoryNode({ projectId: p.id, parentId: story.id, title: 'Ch 1' });
  const ch2 = s.createStoryNode({ projectId: p.id, parentId: story.id, title: 'Ch 2' });
  const ch3 = s.createStoryNode({ projectId: p.id, parentId: story.id, title: 'Ch 3' });
  s.setWearing(ch1.id, mira.id, coat.id);
  s.setWearing(ch3.id, mira.id, dress.id);
  const at = (n) => wearingAt(s.storyData(p.id).nodes, s.storyData(p.id).wearing, n.id).get(mira.id);
  assert.strictEqual(at(story), undefined);
  assert.deepStrictEqual(at(ch1), { groupId: coat.id, fromId: ch1.id, here: true });
  assert.deepStrictEqual(at(ch2), { groupId: coat.id, fromId: ch1.id, here: false });
  assert.strictEqual(at(ch3).groupId, dress.id);
  s.setWearing(ch2.id, mira.id, 'none');
  assert.strictEqual(at(ch2).groupId, null);
  s.setWearing(ch2.id, mira.id, 'inherit');
  assert.strictEqual(at(ch2).groupId, coat.id);
  assert.throws(() => s.setWearing(ch2.id, mira.id, s.createGroup(mk('Kael').id, 'Leathers').id), /another card/);
  const json = require('../electron/card-json.cjs').projectJson(s, p.id);
  assert.deepStrictEqual(json.story[0].sections[0].wearingFromHere, [{ card: 'Mira', wears: 'Storm Oilskins' }]);
  lib.close();
});
