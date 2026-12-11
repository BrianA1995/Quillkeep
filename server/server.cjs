// Web server: the same app in a browser, for a home server (e.g. Proxmox).
// Uses the same data code and actions as the desktop app (electron/handlers.cjs).
//
// Environment:
//   STORY_PASSWORD   password for signing in (required unless HOST is this computer only)
//   STORY_DATA       folder for settings (and the library, default ./data)
//   STORY_LIBRARY    use a library folder somewhere else (e.g. the desktop app's)
//   PORT             default 8080
//   HOST             default 0.0.0.0
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { Library } = require('../electron/library.cjs');
const { createStore } = require('../electron/store.cjs');
const { createSettings, publicSettings } = require('../electron/settings-core.cjs');
const { createHandlers, runHandler } = require('../electron/handlers.cjs');
const ai = require('../electron/ai.cjs');
const localModels = require('../electron/local-models.cjs');
const { version } = require('../package.json');

const DIST = path.join(__dirname, '..', 'dist');
const MAX_JSON = 20 * 1024 * 1024;
const MAX_UPLOAD = 60 * 1024 * 1024;
const SESSION_DAYS = 30;
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
  '.bmp': 'image/bmp', '.ico': 'image/x-icon', '.json': 'application/json', '.woff2': 'font/woff2',
};

// Optional: sharp makes thumbnails (installed in the Docker image). Without it, full images are shown.
let sharp = null;
try {
  sharp = require('sharp');
} catch {
  sharp = null;
}

const LOOPBACK = ['127.0.0.1', 'localhost', '::1'];

// Left-out arguments arrive marked (see encodeArgs in src/api.js) so actions keep their defaults.
const decodeArg = (a) => (a && typeof a === 'object' && a.$undefined === true && Object.keys(a).length === 1 ? undefined : a);

// Actions that only read; anything else changes the library.
const READ_ONLY = /:(list|get|data|status|refOptions|availableGlobals|candidates|profile|profileText|jobs|json|fromJson)$|^app:info$/;

// embedded: run inside the Windows app, sharing its open library, store and settings
//   { store, library: () => Library, settings, onChange }
async function startServer({ dataDir, libraryDir = null, password, port = 8080, host = '0.0.0.0', quiet = false, embedded = null }) {
  // Without a password the server only listens on this computer.
  const open = !password;
  if (open && !LOOPBACK.includes(host)) throw new Error('Set STORY_PASSWORD so the server is protected (or set HOST=127.0.0.1 to use it on this computer only).');
  const root = path.resolve(dataDir);
  fs.mkdirSync(root, { recursive: true });
  const tmpDir = embedded ? path.join(os.tmpdir(), `story-upload-${process.pid}`) : path.join(root, 'tmp');
  fs.rmSync(tmpDir, { recursive: true, force: true });
  fs.mkdirSync(tmpDir, { recursive: true });

  let lib = null;
  let store;
  let settings;
  if (embedded) {
    ({ store, settings } = embedded);
  } else {
    const libraryPath = path.resolve(libraryDir || path.join(root, 'library'));
    settings = createSettings({ file: path.join(root, 'settings.json'), defaults: { libraryPath } });
    lib = await Library.open(libraryPath, { makeThumbnail: () => null });
    store = createStore(() => lib);
  }
  const currentLib = () => (embedded ? embedded.library() : lib);
  const changed = () => embedded && embedded.onChange && embedded.onChange();
  const shared = createHandlers({ store, settings, ai });
  const handlers = {
    ...shared,
    // the browser can't change the desktop app's sharing settings
    'settings:set': (patch = {}) => shared['settings:set']({ ...patch, sharePassword: undefined, shareOnStart: undefined }),
    'app:info': () => ({
      host: 'web',
      local: open,
      version,
      libraryPath: open ? currentLib().root : 'On the server',
      settings: publicSettings(settings.load()),
    }),
  };
  const backupTimer = setInterval(() => currentLib().backupDatabase(), 24 * 60 * 60 * 1000);
  backupTimer.unref();

  // ---------- sessions: signed cookie, invalidated when the password changes ----------
  const secretFile = path.join(root, '.session-secret');
  if (!fs.existsSync(secretFile)) fs.writeFileSync(secretFile, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
  const secret = fs.readFileSync(secretFile, 'utf8').trim();
  const sign = (exp) => crypto.createHmac('sha256', secret).update(`${exp}.${password || ''}`).digest('hex');
  const makeToken = () => {
    const exp = Date.now() + SESSION_DAYS * 864e5;
    return `${exp}.${sign(exp)}`;
  };
  const same = (a, b) => {
    const x = Buffer.from(String(a));
    const y = Buffer.from(String(b));
    return x.length === y.length && crypto.timingSafeEqual(x, y);
  };
  const cookies = (req) => Object.fromEntries((req.headers.cookie || '').split(';').map((c) => c.trim().split('=')).filter((p) => p.length === 2));
  function authed(req) {
    if (open) return true;
    const [exp, sig] = String(cookies(req).story_session || '').split('.');
    return !!exp && Number(exp) > Date.now() && same(sig, sign(exp));
  }
  const secure = (req) => req.socket.encrypted || req.headers['x-forwarded-proto'] === 'https';
  const sessionCookie = (req, value, maxAge) =>
    `story_session=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure(req) ? '; Secure' : ''}`;

  const failures = new Map(); // ip -> { count, until }
  function checkLogin(req, given) {
    const ip = req.socket.remoteAddress;
    const f = failures.get(ip) || { count: 0, until: 0 };
    if (f.until > Date.now()) return { ok: false, error: 'Too many attempts. Wait a minute and try again.' };
    const hash = (s) => crypto.createHash('sha256').update(String(s)).digest();
    if (crypto.timingSafeEqual(hash(given), hash(password))) {
      failures.delete(ip);
      return { ok: true };
    }
    f.count += 1;
    if (f.count >= 5) Object.assign(f, { count: 0, until: Date.now() + 60000 });
    failures.set(ip, f);
    return { ok: false, error: 'Wrong password' };
  }

  // ---------- helpers ----------
  const send = (res, status, body, headers = {}) => {
    const data = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
    res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
    res.end(data);
  };
  const readBody = (req, limit) =>
    new Promise((resolve, reject) => {
      const chunks = [];
      let size = 0;
      req.on('data', (c) => {
        size += c.length;
        if (size > limit) {
          reject(Object.assign(new Error('Too large'), { status: 413 }));
          req.destroy();
        } else chunks.push(c);
      });
      req.on('end', () => resolve(Buffer.concat(chunks)));
      req.on('error', reject);
    });
  function serveFile(res, file, cache) {
    fs.stat(file, (err, st) => {
      if (err || !st.isFile()) return send(res, 404, { ok: false, error: 'Not found' });
      res.writeHead(200, {
        'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream',
        'Content-Length': st.size,
        'Cache-Control': cache,
      });
      fs.createReadStream(file).pipe(res);
    });
  }

  async function makeThumbnails(images) {
    if (!sharp) return;
    for (const img of images.filter((i) => !i.thumb_path)) {
      try {
        const rel = path.posix.join('thumbs', `${img.sha256}.jpg`);
        const full = currentLib().abs(rel);
        const meta = await sharp(currentLib().abs(img.file_path)).metadata();
        if (!fs.existsSync(full)) await sharp(currentLib().abs(img.file_path)).rotate().resize({ width: 480, withoutEnlargement: true }).jpeg({ quality: 82 }).toFile(full);
        store.attachThumbnail(img.file_path, rel, meta.width, meta.height);
      } catch {
        // thumbnails are optional
      }
    }
  }

  // ---------- routes ----------
  async function route(req, res) {
    const url = new URL(req.url, 'http://local');
    const p = decodeURIComponent(url.pathname);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'DENY');

    if (req.method === 'POST' && req.headers['x-story'] !== '1') return send(res, 403, { ok: false, error: 'Forbidden' }); // blocks cross-site forms

    if (p === '/api/session') return send(res, 200, { app: 'ai-story-telling', version, authenticated: authed(req) });
    if (p === '/api/login' && req.method === 'POST') {
      const { password: given } = JSON.parse((await readBody(req, 10000)).toString() || '{}');
      const result = checkLogin(req, given);
      if (!result.ok) return send(res, 401, result);
      return send(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie(req, makeToken(), SESSION_DAYS * 86400) });
    }
    if (p === '/api/logout' && req.method === 'POST') return send(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie(req, '', 0) });

    const isApi = p.startsWith('/api/') || p.startsWith('/files/');
    if (isApi && !authed(req)) return send(res, 401, { ok: false, error: 'Please sign in', auth: true });

    if (p.startsWith('/api/call/') && req.method === 'POST') {
      const channel = p.slice('/api/call/'.length);
      const fn = handlers[channel];
      if (!fn) return send(res, 404, { ok: false, error: 'This is only available in the desktop app' });
      const args = JSON.parse((await readBody(req, MAX_JSON)).toString() || '[]');
      const result = await runHandler(fn, Array.isArray(args) ? args.map(decodeArg) : []);
      if (result.ok && !READ_ONLY.test(channel)) changed();
      return send(res, 200, result);
    }

    if (p === '/api/upload' && req.method === 'POST') {
      const entryId = url.searchParams.get('entryId');
      const groupId = url.searchParams.get('groupId') || null;
      const nodeId = url.searchParams.get('nodeId'); // a story picture
      const name = path.basename(url.searchParams.get('name') || 'image').replace(/[^\w.\- ()]/g, '_') || 'image';
      const body = await readBody(req, MAX_UPLOAD);
      const dir = path.join(tmpDir, crypto.randomUUID());
      fs.mkdirSync(dir);
      try {
        fs.writeFileSync(path.join(dir, name), body);
        const file = path.join(dir, name);
        const result = await runHandler(() => (nodeId ? store.addStoryImages(nodeId, [file]) : store.importImages(entryId, [file], groupId)), []);
        if (result.ok) {
          const stored = nodeId
            ? store.storyData(url.searchParams.get('projectId')).nodes.find((n) => n.id === nodeId).pictures
            : store.getEntry(entryId).images;
          await makeThumbnails(stored.map((i) => ({ ...i })));
          changed();
        }
        return send(res, 200, result);
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }

    if (p.startsWith('/files/') && req.method === 'GET') {
      let file;
      try {
        file = currentLib().abs(p.slice('/files/'.length));
      } catch {
        return send(res, 404, { ok: false, error: 'Not found' });
      }
      return serveFile(res, file, 'private, max-age=31536000, immutable'); // names are content hashes
    }

    if (req.method === 'GET' && !isApi) {
      const file = path.join(DIST, p === '/' ? 'index.html' : p);
      if (!file.startsWith(DIST + path.sep)) return send(res, 404, { ok: false, error: 'Not found' });
      return serveFile(res, fs.existsSync(file) ? file : path.join(DIST, 'index.html'), p === '/' ? 'no-cache' : 'public, max-age=3600');
    }
    return send(res, 404, { ok: false, error: 'Not found' });
  }

  const server = http.createServer((req, res) => {
    route(req, res).catch((err) => {
      if (!res.headersSent) send(res, err.status || 400, { ok: false, error: err.status ? err.message : 'Bad request' });
      else res.end();
    });
  });
  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, host, resolve);
    });
  } catch (err) {
    clearInterval(backupTimer);
    if (lib) lib.close();
    throw err;
  }
  const shownHost = LOOPBACK.includes(host) ? 'localhost' : host;
  if (!quiet) console.log(`Quillkeep ${version} on http://${shownHost}:${server.address().port} (library: ${currentLib().root}${sharp ? '' : ', no thumbnails'})`);

  const close = () =>
    new Promise((resolve) => {
      clearInterval(backupTimer);
      server.close(() => {
        if (lib) lib.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
        resolve();
      });
      server.closeAllConnections();
    });
  return { server, port: server.address().port, close, store };
}

module.exports = { startServer };

if (require.main === module) {
  const data = process.env.STORY_DATA || path.join(__dirname, '..', 'data');
  localModels.setDefaultDir(process.env.STORY_MODELS || path.join(data, 'models'));
  startServer({
    dataDir: data,
    libraryDir: process.env.STORY_LIBRARY || null,
    password: process.env.STORY_PASSWORD,
    port: Number(process.env.PORT) || 8080,
    host: process.env.HOST || '0.0.0.0',
  })
    .then(({ close }) => {
      for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => close().then(() => process.exit(0)));
    })
    .catch((err) => {
      console.error(err.message);
      process.exit(1);
    });
}
