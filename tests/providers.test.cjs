// How requests are sent to the AI services.
const test = require('node:test');
const assert = require('node:assert');
const providers = require('../electron/ai-providers.cjs');

test('real OpenAI is asked with max_completion_tokens, other services with max_tokens', async (t) => {
  const bodies = [];
  t.mock.method(global, 'fetch', async (url, init) => {
    bodies.push([String(url), JSON.parse(init.body)]);
    return { ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: { content: '{}' } }] }) };
  });
  await providers.chat({ aiProvider: 'openai', aiKeys: { openai: 'k' }, aiModel: 'm' }, [{ role: 'user', content: 'hi' }]);
  await providers.chat({ aiProvider: 'compatible', aiUrl: 'http://localhost:1/v1', aiModel: 'm' }, [{ role: 'user', content: 'hi' }]);
  assert.ok('max_completion_tokens' in bodies[0][1] && !('max_tokens' in bodies[0][1]));
  assert.ok('max_tokens' in bodies[1][1]);
});
