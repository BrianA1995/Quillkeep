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
