// Series (books in order) and bringing cards from one book into a sequel.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Library } = require('../electron/library.cjs');
const { createStore } = require('../electron/store.cjs');

async function setup() {
  const lib = await Library.open(fs.mkdtempSync(path.join(os.tmpdir(), 'story-series-')), {});
  return { lib, s: createStore(() => lib) };
}

test('books are ordered in a series and start with the previous book’s categories', async () => {
  const { lib, s } = await setup();
  const trilogy = s.createSeries({ name: 'The Ember Cycle' });
  const b1 = s.createProject({ name: 'Book One', preset: 'scifi', seriesId: trilogy.id });
  const b2 = s.createProject({ name: 'Book Two', seriesId: trilogy.id });
  assert.deepStrictEqual([b1.book_order, b2.book_order], [0, 1]);
  const names = (id) => s.listCategories(id).map((c) => c.id).sort();
  assert.deepStrictEqual(names(b2.id), names(b1.id));

  const loose = s.createProject({ name: 'Side Story' });
  s.updateProject(loose.id, { seriesId: trilogy.id });
  assert.strictEqual(s.getProject(loose.id).book_order, 2);
  s.reorderBooks([loose.id, b1.id, b2.id]);
  assert.strictEqual(s.getProject(loose.id).book_order, 0);

  s.deleteSeries(trilogy.id);
  assert.strictEqual(s.listProjects().length, 3);
  assert.ok(s.listProjects().every((p) => p.series_id === null));
  lib.close();
});

test('copying cards into a sequel brings details, connections, tags and custom categories', async () => {
  const { lib, s } = await setup();
  const b1 = s.createProject({ name: 'Book One' });
  const b2 = s.createProject({ name: 'Book Two' });
  const gods = s.createCategory({ projectId: b1.id, name: 'Gods', template: { sections: [{ title: 'Faith', fields: [{ label: 'Domain', type: 'text' }] }] } });
  const kael = s.createEntry({ projectId: b1.id, categoryId: 'cat-characters', name: 'Kael' });
  const lyra = s.createEntry({ projectId: b1.id, categoryId: 'cat-characters', name: 'Lyra' });
  const extra = s.createEntry({ projectId: b1.id, categoryId: 'cat-characters', name: 'Extra' });
  const ithra = s.createEntry({ projectId: b1.id, categoryId: gods.id, name: 'Ithra' });
  s.setDetail(kael.id, 'personality', 'fears', 'Fire');
  s.addLink(kael.id, lyra.id, 'ally');
  s.addLink(kael.id, extra.id, 'friend');
  s.setStoryTerm(b1.id, 'the scout', kael.id);

  const res = s.importFromBook(b2.id, b1.id, [kael.id, lyra.id, ithra.id], { mode: 'copy' });
  assert.deepStrictEqual(res, { brought: 3, skipped: [] });
  const inB2 = s.listEntries({ projectId: b2.id });
  const k2 = s.getEntry(inB2.find((e) => e.name === 'Kael').id);
  assert.notStrictEqual(k2.id, kael.id);
  assert.ok(k2.details.some((d) => d.value === 'Fire'));
  assert.deepStrictEqual(k2.links.map((l) => [l.name, l.role]), [['Lyra', 'ally']]); // Extra wasn't brought
  const i2 = inB2.find((e) => e.name === 'Ithra');
  const cat2 = s.listCategories(b2.id).find((c) => c.id === i2.category_id);
  assert.strictEqual(cat2.name, 'Gods');
  assert.strictEqual(cat2.project_id, b2.id);
  assert.deepStrictEqual(s.storyData(b2.id).terms, [{ term: 'the scout', entry_id: k2.id, group_id: null }]);

  // the copy changes independently
  s.setDetail(k2.id, 'personality', 'fears', 'Water');
  assert.ok(s.getEntry(kael.id).details.some((d) => d.value === 'Fire'));
  lib.close();
});

test('sharing cards makes one card used by both books', async () => {
  const { lib, s } = await setup();
  const b1 = s.createProject({ name: 'Book One' });
  const b2 = s.createProject({ name: 'Book Two' });
  const kael = s.createEntry({ projectId: b1.id, categoryId: 'cat-characters', name: 'Kael' });
  const custom = s.createCategory({ projectId: b1.id, name: 'Only here' });
  const odd = s.createEntry({ projectId: b1.id, categoryId: custom.id, name: 'Odd' });
  const res = s.importFromBook(b2.id, b1.id, [kael.id, odd.id], { mode: 'link' });
  assert.strictEqual(res.brought, 1);
  assert.strictEqual(res.skipped.length, 1); // project-only category cannot be shared
  s.updateEntry(kael.id, { summary: 'older now' });
  for (const p of [b1, b2]) {
    assert.strictEqual(s.listEntries({ projectId: p.id }).find((e) => e.name === 'Kael').summary, 'older now');
  }
  lib.close();
});
