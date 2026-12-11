// Cards the writer has tagged in a story picture: "this is Kael, in his Scout Leathers,
// the one on the left". The AI is told so, instead of having to guess who is who.
const clean = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

// What was saved (or sent) -> a tidy list.
function cleanTags(input) {
  let raw = input;
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw || '[]');
    } catch {
      raw = [];
    }
  }
  return (Array.isArray(raw) ? raw : [])
    .filter((t) => t && typeof t.entryId === 'string')
    .map((t) => ({ entryId: t.entryId, groupId: t.groupId || null, word: clean(t.word, 80), where: clean(t.where, 100), wears: clean(t.wears, 300) }))
    .slice(0, 20);
}

const tagsOf = (picture) => cleanTags(picture?.tags);

// The cards named in these pictures.
const tagIds = (pictures) => [...new Set((pictures || []).flatMap((p) => tagsOf(p).map((t) => t.entryId)))];

// card id -> outfit (image group) id, from the tags that name one.
const tagWearing = (pictures) => {
  const out = {};
  for (const p of pictures || []) for (const t of tagsOf(p)) if (t.groupId) out[t.entryId] = t.groupId;
  return out;
};

// One line per tag, for the AI. Cards that no longer exist are left out.
function tagLines(store, picture) {
  const lines = [];
  for (const t of tagsOf(picture)) {
    let entry;
    try {
      entry = store.getEntry(t.entryId);
    } catch {
      continue;
    }
    const group = entry.groups.find((g) => g.id === t.groupId);
    const word = t.word && t.word.toLowerCase() !== entry.name.toLowerCase() ? `“${t.word}” is ` : '';
    const noun = (entry.template.groups?.singular || 'outfit').toLowerCase();
    // what they wear, in the writer's words and from the outfit: the picture may be cut off, so this is the truth
    const dress = [group?.description && `${group.name}: ${group.description.slice(0, 300)}`, t.wears].filter(Boolean).join('; ');
    lines.push(`${word}${entry.name}${t.where ? `, ${t.where}` : ''}${group ? `, ${noun} “${group.name}”` : ''}${dress ? ` (wearing, in full: ${dress})` : ''}`);
  }
  return lines;
}

// The tagged cards that still exist (a deleted card can still be named in a picture's tags).
const taggedCards = (store, pictures) => tagIds(pictures).filter((id) => { try { return !!store.getEntry(id); } catch { return false; } });

module.exports = { cleanTags, tagIds, taggedCards, tagWearing, tagLines };
