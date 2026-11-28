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

// Image groups whose names are worth finding in the text on their own
// (outfits, areas, avatars); not scene shots or item variants like "Intact".
const NO_AUTO_GROUPS = new Set(['scenes', 'items', 'races', 'creatures', 'vehicles', 'technology', 'magic']);

export function buildTerms(entries, userTerms = []) {
  const byKey = new Map();
  const ids = new Set(entries.map((e) => e.id));
  // group: { entryId, groupId } when the term names an outfit (or other image group)
  const add = (text, priority, entryId, kind, group = null) => {
    const term = plain(String(text || '').trim());
    if (term.length < 2) return;
    const key = term.toLowerCase();
    let t = byKey.get(key);
    if (!t || priority > t.priority) byKey.set(key, (t = { term, priority, entryIds: [], kind, groups: [] }));
    if (priority !== t.priority) return;
    if (group) {
      if (t.entryIds.length && !t.groups.length) return; // a card's own name beats an outfit of the same name
      t.groups.push(group);
    }
    if (entryId && !t.entryIds.includes(entryId)) t.entryIds.push(entryId);
  };
  for (const e of entries) {
    const { own, derived } = autoNames(e);
    own.forEach((n) => add(n, 2, e.id, e.kind));
    derived.forEach((n) => add(n, 1, e.id, e.kind));
  }
  for (const e of entries) {
    if (NO_AUTO_GROUPS.has(e.kind)) continue;
    for (const g of e.groups || []) add(g.name, 1, e.id, 'group', { entryId: e.id, groupId: g.id });
  }
  // The writer's own choices win. entry_id null means "never tag this word".
  for (const u of userTerms) {
    if (u.entry_id === null) add(u.term, 3, null);
    else if (ids.has(u.entry_id)) {
      const group = u.group_id && (entries.find((e) => e.id === u.entry_id).groups || []).some((g) => g.id === u.group_id)
        ? { entryId: u.entry_id, groupId: u.group_id, fixed: true }
        : null;
      add(u.term, 3, u.entry_id, undefined, group);
    }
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
      hits.push({ start: m.index, end: m.index + m[0].length, term: t.term, priority: t.priority, entryIds: t.entryIds, groups: t.groups });
    }
  }
  hits.sort((a, b) => b.end - b.start - (a.end - a.start) || b.priority - a.priority || a.start - b.start);
  const taken = [];
  for (const h of hits) {
    if (!taken.some((x) => h.start < x.end && x.start < h.end)) taken.push(h);
  }
  taken.sort((a, b) => a.start - b.start);
  return taken.map((h) => (h.groups.length ? resolveGroup(h, taken, source) : h)).filter((h) => h.entryIds.length);
}

// Whose outfit is it? The owner named nearest in the same paragraph wins
// ("Kael pulled on his Scout Leathers"). Without the owner nearby, only a
// tag the writer chose, or a name of two or more words that belongs to one
// card only, is trusted.
function resolveGroup(hit, all, text) {
  const paraStart = text.lastIndexOf('\n', hit.start) + 1;
  const nextBreak = text.indexOf('\n', hit.end);
  const paraEnd = nextBreak === -1 ? text.length : nextBreak;
  const owners = all.filter((m) => !m.groups.length && m.entryIds.length === 1 && m.start >= paraStart && m.end <= paraEnd);
  const distance = (m) => (m.end <= hit.start ? hit.start - m.end : m.start - hit.end + 0.5); // earlier mention wins a tie
  let pick = null;
  for (const g of hit.groups) {
    const near = owners.filter((m) => m.entryIds[0] === g.entryId);
    if (!near.length) continue;
    const d = Math.min(...near.map(distance));
    if (!pick || d < pick.d) pick = { g, d };
  }
  let group = pick?.g || null;
  if (!group && hit.groups.length === 1 && (hit.groups[0].fixed || /\s/.test(hit.term))) group = hit.groups[0];
  if (!group) return { ...hit, entryIds: [] };
  return { ...hit, entryIds: [group.entryId], groupId: group.groupId };
}
