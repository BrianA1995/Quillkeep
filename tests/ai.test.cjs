// AI assistant safety tests: the AI can only see and change entries in its context.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Library } = require('../electron/library.cjs');
const { createStore } = require('../electron/store.cjs');
const ai = require('../electron/ai.cjs');

const tools = { makeThumbnail: () => ({ width: 10, height: 20, data: Buffer.from('t'), ext: '.jpg' }) };

async function setup() {
  const lib = await Library.open(fs.mkdtempSync(path.join(os.tmpdir(), 'story-ai-')), tools);
  const s = createStore(() => lib);
  const p = s.createProject({ name: 'Saga', preset: 'fantasy' });
  const mk = (name) => s.createEntry({ projectId: p.id, categoryId: 'cat-characters', name });
  return { lib, s, p, kael: mk('Kael'), borin: mk('Borin'), secret: mk('Secret Villain') };
}

test('prompt only contains entries in context', async () => {
  const { lib, s, p, kael, borin, secret } = await setup();
  s.setDetail(secret.id, 'personality', 'fears', 'SPIDERS-XYZ');
  s.addLink(kael.id, secret.id, 'enemy');
  s.addLink(kael.id, borin.id, 'nephew');
  const msgs = ai.buildMessages(s, { projectId: p.id, contextIds: [kael.id, borin.id], notes: 'dark tone', instruction: 'hi' });
  const text = msgs.map((m) => m.content).join('\n');
  assert.ok(text.includes('Kael') && text.includes('Borin') && text.includes('dark tone'));
  assert.ok(!text.includes('Secret Villain') && !text.includes('SPIDERS-XYZ'));
  assert.ok(text.includes('nephew') && !text.includes('enemy'));
  lib.close();
});

test('changes outside the context are blocked; approved ones are applied', async () => {
  const { lib, s, p, kael, borin, secret } = await setup();
  const raw = JSON.stringify({
    reply: 'Done',
    actions: [
      { type: 'update', entry: kael.id, changes: [{ section: 'personality', field: 'fears', value: 'Fire' }, { section: 'nope', field: 'x', value: 1 }] },
      { type: 'update', entry: secret.id, changes: [{ section: 'personality', field: 'fears', value: 'hacked' }] },
      { type: 'link', from: borin.id, to: kael.id, role: 'uncle' },
      { type: 'link', from: secret.id, to: kael.id, role: 'spy' },
      { type: 'create', ref: 'new1', category: 'cat-characters', name: 'Aunt Hilde', summary: 'Borin’s wife', changes: [{ section: 'personality', field: 'traits', value: 'Kind, Stubborn' }] },
      { type: 'link', from: 'new1', to: borin.id, role: 'wife' },
    ],
  });
  const res = ai.validate(s, raw, [kael.id, borin.id], p.id);
  assert.strictEqual(res.rejected.length, 3); // bad field, secret update, secret link
  assert.deepStrictEqual(res.proposals.map((x) => x.type).sort(), ['create', 'link', 'link', 'update']);
  const create = res.proposals.find((x) => x.type === 'create');
  assert.deepStrictEqual(create.changes[0].value, ['Kind', 'Stubborn']);

  const selection = Object.fromEntries(res.proposals.map((x) => [x.id, true]));
  const out = ai.apply(s, p.id, res.proposals, selection);
  assert.strictEqual(out.created.length, 1);
  const k = s.getEntry(kael.id);
  assert.ok(k.details.some((d) => d.field_key === 'fears' && d.value === 'Fire'));
  assert.ok(k.backlinks.some((l) => l.role === 'uncle'));
  assert.ok(!s.getEntry(secret.id).details.some((d) => d.value === 'hacked'));
  assert.ok(s.getEntry(out.created[0]).links.some((l) => l.role === 'wife'));
  lib.close();
});

test('unapproved create also skips its links; partial field approval', async () => {
  const { lib, s, p, kael } = await setup();
  const res = ai.validate(s, {
    reply: '',
    actions: [
      { type: 'update', entry: kael.id, changes: [{ section: 'personality', field: 'fears', value: 'A' }, { section: 'personality', field: 'flaws', value: 'B' }] },
      { type: 'create', ref: 'n', category: 'cat-characters', name: 'X' },
      { type: 'link', from: 'n', to: kael.id, role: 'r' },
    ],
  }, [kael.id], p.id);
  const upd = res.proposals.find((x) => x.type === 'update');
  const link = res.proposals.find((x) => x.type === 'link');
  ai.apply(s, p.id, res.proposals, { [upd.id]: [1], [link.id]: true });
  const k = s.getEntry(kael.id);
  assert.ok(!k.details.some((d) => d.value === 'A'));
  assert.ok(k.details.some((d) => d.value === 'B'));
  assert.strictEqual(k.backlinks.length, 0);
  assert.strictEqual(s.listEntries({ projectId: p.id }).length, 3);
  lib.close();
});

test('cards round-trip through JSON; pasted JSON becomes reviewable changes', async () => {
  const { lib, s, p, kael } = await setup();
  s.setDetail(kael.id, 'personality', 'traits', ['Brave']);
  const outfit = s.createGroup(kael.id, 'Scout Leathers');
  const card = require('../electron/card-json.cjs').cardJson(s, kael.id);
  assert.deepStrictEqual(card.fields.personality.traits, ['Brave']);
  assert.strictEqual(card.fields.personality.fears, ''); // empty fields are listed too
  assert.strictEqual(card.groups[0].name, 'Scout Leathers');

  card.fields.personality.fears = 'Deep water';
  card.fields.personality.traits = ['Brave']; // unchanged: not proposed
  card.groups[0].description = 'Worn brown leather';
  card.fields.nope = { x: 'y' };
  const res = ai.proposalsFromJson(s, p.id, kael.id, JSON.stringify(card));
  const update = res.proposals.find((x) => x.type === 'update');
  assert.deepStrictEqual(update.changes.map((c) => c.field), ['fears']);
  assert.ok(res.proposals.some((x) => x.type === 'group' && x.groupId === outfit.id));
  assert.ok(res.rejected.some((r) => r.includes('nope.x')));
  ai.apply(s, p.id, res.proposals, ai.selectAll(res.proposals));
  const after = s.getEntry(kael.id);
  assert.ok(after.details.some((d) => d.field_key === 'fears' && d.value === 'Deep water'));
  assert.strictEqual(after.groups[0].description, 'Worn brown leather');
  assert.strictEqual(ai.proposalsFromJson(s, p.id, kael.id, require('../electron/card-json.cjs').cardJson(s, kael.id)).proposals.length, 0);
  assert.throws(() => ai.proposalsFromJson(s, p.id, kael.id, '{oops'), /valid JSON/);
  lib.close();
});

test('filling a card from pictures sends the pictures and only touches that card', async () => {
  const { lib, s, p, kael, borin } = await setup();
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'story-img-')), 'kael.png');
  fs.writeFileSync(file, Buffer.from('89504e470d0a1a0a0000', 'hex'));
  const { ids } = s.importImages(kael.id, [file]);
  const providers = require('../electron/ai-providers.cjs');
  const real = providers.chat;
  let sent;
  providers.chat = async (_settings, messages) => {
    sent = messages;
    return JSON.stringify({
      reply: 'Filled in his looks.',
      card: { fields: { appearance: { hair: 'Black, shaggy' } } },
      images: [{ id: ids[0], description: 'A young scout in leathers', tags: ['scout', 'leather'] }, { id: 'someone-else', description: 'x' }],
    });
  };
  try {
    const res = await ai.fillFromImages(s, {}, { projectId: p.id, entryId: kael.id });
    assert.strictEqual(sent[1].images.length, 1);
    assert.ok(sent[0].content.includes('This card is a CHARACTER'));
    assert.strictEqual(sent[1].images[0].mediaType, 'image/png');
    assert.ok(sent[1].content.includes(ids[0]));
    assert.ok(!JSON.stringify(sent).includes('Borin'));
    assert.deepStrictEqual(res.proposals.map((x) => x.type), ['update', 'image']);
    assert.strictEqual(res.rejected.length, 1);
    ai.apply(s, p.id, res.proposals, ai.selectAll(res.proposals));
    const img = s.getImage(ids[0]);
    assert.strictEqual(img.ai_description, 'A young scout in leathers');
    assert.deepStrictEqual(JSON.parse(img.ai_tags), ['scout', 'leather']);
    assert.ok(s.getEntry(kael.id).details.some((d) => d.field_key === 'hair' && d.value === 'Black, shaggy'));
    assert.strictEqual(s.getEntry(borin.id).details.length, 0);
  } finally {
    providers.chat = real;
  }
  lib.close();
});

test('chatting about pictures sends them as plain text and proposes nothing', async () => {
  const { lib, s, p, kael } = await setup();
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'story-img-')), 'kael.png');
  fs.writeFileSync(file, Buffer.from('89504e470d0a1a0a0000', 'hex'));
  s.importImages(kael.id, [file]);
  const providers = require('../electron/ai-providers.cjs');
  const real = providers.chat;
  let sent, options;
  providers.chat = async (_settings, messages, opts) => {
    sent = messages;
    options = opts;
    return 'A young scout.';
  };
  try {
    const res = await ai.ask(s, {}, { projectId: p.id, contextIds: [kael.id], instruction: 'Describe it', withPictures: true });
    const { note, ...rest } = res;
    assert.match(note, /nothing was written/);
    assert.deepStrictEqual(rest, { reply: 'A young scout.', proposals: [], rejected: [] });
    assert.deepStrictEqual(options, { json: false });
    assert.strictEqual(sent.at(-1).images.length, 1);
    assert.ok(!JSON.stringify(sent).includes('Secret Villain'));
  } finally {
    providers.chat = real;
  }
  lib.close();
});
