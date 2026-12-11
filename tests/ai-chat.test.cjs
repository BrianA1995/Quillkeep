// Saved conversations, the chat memory limit, compaction and tagged outfits.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Library } = require('../electron/library.cjs');
const { createStore } = require('../electron/store.cjs');
const providers = require('../electron/ai-providers.cjs');
const chats = require('../electron/ai-chat.cjs');
const ai = require('../electron/ai.cjs');

const tools = { makeThumbnail: () => ({ width: 1, height: 1, data: Buffer.from('t'), ext: '.jpg' }) };

async function setup() {
  const lib = await Library.open(fs.mkdtempSync(path.join(os.tmpdir(), 'story-chat-')), tools);
  const s = createStore(() => lib);
  const p = s.createProject({ name: 'Saga', preset: 'fantasy' });
  return { lib, s, p };
}

const turn = (i, size = 10) => ({ role: i % 2 ? 'assistant' : 'user', content: `${i}:`.padEnd(size, 'x') });

test('conversations are saved per project and removed with it', async () => {
  const { lib, s, p } = await setup();
  const messages = [{ role: 'user', content: 'Hello' }];
  const first = s.saveChat({ projectId: p.id, title: 'Hello', messages });
  const second = s.saveChat({ projectId: p.id, title: 'Other', messages });
  const global = s.saveChat({ title: 'Global', messages });
  s.saveChat({ id: first, projectId: p.id, title: 'Hello', messages: [...messages, { role: 'assistant', content: 'Hi' }], summary: 'S', summarized: 1 });
  assert.deepStrictEqual(s.listChats(p.id).map((c) => c.id).sort(), [first, second].sort());
  assert.deepStrictEqual(s.listChats().map((c) => c.id), [global]);
  const saved = s.getChat(first);
  assert.deepStrictEqual([saved.messages.length, saved.summary, saved.summarized], [2, 'S', 1]);
  s.deleteChat(second);
  s.deleteProject(p.id);
  assert.throws(() => s.getChat(first), /Chat/);
  lib.close();
});

test('past the limit the oldest messages are left out', () => {
  const history = Array.from({ length: 10 }, (_, i) => turn(i, 100));
  const { turns, dropped } = chats.recent(history, 350);
  // three fit, but the first must be the writer's
  assert.deepStrictEqual(turns.map((m) => m.content.slice(0, 2)), ['8:', '9:']);
  assert.strictEqual(dropped, 8);
  assert.strictEqual(chats.recent(history, 5000).dropped, 0);
  assert.strictEqual(chats.recent([turn(0), turn(2)], 100).turns.length, 1);
});

test('compacting folds old messages into a summary the next request carries', async (t) => {
  const { lib, s, p } = await setup();
  const real = providers.chat;
  let asked;
  providers.chat = async (_settings, messages) => {
    asked = messages;
    return `<think>hm</think>- likes short sentences ${'y'.repeat(3000)}`;
  };
  t.after(() => {
    providers.chat = real;
  });
  const settings = { aiProvider: 'local' };
  const { summary } = await ai.compact(settings, { summary: 'old fact', history: [turn(0), turn(1)] });
  assert.match(asked[1].content, /Summary so far[^\n]*\nold fact\n\nThe chat:\nWriter: 0:x+\nAssistant: 1:x+/);
  assert.ok(summary.startsWith('- likes short') && summary.length === ai.memory(settings).summary);
  const messages = ai.buildMessages(s, { projectId: p.id, contextIds: [], instruction: 'hi', summary: 'old fact', history: [turn(0), turn(1)] });
  assert.match(messages[0].content, /EARLIER IN THIS CHAT \(summary\):\nold fact/);
  assert.strictEqual(messages.length, 4);
  lib.close();
});

test('a tagged outfit is the one the AI is told to use', async () => {
  const { lib, s, p } = await setup();
  const kael = s.createEntry({ projectId: p.id, categoryId: 'cat-characters', name: 'Kael' });
  const winter = s.createGroup(kael.id, 'Winter cloak');
  s.updateGroup(winter.id, { description: 'Heavy grey wool' });
  const feast = s.createGroup(kael.id, 'Feast clothes');
  s.updateGroup(feast.id, { description: 'Red silk' });
  const wearing = { [kael.id]: winter.id };
  const request = { projectId: p.id, contextIds: [kael.id], instruction: 'hi', wearing };
  const full = ai.buildMessages(s, request)[0].content;
  assert.match(full, /TAGGED BY THE WRITER[^\n]*\n- Kael: outfit “Winter cloak”: Heavy grey wool/);
  // the short writing prompt drops the other outfits altogether
  const written = { top: true, sections: [] };
  const short = ai.buildStoryMessages(s, request, written, 24000).at(-1).content;
  assert.ok(short.includes('Winter cloak') && !short.includes('Red silk'));
  // with nothing tagged, only an outfit the writer names is described
  const unnamed = ai.buildStoryMessages(s, { ...request, wearing: {} }, written, 24000).at(-1).content;
  assert.ok(!unnamed.includes('Red silk') && !unnamed.includes('grey wool'));
  const named = ai.buildStoryMessages(s, { ...request, wearing: {}, instruction: 'He puts on his feast clothes' }, written, 24000).at(-1).content;
  assert.ok(named.includes('Red silk') && !named.includes('grey wool'));
  // a tag for a card that isn't in context says nothing about it
  assert.ok(!ai.buildMessages(s, { ...request, contextIds: [] })[0].content.includes('Winter cloak'));
  lib.close();
});

test('deleted cards the panel still remembers do not stop a request', async (t) => {
  const { lib, s, p } = await setup();
  const kael = s.createEntry({ projectId: p.id, categoryId: 'cat-characters', name: 'Kael' });
  const real = providers.chat;
  providers.chat = async () => JSON.stringify({ reply: 'Hello', actions: [] });
  t.after(() => {
    providers.chat = real;
  });
  const res = await ai.ask(s, { aiProvider: 'local' }, { projectId: p.id, contextIds: ['gone-card', kael.id], instruction: 'hi' });
  assert.deepStrictEqual([res.reply, res.missing], ['Hello', ['gone-card']]);
  lib.close();
});
