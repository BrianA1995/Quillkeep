// Put the built program, the user guide and a short read-me into one folder and
// zip it, ready to copy to another computer.   npm run package
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { version } = require('../package.json');

const root = path.join(__dirname, '..');
const release = path.join(root, 'release');
const name = `Quillkeep ${version}`;
const exe = path.join(release, `${name}.exe`);
const folder = path.join(release, name);
const zip = path.join(release, `${name}.zip`);

if (!fs.existsSync(exe)) {
  console.error(`Build the program first (npm run dist): ${exe} is missing.`);
  process.exit(1);
}
fs.rmSync(folder, { recursive: true, force: true });
fs.rmSync(zip, { force: true });
fs.mkdirSync(folder);
fs.copyFileSync(exe, path.join(folder, 'Quillkeep.exe'));
fs.copyFileSync(path.join(root, 'public', 'user-guide.pdf'), path.join(folder, 'User Guide.pdf'));
fs.writeFileSync(
  path.join(folder, 'Read Me First.txt'),
  [
    `Quillkeep ${version}`,
    '',
    'TO START: double-click "Quillkeep.exe". Nothing needs installing.',
    '',
    'If Windows says "Windows protected your PC", click "More info" and then',
    '"Run anyway". This only happens the first time.',
    '',
    'A walkthrough shows you around when it first opens (Help > Run the',
    'Walkthrough Again shows it any time). "User Guide.pdf" (also in the app',
    'under Help > User Guide) explains everything step by step, including',
    'exporting to Word and setting up the optional AI.',
    '',
    'Your stories are saved in Documents\\Quillkeep Library.',
    'To move to another computer, copy the program and that folder.',
    '',
  ].join('\r\n')
);
execFileSync('powershell', ['-NoProfile', '-Command', `Compress-Archive -Path '${folder}\\*' -DestinationPath '${zip}' -CompressionLevel Optimal`], { stdio: 'inherit' });
const mb = (f) => (fs.statSync(f).size / 1048576).toFixed(0);
fs.copyFileSync(zip, path.join(release, 'Quillkeep-Windows.zip')); // the file to attach to a GitHub release
console.log(`Package: ${zip} (${mb(zip)} MB)`);


// The full download: the same, plus the AI engine (llama-server) and the Qwen 3.5 9B model, so the
// AI works without downloading anything. Too big for a GitHub release (2 GB limit), so it is a
// separate file. Only built when those files are in release\models. The model is never committed.
const MODEL = 'Qwen3.5-9B'; // required
const STORY_MODEL = 'Muse-12B'; // added when it is there
const have = path.join(release, 'models');
const engineRoot = path.join(have, 'llama.cpp');
const engine = fs.existsSync(engineRoot)
  ? fs.readdirSync(engineRoot, { withFileTypes: true }).find((e) => e.isDirectory() && fs.existsSync(path.join(engineRoot, e.name, 'llama-server.exe')))
  : null;
if (engine && fs.existsSync(path.join(have, MODEL))) {
  const full = path.join(release, name + ' with AI');
  const fullZip = path.join(release, 'Quillkeep-Windows-with-AI.zip');
  fs.rmSync(full, { recursive: true, force: true });
  fs.rmSync(fullZip, { force: true });
  fs.cpSync(folder, full, { recursive: true });
  // hard links, so the 8 GB is not copied a second time
  const link = (from, to) => {
    fs.mkdirSync(path.dirname(to), { recursive: true });
    try {
      fs.linkSync(from, to);
    } catch {
      fs.copyFileSync(from, to);
    }
  };
  const addTree = (from, to) => {
    for (const e of fs.readdirSync(from, { withFileTypes: true })) (e.isDirectory() ? addTree : link)(path.join(from, e.name), path.join(to, e.name));
  };
  addTree(path.join(have, MODEL), path.join(full, 'models', MODEL));
  const withStory = fs.existsSync(path.join(have, STORY_MODEL));
  if (withStory) addTree(path.join(have, STORY_MODEL), path.join(full, 'models', STORY_MODEL));
  addTree(path.join(engineRoot, engine.name), path.join(full, 'models', 'llama.cpp', engine.name));
  fs.appendFileSync(
    path.join(full, 'Read Me First.txt'),
    ['', 'This copy comes with the AI: the engine' + (withStory ? ', the Qwen 3.5 9B model (reads pictures) and the Muse 12B model (writes stories)' : ' and the Qwen 3.5 9B model') + ' are in the "models" folder.', 'In Quillkeep, open Help > Set Up the AI, choose "On this computer"' + (withStory ? ', click Use on Muse 12B for writing, and pick Qwen 3.5 9B as the model for looking at pictures.' : ', and click Use on Qwen 3.5 9B.'), 'Keep the "models" folder next to Quillkeep.exe. An NVIDIA graphics card with 8 GB or more works best.', ''].join('\r\n')
  );
  // Windows' own tar writes large zips; the model files do not compress, so they are stored
  const tar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
  execFileSync(tar, ['-a', '-c', '-f', fullZip, '--options', 'zip:compression=store', '-C', full, ...fs.readdirSync(full)], { stdio: 'inherit' });
  fs.rmSync(full, { recursive: true, force: true });
  console.log('Package with AI: ' + fullZip + ' (' + (fs.statSync(fullZip).size / 1073741824).toFixed(1) + ' GB)');
} else {
  console.log('No AI package: put the engine (models\\llama.cpp) and the Qwen3.5-9B model in release\\models to build one.');
}
