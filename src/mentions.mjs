// Finds which story cards are named in a piece of text. Nothing is stored in
// the text itself: tags are worked out from card names, their aliases and the
// words the writer has tagged by hand.

const TITLES = new Set(['king', 'queen', 'prince', 'princess', 'lord', 'lady', 'sir', 'dame', 'brother', 'sister', 'father', 'mother', 'captain', 'general', 'master', 'mistress', 'dr', 'doctor', 'professor', 'uncle', 'aunt', 'the']);

const plain = (s) => s.replace(/’/g, "'"); // same length, so positions still line up
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Names a card answers to without any manual tagging.
function autoNames(e) {
  const own = [e.name, ...(e.aliases || [])];
  const derived = [];
  const short = e.name.split(',')[0].trim();
  const words = short.split(/\s+/);
  if (e.kind === 'characters') {
    while (words.length > 1 && TITLES.has(words[0].toLowerCase().replace('.', ''))) words.shift();
    derived.push(words.join(' '));
    if (words.length > 1) derived.push(words[0], words[words.length - 1]);
  } else {
    derived.push(short, short.replace(/^the\s+/i, ''));
    if ((e.kind === 'races' || e.kind === 'creatures') && /[^s]s$/.test(short)) derived.push(short.slice(0, -1));
  }
  return { own, derived };
}

export function buildTerms(entries, userTerms = []) {
  const byKey = new Map();
  const ids = new Set(entries.map((e) => e.id));
  const add = (text, priority, entryId, kind) => {
    const term = plain(String(text || '').trim());
    if (term.length < 2) return;
    const key = term.toLowerCase();
    let t = byKey.get(key);
    if (!t || priority > t.priority) byKey.set(key, (t = { term, priority, entryIds: [], kind }));
    if (priority === t.priority && entryId && !t.entryIds.includes(entryId)) t.entryIds.push(entryId);
  };
  for (const e of entries) {
    const { own, derived } = autoNames(e);
    own.forEach((n) => add(n, 2, e.id, e.kind));
    derived.forEach((n) => add(n, 1, e.id, e.kind));
  }
  // The writer's own choices win. entry_id null means "never tag this word".
  for (const u of userTerms) {
    if (u.entry_id === null) add(u.term, 3, null);
    else if (ids.has(u.entry_id)) add(u.term, 3, u.entry_id);
  }
  return [...byKey.values()].map((t) => {
    const creatureLike = t.kind === 'races' || t.kind === 'creatures';
    // A single capitalised word must keep its capital ("Will", not "will").
    const loose = t.priority === 3 || creatureLike || /\s/.test(t.term);
    const body = loose ? escape(t.term) : `(?:${escape(t.term)}|${escape(t.term.toUpperCase())})`;
    const plural = creatureLike ? 's?' : '';
    return { ...t, regex: new RegExp(`(?<![\\p{L}\\p{N}])${body}${plural}(?![\\p{L}\\p{N}])`, loose ? 'giu' : 'gu') };
  });
}

// Non-overlapping mentions in reading order; the longest match wins.
export function findMentions(text, terms) {
  const source = plain(text || '');
  const hits = [];
  for (const t of terms) {
    for (const m of source.matchAll(t.regex)) {
      hits.push({ start: m.index, end: m.index + m[0].length, term: t.term, priority: t.priority, entryIds: t.entryIds });
    }
  }
  hits.sort((a, b) => b.end - b.start - (a.end - a.start) || b.priority - a.priority || a.start - b.start);
  const taken = [];
  for (const h of hits) {
    if (!taken.some((x) => h.start < x.end && x.start < h.end)) taken.push(h);
  }
  return taken.filter((h) => h.entryIds.length).sort((a, b) => a.start - b.start);
}
