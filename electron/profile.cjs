// Where one copy of Quillkeep keeps its preferences. Each copy has its own
// folder beside it, so a test copy never changes another copy's settings.
const fs = require('fs');
const path = require('path');

const FOLDER = 'quillkeep-settings';

function writable(dir) {
  try {
    fs.mkdirSync(dir, { recursive: true });
    const probe = path.join(dir, '.write-test');
    fs.writeFileSync(probe, '');
    fs.rmSync(probe);
    return true;
  } catch {
    return false;
  }
}

// beside: the folder holding this copy (null when it has none of its own)
// shared: the per-user folder, used only if the copy's folder can't be written to
// A new copy starts with the default preferences; nothing is carried into it.
function profileDir(beside, shared) {
  if (!beside) return shared;
  const own = path.join(beside, FOLDER);
  return writable(own) ? own : shared;
}

module.exports = { profileDir, FOLDER };
