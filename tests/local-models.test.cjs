// Local models: what is found in the models folder, and what counts as downloaded.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const local = require('../electron/local-models.cjs');
const { createSettings, cleanPatch } = require('../electron/settings-core.cjs');

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'story-models-'));
const put = (root, rel) => {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, 'x');
  return file;
};

test('finds model folders, their picture files and loose models; skips the engine', () => {
  const dir = temp();
  put(dir, 'Seer/model.gguf');
  put(dir, 'Seer/mmproj-F16.gguf');
  put(dir, 'Publisher/Writer/writer.gguf');
  put(dir, 'loose.gguf');
  put(dir, 'llama.cpp/not-a-model.gguf');
  put(dir, 'Partial/model.gguf.part');
  const found = local.scan({ modelsDir: dir });
  assert.deepStrictEqual(found.map((m) => [m.id, m.vision]), [['loose', false], ['Publisher/Writer', false], ['Seer', true]]);
});

test('a suggested model is listed as not downloaded until every file is there', () => {
  const dir = temp();
  const item = local.CATALOG[0];
  const state = () => local.status({ modelsDir: dir, aiModel: item.id }).local.list.find((m) => m.id === item.id).downloaded;
  assert.strictEqual(local.status({ modelsDir: dir }).local.list.length, local.CATALOG.length);
  assert.strictEqual(state(), false);
  put(dir, `${item.id}/${item.files[0].name}`);
  assert.strictEqual(state(), false);
  put(dir, `${item.id}/${item.files[1].name}`);
  assert.strictEqual(state(), true);
});

test('the engine is found in the models folder, and only a llama-server file is accepted', () => {
  const dir = temp();
  const name = process.platform === 'win32' ? 'llama-server.exe' : 'llama-server';
  assert.strictEqual(local.findEngine({ modelsDir: dir }), null);
  const engine = put(dir, `llama.cpp/${name}`);
  assert.strictEqual(local.findEngine({ modelsDir: dir }), engine);
  assert.strictEqual(local.findEngine({ modelsDir: dir, enginePath: put(dir, 'other.exe') }), null);
});

test('the downloaded engine is checked, unpacked and then found', { skip: process.platform !== 'win32' }, async () => {
  const dir = temp();
  const source = temp();
  put(source, 'llama-server.exe');
  const zip = path.join(temp(), 'engine.zip');
  execFileSync(path.join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-a', '-cf', zip, '-C', source, 'llama-server.exe']);
  const body = fs.readFileSync(zip);
  const server = http.createServer((req, res) => res.end(body));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const file = { name: 'engine.zip', size: body.length, url: `http://127.0.0.1:${server.address().port}/engine.zip` };
  const run = async (sha256) => {
    const job = local.installEngine({ modelsDir: dir }, () => {}, [{ ...file, sha256 }]);
    while (job.state === 'running') await new Promise((r) => setTimeout(r, 20));
    return job;
  };
  try {
    const bad = await run('0'.repeat(64));
    assert.match(bad.message, /checksum/);
    assert.strictEqual(local.findEngine({ modelsDir: dir }), null);
    const good = await run(crypto.createHash('sha256').update(body).digest('hex'));
    assert.strictEqual(good.state, 'done', good.message);
    assert.ok(local.findEngine({ modelsDir: dir }));
    assert.ok(!fs.existsSync(path.join(dir, '.engine-download')));
  } finally {
    server.close();
  }
});

test('old Ollama settings move to local models; the UI cannot set program paths', () => {
  const file = path.join(temp(), 'settings.json');
  fs.writeFileSync(file, JSON.stringify({ aiProvider: 'ollama', aiModel: 'llama3.1', aiUrl: 'http://localhost:11434' }));
  const s = createSettings({ file }).load();
  assert.deepStrictEqual([s.aiProvider, s.aiModel, s.aiUrl], ['local', '', '']);
  assert.deepStrictEqual(cleanPatch({ enginePath: 'C:/x/llama-server.exe', modelsDir: 'C:/x' }), {});
});

test('a Mistral Nemo model file with no chat template in it is recognised, so it gets one of ours', () => {
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gguf-'));
  const write = (name, text) => {
    const file = path.join(dir, name);
    fs.writeFileSync(file, Buffer.from(`GGUF....tokenizer.ggml.pre.....${text}....`));
    return file;
  };
  const { lacksMistralTemplate } = require('../electron/local-models.cjs');
  assert.strictEqual(lacksMistralTemplate(write('a.gguf', 'tekken')), true);
  assert.strictEqual(lacksMistralTemplate(write('b.gguf', 'tekken....tokenizer.chat_template....{{ x }}')), false);
  assert.strictEqual(lacksMistralTemplate(write('c.gguf', 'qwen2')), false);
});
