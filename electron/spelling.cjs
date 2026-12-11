// Spell check: misspelled words are underlined (Chromium's checker, using the
// computer's own dictionaries) and a right-click offers corrections.

// The right-click menu for what was clicked, as a plain template.
// `act` does the work so this can be tested without a window.
function menuTemplate(params, act) {
  const items = [];
  if (params.misspelledWord) {
    const suggestions = (params.dictionarySuggestions || []).slice(0, 6);
    for (const word of suggestions) items.push({ label: word, click: () => act.replaceMisspelling(word) });
    if (!suggestions.length) items.push({ label: 'No spelling suggestions', enabled: false });
    items.push({ label: `Add “${params.misspelledWord}” to dictionary`, click: () => act.addToDictionary(params.misspelledWord) });
    items.push({ type: 'separator' });
  }
  if (params.isEditable) {
    items.push({ role: 'cut', enabled: !!params.editFlags?.canCut }, { role: 'copy', enabled: !!params.editFlags?.canCopy }, { role: 'paste', enabled: !!params.editFlags?.canPaste }, { type: 'separator' }, { role: 'selectAll' });
  } else if (params.selectionText) {
    items.push({ role: 'copy' });
  }
  return items;
}

// Which dictionary to check against: the computer's language when there is one.
function pickLanguages(locale, available) {
  const want = [locale, String(locale || '').split('-')[0]].filter(Boolean);
  const found = want.map((w) => available.find((a) => a === w) || available.find((a) => a.split('-')[0] === w)).filter(Boolean);
  return found.length ? [found[0]] : available.includes('en-US') ? ['en-US'] : available.slice(0, 1);
}

function setup(win, { Menu, session, app }) {
  try {
    session.defaultSession.setSpellCheckerEnabled(true);
    const languages = pickLanguages(app.getLocale(), session.defaultSession.availableSpellCheckerLanguages);
    if (languages.length) session.defaultSession.setSpellCheckerLanguages(languages);
  } catch {
    /* spell check is a convenience: the app works without it */
  }
  win.webContents.on('context-menu', (_event, params) => {
    const template = menuTemplate(params, {
      replaceMisspelling: (word) => win.webContents.replaceMisspelling(word),
      addToDictionary: (word) => win.webContents.session.addWordToSpellCheckerDictionary(word),
    });
    if (template.length) Menu.buildFromTemplate(template).popup({ window: win });
  });
}

module.exports = { menuTemplate, pickLanguages, setup };
