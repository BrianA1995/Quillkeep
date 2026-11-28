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
