// Local AI: finds GGUF models in the models folder, downloads the suggested
// ones, and starts and stops llama.cpp's llama-server to run them. Nothing
// here needs Electron, so the web server uses it too.
const fs = require('fs');
const path = require('path');
const os = require('os');
const net = require('net');
const crypto = require('crypto');
const { spawn, execFile } = require('child_process');

const ENGINE_NAME = process.platform === 'win32' ? 'llama-server.exe' : 'llama-server';
const ENGINE_DIR = 'llama.cpp'; // inside the models folder
const IDLE_SECONDS = 1800; // free the graphics memory after half an hour unused

// The engine the Download button installs: one fixed llama.cpp release, each
// file checked against its published SHA-256 before it is unpacked.
const ENGINE_ID = 'engine';
const ENGINE_BUILD = 'b12859';
const release = (name, size, sha256) => ({ name, size, sha256, url: `https://github.com/ggml-org/llama.cpp/releases/download/${ENGINE_BUILD}/${name}` });
const ENGINES = {
  // NVIDIA cards. CUDA 12.4 so that older drivers and cards work too.
  cuda: [
    release(`llama-${ENGINE_BUILD}-bin-win-cuda-12.4-x64.zip`, 371682703, 'ec1863fd2340f3998114864ca8a445af255602408e7e038548bf738cac6b18b0'),
    release('cudart-llama-bin-win-cuda-12.4-x64.zip', 391443627, '8c79a9b226de4b3cacfd1f83d24f962d0773be79f1e7b75c6af4ded7e32ae1d6'),
  ],
  // any other graphics card, or none
  vulkan: [release(`llama-${ENGINE_BUILD}-bin-win-vulkan-x64.zip`, 39436629, 'e62e0150c1ff7120edc891e47b496b1df34d10fc351d81b811ef7ef02c82d3a0')],
};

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
    id: 'Qwen3.5-4B',
    label: 'Qwen 3.5 4B',
    note: 'Smaller and quicker, for computers with less memory. Less detailed.',
    files: [
      hf('unsloth/Qwen3.5-4B-GGUF', 'Qwen3.5-4B-Q4_K_M.gguf', 2740937888),
      hf('unsloth/Qwen3.5-4B-GGUF', 'mmproj-F16.gguf', 672423616),
    ],
  },
  {
    id: 'Muse-12B',
    label: 'Muse 12B (story writer)',
    note: 'Made for fiction: better prose and dialogue than Qwen. Text only, so pair it with Qwen as the picture model. Needs about 9 GB of graphics memory.',
    files: [hf('LatitudeGames/Muse-12B-GGUF', 'Muse-12B-Q4_K_M.gguf', 7477218112)],
  },
];

let defaultDir = path.join(__dirname, '..', 'models');
const setDefaultDir = (dir) => {
  defaultDir = dir;
};
const modelsDir = (settings = {}) => path.resolve(settings.modelsDir || defaultDir);

// Folder entries; a shortcut (symbolic link or junction) to a folder counts as a folder, so a models
// folder can point at models kept on another drive.
const entries = (dir) => {
  try {
    return fs.readdirSync(dir, { withFileTypes: true }).map((e) => {
      if (!e.isSymbolicLink()) return e;
      let folder = false;
      try {
        folder = fs.statSync(path.join(dir, e.name)).isDirectory();
      } catch {
        /* a broken shortcut */
      }
      return { name: e.name, isDirectory: () => folder };
    });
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

// ---------- Chat template ----------
// Some models carry no chat template at all, and this version of llama-server then sends
// the model the name of one instead of the conversation, so it answers with nonsense. Mistral Nemo models
// (tokenizer "tekken") like that get a Mistral [INST] template of our own.
const MISTRAL_TEMPLATE = [
  '{{- bos_token -}}',
  "{%- set ns = namespace(sys='', used=false) -%}",
  "{%- for m in messages -%}{%- if m['role'] == 'system' -%}{%- set ns.sys = ns.sys + m['content'] + '\n\n' -%}{%- endif -%}{%- endfor -%}",
  '{%- for m in messages -%}',
  "{%- if m['role'] == 'user' -%}",
  "{%- if not ns.used -%}[INST]{{ ns.sys }}{{ m['content'] }}[/INST]{%- set ns.used = true -%}{%- else -%}[INST]{{ m['content'] }}[/INST]{%- endif -%}",
  "{%- elif m['role'] == 'assistant' -%}{{ m['content'] }}{{ eos_token }}",
  '{%- endif -%}',
  '{%- endfor -%}',
].join('\n');

const checkedTemplates = new Map();
// A Mistral Nemo model file with no chat template in its header (read from the start of the file).
function lacksMistralTemplate(file) {
  if (checkedTemplates.has(file)) return checkedTemplates.get(file);
  let lacks = false;
  try {
    const fd = fs.openSync(file, 'r');
    try {
      const buf = Buffer.alloc(16 * 1024 * 1024);
      const head = buf.subarray(0, fs.readSync(fd, buf, 0, buf.length, 0));
      lacks = head.indexOf('tokenizer.chat_template') < 0 && head.indexOf('tekken') >= 0;
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    lacks = false;
  }
  checkedTemplates.set(file, lacks);
  return lacks;
}

function mistralTemplateFile() {
  const file = path.join(os.tmpdir(), 'quillkeep-mistral-chat-template.jinja');
  if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== MISTRAL_TEMPLATE) fs.writeFileSync(file, MISTRAL_TEMPLATE);
  return file;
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
  if (lacksMistralTemplate(model.file)) args.push('--chat-template-file', mistralTemplateFile());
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

// A download job: work() calls fetchAll(dir) to bring every file there.
function fetchJob(id, files, work) {
  return startJob(id, 'download', async (job) => {
    const abort = new AbortController();
    aborts.set(id, abort);
    const total = files.reduce((n, f) => n + f.size, 0);
    let finished = 0;
    const fetchAll = async (dir) => {
      fs.mkdirSync(dir, { recursive: true });
      for (const file of files) {
        const target = path.join(dir, file.name);
        if (!fs.existsSync(target)) {
          await downloadFile(file, target, abort.signal, (bytes) => {
            job.percent = Math.min(99, Math.floor(((finished + bytes) / total) * 100));
            job.message = `Downloading (${job.percent}%)`;
          });
        }
        finished += file.size;
      }
    };
    try {
      await work(job, fetchAll);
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

// onDone runs once every file of the model is in place.
function download(settings, id, onDone = () => {}) {
  if (id === ENGINE_ID) return installEngine(settings, onDone);
  const item = CATALOG.find((c) => c.id === id);
  if (!item) throw new Error('Unknown model');
  return fetchJob(id, item.files, async (job, fetchAll) => {
    await fetchAll(path.join(modelsDir(settings), id));
    onDone();
  });
}

// ---------- Installing the engine ----------
// The NVIDIA driver puts nvcuda.dll in System32.
const system32 = (file) => path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', file);
const engineFiles = () => {
  if (process.platform !== 'win32' || process.arch !== 'x64') return null;
  return fs.existsSync(system32('nvcuda.dll')) ? ENGINES.cuda : ENGINES.vulkan;
};

const sha256 = async (file) => {
  const hash = crypto.createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
};

// Windows' own tar reads zip files.
const unzip = (zip, dir) =>
  new Promise((resolve, reject) => {
    execFile(system32('tar.exe'), ['-xf', zip, '-C', dir], { windowsHide: true }, (err) => (err ? reject(new Error(`Could not unpack the engine: ${err.message}`)) : resolve()));
  });

// Download the zips, check them, and unpack them together into models/llama.cpp.
function installEngine(settings, onDone = () => {}, files = engineFiles()) {
  if (!files) throw new Error('The engine can only be downloaded automatically on 64-bit Windows.');
  return fetchJob(ENGINE_ID, files, async (job, fetchAll) => {
    const root = modelsDir(settings);
    const staging = path.join(root, '.engine-download');
    const unpacked = path.join(staging, 'unpacked');
    await fetchAll(staging);
    job.message = 'Checking and unpacking…';
    fs.rmSync(unpacked, { recursive: true, force: true });
    fs.mkdirSync(unpacked);
    for (const file of files) {
      const zip = path.join(staging, file.name);
      if ((await sha256(zip)) !== file.sha256) {
        fs.rmSync(zip, { force: true });
        throw new Error('The downloaded engine did not match its checksum. Click Download to try again.');
      }
      await unzip(zip, unpacked);
    }
    if (!fs.existsSync(path.join(unpacked, ENGINE_NAME))) throw new Error(`The download did not contain ${ENGINE_NAME}.`);
    const target = path.join(root, ENGINE_DIR, ENGINE_BUILD);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.rmSync(target, { recursive: true, force: true });
    fs.renameSync(unpacked, target);
    fs.rmSync(staging, { recursive: true, force: true });
    onDone();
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
    models.push({ id: c.id, label: c.label, note: c.note, vision: c.files.some((f) => /mmproj/i.test(f.name)), size: c.files.reduce((n, f) => n + f.size, 0), downloaded: false, loaded: false });
  }
  const ready = installed.some((m) => m.id === settings.aiModel);
  const eyes = !settings.aiVisionModel || installed.some((m) => m.id === settings.aiVisionModel && m.vision);
  let error = '';
  if (!engine) error = 'The AI engine (llama-server) was not found.';
  else if (!installed.length) error = 'No models yet. Download one below.';
  else if (!ready) error = 'Choose a downloaded model.';
  else if (!eyes) error = 'The picture model is missing or cannot see pictures. Choose another.';
  const files = engineFiles();
  const engineDownload = files && { size: files.reduce((n, f) => n + f.size, 0), nvidia: files === ENGINES.cuda };
  return { connected: !!engine && ready && eyes, models: installed.map((m) => m.id), local: { dir: modelsDir(settings), engine, engineDownload, list: models }, error };
}

module.exports = {
  lacksMistralTemplate, CATALOG, setDefaultDir, modelsDir, scan, findEngine, ensure, stop, download, installEngine, cancel, load, jobList, status };
