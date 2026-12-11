// Each copy of the app keeps its own preferences beside it.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { profileDir, FOLDER } = require('../electron/profile.cjs');

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'story-profile-'));
const read = (dir) => fs.readFileSync(path.join(dir, 'settings.json'), 'utf8');

test('a new copy starts with default preferences, then keeps its own', () => {
  const shared = temp();
  fs.writeFileSync(path.join(shared, 'settings.json'), 'shared');
  const one = temp();
  const first = profileDir(one, shared);
  assert.strictEqual(first, path.join(one, FOLDER));
  assert.deepStrictEqual(fs.readdirSync(first), []); // nothing carried over
  fs.writeFileSync(path.join(first, 'settings.json'), 'changed');
  assert.strictEqual(read(profileDir(one, shared)), 'changed');
  assert.strictEqual(read(shared), 'shared');
});

test('without a folder of its own, or one it cannot write, a copy uses the shared one', () => {
  const shared = temp();
  assert.strictEqual(profileDir(null, shared), shared);
  const file = path.join(temp(), 'not-a-folder');
  fs.writeFileSync(file, '');
  assert.strictEqual(profileDir(file, shared), shared);
});
