// Local AI: finds GGUF models in the models folder, downloads the suggested
// ones, and starts and stops llama.cpp's llama-server to run them. Nothing
// here needs Electron, so the web server uses it too.
const fs = require('fs');
const path = require('path');
const net = require('net');
const crypto = require('crypto');
const { spawn } = require('child_process');

const ENGINE_NAME = process.platform === 'win32' ? 'llama-server.exe' : 'llama-server';
const ENGINE_DIR = 'llama.cpp'; // inside the models folder
const IDLE_SECONDS = 1800; // free the graphics memory after half an hour unused

const hf = (repo, file, size) => ({ name: file, url: `https://huggingface.co/${repo}/resolve/main/${file}`, size });

// Suggested models. Each downloads into its own folder, named by id.
const CATALOG = [
  {
    id: 'Qwen3.5-9B',
    label: 'Qwen 3.5 9B',
    note: 'The best all-round choice for a 12 GB graphics card.',
    files: [
      hf('unsloth/Qwen3.5-9B-GGUF', 'Qwen3.5-9B-Q4_K_M.gguf', 5680522464),
      hf('unsloth/Qwen3.5-9B-GGUF', 'mmproj-F16.gguf', 918166080),
    ],
  },
  {
    id: 'Qwen3.5-9B-Unrestricted',
    label: 'Qwen 3.5 9B Unrestricted',
    note: 'The same model with its refusals removed (“abliterated”, by a community publisher).',
    files: [
      hf('mradermacher/Huihui-Qwen3.5-9B-abliterated-GGUF', 'Huihui-Qwen3.5-9B-abliterated.Q4_K_M.gguf', 5627045248),
      hf('mradermacher/Huihui-Qwen3.5-9B-abliterated-GGUF', 'Huihui-Qwen3.5-9B-abliterated.mmproj-f16.gguf', 918166016),
    ],
  },
  {
    id: 'Qwen3.5-4B',
    label: 'Qwen 3.5 4B',
    note: 'Smaller and quicker, for computers with less memory. Less detailed.',
    files: [
      hf('unsloth/Qwen3.5-4B-GGUF', 'Qwen3.5-4B-Q4_K_M.gguf', 2740937888),
      hf('unsloth/Qwen3.5-4B-GGUF', 'mmproj-F16.gguf', 672423616),
    ],
  },
];

let defaultDir = path.join(__dirname, '..', 'models');
const setDefaultDir = (dir) => {
  defaultDir = dir;
};
const modelsDir = (settings = {}) => path.resolve(settings.modelsDir || defaultDir);

const entries = (dir) => {
  try {
    return fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
};

// ---------- Finding models ----------
// A model is a folder holding a .gguf file; an "mmproj" file beside it lets the
// model see pictures. Loose .gguf files in the models folder also count.
function scan(settings) {
  const root = modelsDir(settings);
  const found = [];
  const add = (id, dir, files) => {
    const projector = files.find((f) => /mmproj/i.test(f));
    // a model split into parts is opened by its first part
    const main = files.filter((f) => !/mmproj/i.test(f) && !/-(?!00001)\d{5}-of-\d{5}\.gguf$/i.test(f)).sort()[0];
    if (!main) return;
    const wanted = CATALOG.find((c) => c.id === id);
    if (wanted && wanted.files.some((f) => !fs.existsSync(path.join(dir, f.name)))) return; // half downloaded
    const size = files.reduce((n, f) => n + fs.statSync(path.join(dir, f)).size, 0);
    found.push({ id, vision: !!projector, size, file: path.join(dir, main), mmproj: projector ? path.join(dir, projector) : null });
  };
  const walk = (dir, depth) => {
    const list = entries(dir);
    const ggufs = list.filter((e) => !e.isDirectory() && /\.gguf$/i.test(e.name)).map((e) => e.name);
    const id = path.relative(root, dir).split(path.sep).join('/');
    if (depth === 0) for (const f of ggufs.filter((x) => !/mmproj/i.test(x))) add(f.replace(/\.gguf$/i, ''), dir, [f]);
    else if (ggufs.length) add(id, dir, ggufs);
    // two levels deep also reads LM Studio's publisher\model folders
    if (depth < 2) for (const e of list) if (e.isDirectory() && e.name !== ENGINE_DIR) walk(path.join(dir, e.name), depth + 1);
  };
  walk(root, 0);
  return found.sort((a, b) => a.id.localeCompare(b.id));
}

// ---------- The engine ----------
// LLAMA_SERVER, then the one chosen in Preferences, then models/llama.cpp.
function findEngine(settings = {}) {
  const chosen = process.env.LLAMA_SERVER || settings.enginePath;
  if (chosen) return path.basename(chosen).toLowerCase() === ENGINE_NAME && fs.existsSync(chosen) ? chosen : null;
  const dir = path.join(modelsDir(settings), ENGINE_DIR);
  const folders = [dir, ...entries(dir).filter((e) => e.isDirectory()).map((e) => path.join(dir, e.name))];
  return folders.map((d) => path.join(d, ENGINE_NAME)).find((f) => fs.existsSync(f)) || null;
}

let running = null; // { key, url, apiKey, child, ready }

function stop() {
  if (!running) return;
  running.child.kill();
  running = null;
}
process.on('exit', stop);

const freePort = () =>
  new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });

async function launch(engine, model, entry) {
  const port = await freePort();
  if (running !== entry) throw new Error('Another model was chosen while this one was loading.');
  const args = ['-m', model.file, '--host', '127.0.0.1', '--port', String(port), '-c', '16384', '-np', '1', '--jinja', '--sleep-idle-seconds', String(IDLE_SECONDS)];
  if (model.mmproj) args.push('--mmproj', model.mmproj);
  let log = '';
  let failure = null;
  // the key stops web pages and other programs from using the server
  const child = spawn(engine, args, { cwd: path.dirname(engine), env: { ...process.env, LLAMA_API_KEY: entry.apiKey }, windowsHide: true });
  const keep = (chunk) => {
    log = (log + chunk).slice(-4000);
  };
  child.stdout.on('data', keep);
  child.stderr.on('data', keep);
  child.on('error', (err) => {
    failure = err.message;
  });
  child.on('exit', (code) => {
    failure = failure || `it closed with code ${code}`;
    if (running === entry) running = null;
  });
  entry.child = child;
  entry.url = `http://127.0.0.1:${port}`;

  const deadline = Date.now() + 10 * 60 * 1000;
  while (Date.now() < deadline) {
    if (failure) {
      const reason = log.split(/\r?\n/).filter((l) => /error|failed/i.test(l)).slice(-2).join(' ').slice(0, 300);
      throw new Error(`llama-server could not load ${model.id}: ${reason || failure}`);
    }
    try {
      const res = await fetch(`${entry.url}/health`, { signal: AbortSignal.timeout(2000) });
      if (res.ok) return entry;
    } catch {
      // not listening yet
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  child.kill();
  throw new Error(`${model.id} took too long to load`);
}

// Make sure llama-server is running this model; returns { url, apiKey, vision }.
async function ensure(settings, id) {
  const model = scan(settings).find((m) => m.id === id);
  if (!model) throw new Error('Choose a downloaded model in Preferences → AI.');
  const engine = findEngine(settings);
  if (!engine) throw new Error('The AI engine (llama-server) was not found. See Preferences → AI.');
  const key = [engine, model.file, model.mmproj].join('|');
  if (!running || running.key !== key) {
    stop();
    const entry = { key, id, apiKey: crypto.randomBytes(24).toString('hex'), child: { kill() {} } };
    running = entry;
    entry.ready = launch(engine, model, entry).catch((err) => {
      if (running === entry) running = null;
      throw err;
    });
  }
  const { url, apiKey } = await running.ready;
  return { url, apiKey, vision: model.vision };
}

// ---------- Downloads and background jobs ----------
// One job per model; the UI polls jobs() to show progress.
const jobs = new Map(); // id -> { model, kind, state, percent, message }
const aborts = new Map();

function startJob(id, kind, work) {
  const current = jobs.get(id);
  if (current && current.state === 'running' && current.kind === kind) return current;
  const job = { model: id, kind, state: 'running', percent: 0, message: kind === 'download' ? 'Starting download…' : 'Loading into memory…' };
  jobs.set(id, job);
  work(job)
    .then(() => Object.assign(job, { state: 'done', percent: 100, message: kind === 'download' ? 'Downloaded' : 'Loaded and ready' }))
    .catch((err) => Object.assign(job, { state: 'error', message: err.message }));
  return job;
}

// Fetch one file to <target>.part, continuing where an earlier try stopped.
async function downloadFile(file, target, signal, onBytes) {
  const part = `${target}.part`;
  let have = fs.existsSync(part) ? fs.statSync(part).size : 0;
  const res = await fetch(file.url, { signal, headers: have ? { Range: `bytes=${have}-` } : {} });
  if (res.status === 416) have = 0;
  if (!res.ok) {
    if (res.status === 416) fs.rmSync(part, { force: true });
    throw new Error(`The download failed (error ${res.status}). Try again.`);
  }
  if (res.status !== 206) have = 0;
  const length = Number(res.headers.get('content-length'));
  const total = length ? have + length : 0;
  const handle = await fs.promises.open(part, have ? 'a' : 'w');
  try {
    onBytes(have);
    for await (const chunk of res.body) {
      await handle.write(chunk);
      have += chunk.length;
      onBytes(have);
    }
  } finally {
    await handle.close();
  }
  if (total && have !== total) throw new Error('The download was cut short. Click Download to continue it.');
  fs.renameSync(part, target);
}

// onDone runs once every file of the model is in place.
function download(settings, id, onDone = () => {}) {
  const item = CATALOG.find((c) => c.id === id);
  if (!item) throw new Error('Unknown model');
  return startJob(id, 'download', async (job) => {
    const abort = new AbortController();
    aborts.set(id, abort);
    const dir = path.join(modelsDir(settings), id);
    const total = item.files.reduce((n, f) => n + f.size, 0);
    let finished = 0;
    try {
      fs.mkdirSync(dir, { recursive: true });
      for (const file of item.files) {
        const target = path.join(dir, file.name);
        if (!fs.existsSync(target)) {
          await downloadFile(file, target, abort.signal, (bytes) => {
            job.percent = Math.min(99, Math.floor(((finished + bytes) / total) * 100));
            job.message = `Downloading (${job.percent}%)`;
          });
        }
        finished += file.size;
      }
      onDone();
    } catch (err) {
      if (abort.signal.aborted) throw new Error('Stopped. Click Download to continue it.');
      if (err.code === 'ENOSPC') throw new Error('The disk is full.');
      if (err.message === 'fetch failed' || err.message === 'terminated') throw new Error('The connection dropped. Click Download to continue it.');
      throw err;
    } finally {
      aborts.delete(id);
    }
  });
}

const cancel = (id) => aborts.get(id)?.abort();

// Load a model ahead of time so the first question is answered quickly.
function load(settings, id) {
  if (!id) throw new Error('Choose a model first');
  return startJob(id, 'load', () => ensure(settings, id));
}

const jobList = () => [...jobs.values()];

// Everything Preferences → AI needs to show.
function status(settings) {
  const installed = scan(settings);
  const engine = findEngine(settings);
  const loaded = running?.id;
  const models = installed.map(({ id, vision, size }) => {
    const item = CATALOG.find((c) => c.id === id);
    return { id, label: item?.label || id, note: item?.note || '', vision, size, downloaded: true, loaded: id === loaded };
  });
  for (const c of CATALOG) {
    if (installed.some((m) => m.id === c.id)) continue;
    models.push({ id: c.id, label: c.label, note: c.note, vision: true, size: c.files.reduce((n, f) => n + f.size, 0), downloaded: false, loaded: false });
  }
  const ready = installed.some((m) => m.id === settings.aiModel);
  let error = '';
  if (!engine) error = 'The AI engine (llama-server) was not found.';
  else if (!installed.length) error = 'No models yet. Download one below.';
  else if (!ready) error = 'Choose a downloaded model.';
  return { connected: !!engine && ready, models: installed.map((m) => m.id), local: { dir: modelsDir(settings), engine, list: models }, error };
}

module.exports = { CATALOG, setDefaultDir, modelsDir, scan, findEngine, ensure, stop, download, cancel, load, jobList, status };
