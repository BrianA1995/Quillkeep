// Web server: sign-in, shared actions, uploads, files, and keeping API keys private.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { startServer } = require('../server/server.cjs');
const { createHandlers } = require('../electron/handlers.cjs');

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

async function boot(t) {
  const srv = await startServer({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'story-srv-')), password: 'open sesame', port: 0, host: '127.0.0.1', quiet: true });
  const base = `http://127.0.0.1:${srv.port}`;
  let cookie = '';
  const req = async (p, { method = 'GET', body, type = 'application/json', headers = {} } = {}) => {
    const res = await fetch(base + p, { method, body, headers: { 'Content-Type': type, 'X-Story': '1', Cookie: cookie, ...headers } });
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) cookie = setCookie.split(';')[0];
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    return { status: res.status, json, text, headers: res.headers };
  };
  t.after(() => srv.close());
  const call = (channel, ...args) => req(`/api/call/${channel}`, { method: 'POST', body: JSON.stringify(args) });
  return { srv, req, call, cookie: () => cookie };
}

test('everything except the sign-in check needs the password', async (t) => {
  const { srv, req, call } = await boot(t);
  assert.strictEqual((await req('/api/session')).json.authenticated, false);
  assert.strictEqual((await call('projects:list')).status, 401);
  assert.strictEqual((await req('/files/library.db')).status, 401);
  assert.strictEqual((await req('/api/login', { method: 'POST', body: JSON.stringify({ password: 'nope' }) })).status, 401);
  // cross-site form posts (no X-Story header) are refused
  assert.strictEqual((await req('/api/login', { method: 'POST', body: '{}', headers: { 'X-Story': '' } })).status, 403);
  assert.strictEqual((await req('/api/login', { method: 'POST', body: JSON.stringify({ password: 'open sesame' }) })).status, 200);
  assert.strictEqual((await req('/api/session')).json.authenticated, true);
  assert.deepStrictEqual((await call('projects:list')).json, { ok: true, data: [] });
  await req('/api/logout', { method: 'POST', body: '{}' });
  assert.strictEqual((await call('projects:list')).status, 401);
});

test('shared actions, image upload and file serving work over HTTP', async (t) => {
  const { srv, req, call, cookie } = await boot(t);
  await req('/api/login', { method: 'POST', body: JSON.stringify({ password: 'open sesame' }) });
  const project = (await call('projects:create', { name: 'Web Saga' })).json.data;
  const entry = (await call('entries:create', { projectId: project.id, categoryId: 'cat-characters', name: 'Mira' })).json.data;
  const up = await req(`/api/upload?entryId=${entry.id}&name=${encodeURIComponent('front view.png')}`, { method: 'POST', body: PNG, type: 'application/octet-stream' });
  assert.deepStrictEqual(up.json, { ok: true, data: { imported: 1, errors: [], ids: up.json.data.ids } });
  assert.strictEqual(up.json.data.ids.length, 1);
  const img = (await call('entries:get', entry.id)).json.data.images[0];
  assert.strictEqual(img.original_name, 'front view.png');
  const file = await req(`/files/${img.file_path}`);
  assert.strictEqual(file.status, 200);
  assert.strictEqual(file.headers.get('content-type'), 'image/png');
  // a raw request, since fetch would tidy the ".." away before sending
  const raw = (p) =>
    new Promise((resolve) =>
      require('http').get({ host: '127.0.0.1', port: srv.port, path: p, headers: { Cookie: cookie() } }, (r) => {
        let body = '';
        r.on('data', (c) => (body += c));
        r.on('end', () => resolve({ status: r.statusCode, body }));
      })
    );
  for (const attempt of ['/files/../settings.json', '/files/..%2fsettings.json', '/files/..%5csettings.json', '/files/../.session-secret']) {
    const r = await raw(attempt);
    assert.ok(!r.body.includes('aiProvider') && !/^[0-9a-f]{64}$/.test(r.body.trim()), attempt);
  }
  assert.strictEqual((await raw('/files/..%2fsettings.json')).status, 404);
  assert.ok(!(await req('/settings.json')).text.includes('aiKeys')); // only the app's own files are served
  assert.match((await call('library:change')).json.error, /desktop app/);
  // a left-out argument keeps the action's default instead of becoming null
  const cats = await req('/api/call/categories:list', { method: 'POST', body: JSON.stringify([project.id, { $undefined: true }]) });
  assert.strictEqual(cats.json.ok, true, cats.json.error);
  assert.ok(cats.json.data.length > 0);
  assert.strictEqual((await call('entries:get', 'missing')).json.ok, false);
});

test('API keys are saved on the server but never sent to the browser', async (t) => {
  const { srv, req, call } = await boot(t);
  await req('/api/login', { method: 'POST', body: JSON.stringify({ password: 'open sesame' }) });
  const saved = (await call('settings:set', { aiProvider: 'anthropic', aiKeys: { anthropic: 'sk-ant-secret-1234' } })).json.data;
  assert.strictEqual(saved.aiKeys.anthropic, '••••1234');
  const info = (await call('app:info')).json.data;
  assert.ok(!JSON.stringify(info).includes('secret'));
  assert.strictEqual(info.settings.aiProvider, 'anthropic');
  assert.ok(info.settings.aiProviders.anthropic);
  const removed = (await call('settings:set', { aiKeys: { anthropic: '' } })).json.data;
  assert.deepStrictEqual(removed.aiKeys, {});
  // AI stays off until switched on
  assert.match((await call('ai:ask', { projectId: null, contextIds: [], instruction: 'hi' })).json.error, /switched off/);
});

test('the desktop preload allows exactly the shared actions plus desktop ones', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'electron', 'preload.cjs'), 'utf8');
  const listed = [...src.slice(src.indexOf('CHANNELS'), src.indexOf('];')).matchAll(/'([\w:]+)'/g)].map((m) => m[1]);
  const shared = Object.keys(createHandlers({ store: {}, settings: {}, ai: {} }));
  const desktop = ['app:info', 'desktop:connectServer', 'desktop:webStatus', 'desktop:openWeb', 'desktop:shareWeb', 'desktop:stopWeb', 'desktop:openGuide', 'desktop:openModelsDir', 'desktop:chooseModelsDir', 'desktop:chooseEngine', 'library:change', 'library:openFolder', 'library:backup', 'images:pick', 'images:import', 'images:showInFolder', 'images:openExternal', 'storyImages:pick', 'storyImages:import'];
  assert.deepStrictEqual([...new Set(listed)].sort(), [...new Set([...shared, ...desktop])].sort());
});


test('without a password the server only runs on this computer and needs no sign-in', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'story-local-'));
  await assert.rejects(startServer({ dataDir: dir, port: 0, host: '0.0.0.0', quiet: true }), /STORY_PASSWORD/);
  const lib = fs.mkdtempSync(path.join(os.tmpdir(), 'story-lib-'));
  const srv = await startServer({ dataDir: dir, libraryDir: lib, port: 0, host: '127.0.0.1', quiet: true });
  t.after(() => srv.close());
  const res = await fetch(`http://127.0.0.1:${srv.port}/api/call/app:info`, { method: 'POST', headers: { 'X-Story': '1' }, body: '[]' });
  const info = (await res.json()).data;
  assert.strictEqual(info.local, true);
  assert.strictEqual(info.libraryPath, path.resolve(lib));
  assert.ok(fs.existsSync(path.join(lib, 'library.db')));
});

test('a library can only be open in one program at a time', async () => {
  const { spawnSync } = require('child_process');
  const { Library } = require('../electron/library.cjs');
  const lib = fs.mkdtempSync(path.join(os.tmpdir(), 'story-lock-'));
  const first = await Library.open(lib, {});
  const code = `require(${JSON.stringify(path.join(__dirname, '..', 'electron', 'library.cjs'))}).Library.open(${JSON.stringify(lib)}, {})` +
    `.then(() => process.exit(0), (e) => { console.error(e.message); process.exit(3); })`;
  const other = spawnSync(process.execPath, ['-e', code], { encoding: 'utf8' });
  assert.strictEqual(other.status, 3);
  assert.match(other.stderr, /already open/);
  first.close();
  assert.ok(!fs.existsSync(path.join(lib, 'library.lock')));
});
