// Data-layer tests. Run with: npm test
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Library, copyLibrary } = require('../electron/library.cjs');
const { createStore } = require('../electron/store.cjs');

// Fake thumbnail generator so tests don't need Electron.
const tools = { makeThumbnail: () => ({ width: 10, height: 20, data: Buffer.from('thumb'), ext: '.jpg' }) };

async function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'story-lib-'));
  const lib = await Library.open(root, tools);
  const store = createStore(() => lib);
  const src = fs.mkdtempSync(path.join(os.tmpdir(), 'story-src-'));
  const img = (name, content) => {
    const p = path.join(src, name);
    fs.writeFileSync(p, content);
    return p;
  };
  return { root, lib, store, img };
}

test('creates projects with built-in categories and entries', async () => {
  const { store, lib } = await setup();
  const p = store.createProject({ name: 'Saga' });
  const cats = store.listCategories(p.id);
  assert.deepStrictEqual(
    cats.map((c) => c.name),
    ['Characters', 'Races & Species', 'Creatures', 'World & Locations', 'Factions & Organizations', 'Items & Props',
      'Magic & Powers', 'Technology', 'Vehicles & Ships', 'Scenes', 'Lore & Notes']
  );
  const e = store.createEntry({ projectId: p.id, categoryId: 'cat-characters', name: 'Mira' });
  assert.strictEqual(e.is_global, false);
  assert.strictEqual(store.listEntries({ projectId: p.id }).length, 1);
  assert.strictEqual(store.listEntries({ projectId: null }).length, 0);
  lib.close();
});

test('imports multiple images, de-duplicates files, keeps a primary image', async () => {
  const { store, lib, img, root } = await setup();
  const p = store.createProject({ name: 'Saga' });
  const e = store.createEntry({ projectId: p.id, categoryId: 'cat-characters', name: 'Mira' });
  const a = img('front.png', 'AAA');
  const b = img('side.jpg', 'BBB');
  const bad = img('notes.txt', 'nope');
  const res = store.importImages(e.id, [a, b, bad]);
  assert.strictEqual(res.imported, 2);
  assert.strictEqual(res.errors.length, 1);
  let full = store.getEntry(e.id);
  assert.strictEqual(full.images.length, 2);
  assert.strictEqual(full.primary_image_id, full.images[0].id);
  assert.ok(fs.existsSync(path.join(root, full.images[0].file_path)));

  // same content again -> new row, same stored file
  store.importImages(e.id, [img('copy.png', 'AAA')]);
  full = store.getEntry(e.id);
  assert.strictEqual(full.images.length, 3);
  assert.strictEqual(full.images[2].file_path, full.images[0].file_path);

  // deleting one duplicate keeps the file; deleting both removes it
  store.deleteImage(full.images[0].id);
  assert.ok(fs.existsSync(path.join(root, full.images[2].file_path)));
  assert.strictEqual(store.getEntry(e.id).primary_image_id, full.images[1].id);
  store.deleteImage(full.images[2].id);
  assert.ok(!fs.existsSync(path.join(root, full.images[2].file_path)));

  store.updateImage(full.images[1].id, { view_label: 'Side', caption: 'Profile' });
  assert.strictEqual(store.getEntry(e.id).images[0].view_label, 'Side');
  assert.strictEqual(store.listEntries({ projectId: p.id, search: 'profile' }).length, 1);
  lib.close();
});

test('global entries can be shared, unlinked and copied', async () => {
  const { store, lib } = await setup();
  const p1 = store.createProject({ name: 'One' });
  const p2 = store.createProject({ name: 'Two' });
  const e = store.createEntry({ projectId: p1.id, categoryId: 'cat-world', name: 'Old Harbor' });
  store.makeGlobal(e.id, p1.id);
  assert.strictEqual(store.getEntry(e.id).is_global, true);
  assert.strictEqual(store.listEntries({ projectId: p1.id }).length, 1);
  assert.strictEqual(store.listEntries({ projectId: null }).length, 1);
  assert.strictEqual(store.availableGlobals(p2.id).length, 1);

  store.linkGlobals(p2.id, [e.id]);
  assert.strictEqual(store.listEntries({ projectId: p2.id }).length, 1);
  assert.deepStrictEqual(store.getEntry(e.id).projects.map((p) => p.name).sort(), ['One', 'Two']);

  const copy = store.copyEntry(e.id, p2.id);
  assert.strictEqual(copy.project_id, p2.id);
  const p2Entries = store.listEntries({ projectId: p2.id });
  assert.deepStrictEqual(p2Entries.map((x) => x.id), [copy.id]);

  store.unlinkGlobal(e.id, p1.id);
  assert.strictEqual(store.listEntries({ projectId: p1.id }).length, 0);
  assert.strictEqual(store.listEntries({ projectId: null }).length, 1);

  // deleting a project keeps global entries
  store.deleteProject(p2.id);
  assert.strictEqual(store.listEntries({ projectId: null }).length, 1);
  lib.close();
});

test('project-only categories cannot be used by global entries', async () => {
  const { store, lib } = await setup();
  const p = store.createProject({ name: 'One' });
  const cat = store.createCategory({ projectId: p.id, name: 'Factions' });
  const e = store.createEntry({ projectId: p.id, categoryId: cat.id, name: 'Red Guild' });
  assert.throws(() => store.makeGlobal(e.id, p.id), /project-only category/);
  assert.throws(() => store.deleteCategory(cat.id), /still has 1 entry/);
  assert.throws(() => store.deleteCategory('cat-characters'), /Built-in/);
  lib.close();
});

test('links, tags and reordering', async () => {
  const { store, lib } = await setup();
  const p = store.createProject({ name: 'One' });
  const scene = store.createEntry({ projectId: p.id, categoryId: 'cat-scenes', name: 'Arrival' });
  const scene2 = store.createEntry({ projectId: p.id, categoryId: 'cat-scenes', name: 'Storm' });
  const hero = store.createEntry({ projectId: p.id, categoryId: 'cat-characters', name: 'Mira' });
  store.addLink(scene.id, hero.id, 'protagonist');
  assert.strictEqual(store.getEntry(scene.id).links[0].name, 'Mira');
  assert.strictEqual(store.getEntry(hero.id).backlinks[0].name, 'Arrival');
  assert.strictEqual(store.linkCandidates(scene.id, p.id).length, 1); // only Storm remains

  store.updateEntry(hero.id, { tags: ['pilot', ' pilot ', 'lead'] });
  assert.deepStrictEqual(store.getEntry(hero.id).tags, ['pilot', 'lead']);

  store.reorderEntries([scene2.id, scene.id]);
  assert.deepStrictEqual(
    store.listEntries({ projectId: p.id, categoryId: 'cat-scenes' }).map((e) => e.name),
    ['Storm', 'Arrival']
  );
  lib.close();
});

test('data survives reopening and the library can be copied', async () => {
  const { store, lib, root, img } = await setup();
  const p = store.createProject({ name: 'Persisted' });
  const e = store.createEntry({ projectId: p.id, categoryId: 'cat-items', name: 'Lantern' });
  store.importImages(e.id, [img('lantern.png', 'LIGHT')]);
  lib.close();

  const dest = fs.mkdtempSync(path.join(os.tmpdir(), 'story-moved-'));
  copyLibrary(root, dest);
  const moved = await Library.open(dest, tools);
  const s2 = createStore(() => moved);
  const entry = s2.getEntry(e.id);
  assert.strictEqual(entry.name, 'Lantern');
  assert.ok(fs.existsSync(path.join(dest, entry.images[0].file_path)));
  assert.ok(fs.readdirSync(path.join(dest, 'backups')).length >= 1);
  moved.close();
});

test('structured profile details, custom details and sections', async () => {
  const { store, lib } = await setup();
  const p = store.createProject({ name: 'One' });
  const e = store.createEntry({ projectId: p.id, categoryId: 'cat-characters', name: 'Mira' });

  store.setDetail(e.id, 'appearance', 'hair', 'Silver braid');
  store.setDetail(e.id, 'personality', 'traits', ['Brave', 'Stubborn', ' ']);
  store.setDetail(e.id, 'basics', 'role', 'Protagonist');
  assert.throws(() => store.setDetail(e.id, 'appearance', 'nope', 'x'), /Unknown field/);
  assert.throws(() => store.setDetail(e.id, 'not-a-section', 'hair', 'x'), /Unknown section/);

  // clearing a template field removes the row
  store.setDetail(e.id, 'basics', 'role', '');
  assert.strictEqual(store.getEntry(e.id).details.length, 2);

  const custom = store.addCustomField(e.id, 'personality', 'Favorite food');
  store.setDetail(e.id, 'personality', custom.field_key, 'Plum dumplings');
  const section = store.addSection(e.id, 'Magic');
  const spell = store.addCustomField(e.id, section.id, 'Signature spell');
  store.setDetail(e.id, section.id, spell.field_key, 'Lantern ward');
  assert.throws(() => store.setDetail(e.id, section.id, 'hair', 'x'), /only hold custom/);

  const profile = store.entryProfile(e.id);
  const titles = profile.sections.map((s) => s.title);
  assert.deepStrictEqual(titles, ['Appearance', 'Personality', 'Magic']);
  const personality = profile.sections.find((s) => s.key === 'personality');
  assert.deepStrictEqual(personality.fields.map((f) => [f.label, f.value]), [
    ['Core traits', 'Brave, Stubborn'],
    ['Favorite food', 'Plum dumplings'],
  ]);
  // AI can ask for just one section
  const only = store.entryProfile(e.id, { sections: ['appearance'] });
  assert.deepStrictEqual(only.sections.map((s) => s.key), ['appearance']);
  assert.match(store.entryProfileText(e.id), /\*\*Hair:\*\* Silver braid/);

  // search covers profile details
  assert.strictEqual(store.listEntries({ projectId: p.id, search: 'dumplings' }).length, 1);

  store.removeSection(section.id);
  assert.ok(!store.getEntry(e.id).details.some((d) => d.section_key === section.id));
  lib.close();
});

test('outfits hold their own images and survive copying', async () => {
  const { store, lib, img } = await setup();
  const p = store.createProject({ name: 'One' });
  const p2 = store.createProject({ name: 'Two' });
  const e = store.createEntry({ projectId: p.id, categoryId: 'cat-characters', name: 'Mira' });
  const gown = store.createGroup(e.id, 'Royal Gown');
  store.updateGroup(gown.id, { description: 'Midnight blue silk', usage: 'Court scenes' });
  store.importImages(e.id, [img('gown-front.png', 'G1'), img('gown-back.png', 'G2')], gown.id);
  store.importImages(e.id, [img('face.png', 'F1')]);

  let full = store.getEntry(e.id);
  assert.strictEqual(full.groups.length, 1);
  assert.strictEqual(full.groups[0].image_count, 2);
  assert.strictEqual(full.images.filter((i) => !i.group_id).length, 1);

  const loose = full.images.find((i) => !i.group_id);
  store.setImageGroup(loose.id, gown.id);
  assert.strictEqual(store.getEntry(e.id).groups[0].image_count, 3);

  const profile = store.entryProfile(e.id);
  assert.strictEqual(profile.groups_label, 'Outfits');
  assert.strictEqual(profile.groups[0].images.length, 3);

  store.setDetail(e.id, 'appearance', 'eyes', 'Grey');
  const copy = store.copyEntry(e.id, p2.id);
  assert.strictEqual(copy.groups.length, 1);
  assert.notStrictEqual(copy.groups[0].id, gown.id);
  assert.ok(copy.images.every((i) => i.group_id === copy.groups[0].id));
  assert.strictEqual(copy.details.find((d) => d.field_key === 'eyes').value, 'Grey');

  // deleting an outfit keeps its images
  store.deleteGroup(gown.id);
  full = store.getEntry(e.id);
  assert.strictEqual(full.groups.length, 0);
  assert.strictEqual(full.images.length, 3);
  assert.ok(full.images.every((i) => i.group_id === null));
  lib.close();
});

test('genre presets and hiding categories per project', async () => {
  const { store, lib } = await setup();
  const scifi = store.createProject({ name: 'Star Run', preset: 'scifi' });
  const names = store.listCategories(scifi.id).map((c) => c.id);
  assert.ok(names.includes('cat-technology') && names.includes('cat-vehicles'));
  assert.ok(!names.includes('cat-magic'));
  assert.ok(store.listCategories(scifi.id, { includeHidden: true }).find((c) => c.id === 'cat-magic').hidden);

  // hidden categories also hide their entries and globals in that category
  const ship = store.createEntry({ projectId: scifi.id, categoryId: 'cat-vehicles', name: 'Kestrel' });
  const spell = store.createEntry({ projectId: null, categoryId: 'cat-magic', name: 'Fireball' });
  assert.ok(!store.availableGlobals(scifi.id).some((e) => e.id === spell.id));
  store.setCategoryHidden(scifi.id, 'cat-vehicles', true);
  assert.ok(!store.listEntries({ projectId: scifi.id }).some((e) => e.id === ship.id));
  store.setCategoryHidden(scifi.id, 'cat-vehicles', false);
  assert.ok(store.listEntries({ projectId: scifi.id }).some((e) => e.id === ship.id));

  store.applyPreset(scifi.id, 'fantasy');
  assert.ok(store.listCategories(scifi.id).some((c) => c.id === 'cat-magic'));
  // global library always shows every category
  assert.strictEqual(store.listCategories(null).length, 11);
  lib.close();
});

test('custom category builder templates', async () => {
  const { store, lib } = await setup();
  const p = store.createProject({ name: 'One' });
  assert.throws(() => store.createCategory({ name: 'Bad', template: { sections: [] } }), /at least one section/);
  assert.throws(
    () => store.createCategory({ name: 'Bad', template: { sections: [{ title: 'A', fields: [{ label: 'Mood', type: 'select', options: '' }] }] } }),
    /needs at least one option/
  );
  const cat = store.createCategory({
    projectId: p.id,
    name: 'Gods',
    icon: '⚡',
    template: {
      sections: [
        { title: 'Identity', icon: '🪪', fields: [
          { label: 'First name', type: 'text' },
          { label: 'Last name', type: 'text' },
          { label: 'Race', type: 'ref', refCategory: 'cat-races' },
          { label: 'Domain', type: 'select', options: 'Sky, Sea, War' },
        ] },
      ],
      groups: { singular: 'Avatar' },
    },
  });
  assert.strictEqual(cat.template.sections[0].fields.length, 4);
  assert.deepStrictEqual(cat.template.sections[0].fields[3].options, ['Sky', 'Sea', 'War']);
  assert.strictEqual(cat.template.groups.plural, 'Avatars');

  const god = store.createEntry({ projectId: p.id, categoryId: cat.id, name: 'Zera' });
  const [section] = god.template.sections;
  const [first, , race] = section.fields;
  store.setDetail(god.id, section.key, first.key, 'Zera');
  store.setDetail(god.id, section.key, race.key, 'Titan');

  // removing a field keeps the text and its label
  const edited = JSON.parse(JSON.stringify(cat.template));
  edited.sections[0].fields = edited.sections[0].fields.filter((f) => f.key !== first.key);
  store.updateCategory(cat.id, { template: edited });
  const profile = store.entryProfile(god.id);
  const labels = profile.sections.flatMap((s) => s.fields.map((f) => f.label));
  assert.ok(labels.includes('First name'));
  assert.ok(labels.includes('Race'));
  assert.throws(() => store.updateCategory('cat-characters', { template: edited }), /Built-in/);
  lib.close();
});

test('race dropdown options include project and global races', async () => {
  const { store, lib } = await setup();
  const p = store.createProject({ name: 'One' });
  store.createEntry({ projectId: null, categoryId: 'cat-races', name: 'Elf' });
  store.createEntry({ projectId: p.id, categoryId: 'cat-races', name: 'Gnome' });
  const other = store.createProject({ name: 'Two' });
  store.createEntry({ projectId: other.id, categoryId: 'cat-races', name: 'Orc' });
  assert.deepStrictEqual(store.refOptions(p.id, 'cat-races').map((r) => r.name), ['Elf', 'Gnome']);
  const hero = store.createEntry({ projectId: p.id, categoryId: 'cat-characters', name: 'Mira' });
  store.setDetail(hero.id, 'basics', 'species', 'Elf');
  assert.strictEqual(store.entryProfile(hero.id, { sections: ['basics'] }).sections[0].fields[0].value, 'Elf');
  lib.close();
});
