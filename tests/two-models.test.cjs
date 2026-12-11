// Pictures can go to one model and writing to another.
const test = require('node:test');
const assert = require('node:assert');
const providers = require('../electron/ai-providers.cjs');

test('requests with pictures use the picture model, the rest the main one', async (t) => {
  const real = global.fetch;
  const used = [];
  global.fetch = async (_url, options) => {
    used.push(JSON.parse(options.body).model);
    return { ok: true, text: async () => JSON.stringify({ choices: [{ message: { content: 'ok' } }] }) };
  };
  t.after(() => {
    global.fetch = real;
  });
  const text = [{ role: 'user', content: 'hi' }];
  const picture = [{ role: 'user', content: 'what is this', images: [{ data: 'eA==', mediaType: 'image/png' }] }];

  const two = { aiProvider: 'compatible', aiModel: 'writer', aiVisionModel: 'looker' };
  await providers.chat(two, text);
  await providers.chat(two, picture);
  const one = { aiProvider: 'compatible', aiModel: 'writer', aiVisionModel: '' };
  await providers.chat(one, picture);
  assert.deepStrictEqual(used, ['writer', 'looker', 'writer']);
  assert.ok(providers.separateVision(two) && !providers.separateVision(one));
});
