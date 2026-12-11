// Right-click spelling corrections.
const test = require('node:test');
const assert = require('node:assert');
const { menuTemplate, pickLanguages } = require('../electron/spelling.cjs');

test('a misspelled word offers corrections and adding it to the dictionary', () => {
  const done = [];
  const menu = menuTemplate(
    { misspelledWord: 'recieve', dictionarySuggestions: ['receive', 'relieve'], isEditable: true, editFlags: { canCut: true, canCopy: true, canPaste: true } },
    { replaceMisspelling: (w) => done.push(['fix', w]), addToDictionary: (w) => done.push(['add', w]) }
  );
  assert.deepStrictEqual(menu.slice(0, 2).map((i) => i.label), ['receive', 'relieve']);
  menu[0].click();
  menu.find((i) => /Add “recieve”/.test(i.label || '')).click();
  assert.deepStrictEqual(done, [['fix', 'receive'], ['add', 'recieve']]);
  assert.ok(menu.some((i) => i.role === 'paste'));
});

test('no suggestions says so, and a plain click on text shows nothing', () => {
  assert.strictEqual(menuTemplate({ misspelledWord: 'zzzq', dictionarySuggestions: [], isEditable: true }, {})[0].label, 'No spelling suggestions');
  assert.deepStrictEqual(menuTemplate({ isEditable: false }, {}), []);
});

test('the dictionary follows the computer language, else English', () => {
  assert.deepStrictEqual(pickLanguages('en-GB', ['en-US', 'en-GB', 'fr']), ['en-GB']);
  assert.deepStrictEqual(pickLanguages('fr-CA', ['en-US', 'fr']), ['fr']);
  assert.deepStrictEqual(pickLanguages('xx-YY', ['en-US', 'fr']), ['en-US']);
});
