// Camera angles in reference notes must not end up in the story.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Library } = require('../electron/library.cjs');
const { createStore } = require('../electron/store.cjs');
const providers = require('../electron/ai-providers.cjs');
const style = require('../electron/ai-style.cjs');
const ai = require('../electron/ai.cjs');

test('angle wording is taken out of notes and spotted in story text', () => {
  assert.strictEqual(style.scrub('Front view: a white sweater. From the side, long hair. Back view of the jeans.'), 'a white sweater. long hair. the jeans.');
  assert.strictEqual(style.scrub('Front: a red bodice. Back: laced tight.'), 'a red bodice. laced tight.');
  assert.strictEqual(style.scrub('She waits at the back door, side by side with him.'), 'She waits at the back door, side by side with him.');
  assert.ok(style.viewTalk('From the front, she looked calm. The side view showed more.') === 2);
  assert.strictEqual(style.viewTalk('He shouted from the back of the room and took in the view.'), 0);
});

test('story text that talks about views is rewritten once, and card pictures stay out of writing', async (t) => {
  const lib = await Library.open(fs.mkdtempSync(path.join(os.tmpdir(), 'story-style-')), { makeThumbnail: () => ({ width: 1, height: 1, data: Buffer.from('t'), ext: '.jpg' }) });
  const s = createStore(() => lib);
  const p = s.createProject({ name: 'Saga', preset: 'fantasy' });
  const node = s.createStoryNode({ projectId: p.id, title: 'Chapter 1' });
  const card = s.createEntry({ projectId: p.id, categoryId: 'cat-characters', name: 'Mira' });
  const file = path.join(lib.root, 'a.png');
  fs.writeFileSync(file, 'x');
  const [image] = s.importImages(card.id, [file]).ids;
  s.updateImage(image, { view_label: 'Back view' });

  const real = providers.chat;
  const asked = [];
  providers.chat = async (_settings, messages) => {
    asked.push(messages);
    return asked.length === 1 ? JSON.stringify({ reply: 'ok', actions: [{ type: 'story_append', text: 'The back view showed her coat.' }] }) : 'Her coat swung as she left.';
  };
  t.after(() => {
    providers.chat = real;
  });
  // "backstory" keeps the full prompt, with the card as JSON
  const res = await ai.ask(s, { aiProvider: 'local', aiStory: 'edit', aiCards: 'edit' }, { projectId: p.id, contextIds: [card.id], nodeId: node.id, instruction: 'Write a scene about her backstory' });
  assert.ok(asked[0][0].content.includes('"name":"Mira"') && !asked[0][0].content.includes('Back view'));
  assert.strictEqual(res.proposals[0].value, 'Her coat swung as she left.');
  assert.strictEqual(asked.length, 2);

  // "the picture" in a writing request is not the card's pictures
  const settings = { aiProvider: 'local', aiStory: 'edit', aiCards: 'edit' };
  const request = { projectId: p.id, contextIds: [card.id], nodeId: node.id };
  asked.length = 0;
  await ai.ask(s, settings, { ...request, instruction: 'Write her backstory from the picture' });
  assert.ok(!asked[0][0].content.includes('Back view'));

  // unticked, writing is told card notes are looks only; ticked, it only chats
  asked.length = 0;
  await ai.ask(s, settings, { ...request, instruction: 'Write a scene where she leaves' });
  assert.ok(asked[0][0].content.includes('They are not the scene'));
  const chatted = await ai.ask(s, settings, { ...request, withPictures: true, instruction: 'Write a scene where she leaves' });
  assert.strictEqual(chatted.proposals.length, 0);
  assert.match(chatted.note || chatted.reply, /nothing was written|no card pictures/);
  lib.close();
});
