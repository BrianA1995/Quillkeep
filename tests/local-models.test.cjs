// Local models: what is found in the models folder, and what counts as downloaded.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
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

test('old Ollama settings move to local models; the UI cannot set program paths', () => {
  const file = path.join(temp(), 'settings.json');
  fs.writeFileSync(file, JSON.stringify({ aiProvider: 'ollama', aiModel: 'llama3.1', aiUrl: 'http://localhost:11434' }));
  const s = createSettings({ file }).load();
  assert.deepStrictEqual([s.aiProvider, s.aiModel, s.aiUrl], ['local', '', '']);
  assert.deepStrictEqual(cleanPatch({ enginePath: 'C:/x/llama-server.exe', modelsDir: 'C:/x' }), {});
});
