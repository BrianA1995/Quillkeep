// The assistant and the written story. The writer chooses which parts it gets
// ("story parts": sections with everything inside them, or the whole story) and
// which of those it may change. It can add to the end of a section, rewrite a
// passage that appears exactly once, or add a new section, so the rest of the
// writing and its formatting stay.

const { PROSE_RULES, scrub } = require('./ai-style.cjs');
const { momentsOf } = require('./moments.cjs');
const { escapeHtml, unescapeHtml, paragraphs, asHtml, words } = require('./text.cjs');

const ACTIONS = [
  '{"type": "story_append", "section": "<section ref>", "text": "<new paragraphs to add at the end of that section, separated by blank lines>"}',
  '{"type": "story_replace", "section": "<section ref>", "find": "<passage copied exactly from that section, within one paragraph>", "text": "<what replaces it>"}',
  '{"type": "story_new_section", "ref": "n1", "inside": "<section ref it goes inside, or empty for the top level>", "title": "<name of the new act, chapter or scene>", "text": "<its writing, may be empty>"}',
];
const EDIT_RULES = [
  '- Change the story only when the writer asks you to write or change it.',
  '- Change only sections marked YOU CAN EDIT, naming each by its ref (s1, s2, …). The others are background: stay consistent with them.',
  '- story_append text is ONLY the new text that comes after the last line of that section. Never repeat sentences that are already there.',
  '- Use story_new_section only when the writer asks for a new act, chapter or scene. To write in a section listed in STORY, even an empty one, use story_append with its ref.',
  '- When asked to write, continue or change the story (a scene, passage, paragraph or dialogue), you MUST use a story_ action. The STORY is where that text goes.',
  '- After writing, "reply" is one short sentence saying what you did. The story text goes only in the story action, never in "reply". A question gets its full answer in "reply".',
  '- When asked to write or change the story, do not also create or update cards unless the writer asks for that.',
  '- Never create or update a card to hold story text. A "scene" or "chapter" the writer asks you to write is story text, not a scene card. Make a card only if they ask for a card.',
  '- For story_replace copy "find" character for character from the section, keeping it short.',
  ...PROSE_RULES,
];

const PICTURE_RULES = [
  '- The notes headed PICTURES say what happens in a section. What the writer says beats what was seen: follow the writer’s words exactly, and use the seen text only for setting and looks.',
  '- For moments in story order, write them in that order, each one once, and do not skip any.',
  '- Details listed under ONE single moment all describe the same instant: write that event once.',
  '- A picture’s notes are the situation, not the text. Never reword them. Write the story around them: what the characters say and do, what led here and what follows, with new dialogue and action.',
];

const hasPictures = (ctx) => !!ctx && ctx.sections.some((s) => s.node.pictures?.length);

// Each section's pictures as numbered text. Read-only sections get less.
function storyboard(ctx) {
  return ctx.sections
    .filter((s) => s.node.pictures?.length)
    .map((s) => {
      const room = s.edit ? 500 : 160;
      const textOf = (p) =>
        [p.note && `WRITER SAYS (this is what happens; follow it exactly): ${p.note}`, p.tagText && `IN IT (tagged by the writer): ${p.tagText}`, p.seen && `seen: ${scrub(p.seen)}`]
          .filter(Boolean)
          .join(' | ')
          .replace(/\s+/g, ' ')
          .slice(0, room) || '(no description)';
      // pictures marked as one moment are listed together and never numbered one by one (numbered views get narrated one by one)
      const lines = momentsOf(s.node.pictures).map((group, i) =>
        group.length > 1 ? `Moment ${i + 1} (details of ONE single moment):\n${group.map((p) => `- ${textOf(p)}`).join('\n')}` : `Moment ${i + 1}: ${textOf(group[0])}`
      );
      return `PICTURES of ${s.ref} (${s.path}): moments in story order\n${lines.join('\n')}`;
    })
    .join('\n');
}

// What is left for story text once the pictures are listed.
const textRoom = (ctx, limit) => Math.max(4000, limit - storyboard(ctx).length);

const isStoryAction = (a) => ['story_append', 'story_replace', 'story_new_section'].includes(a.type);
const isStoryProposal = isStoryAction;

// Every section in reading order, with the ids from the top down to it.
function outline(nodes) {
  const out = [];
  const walk = (parentId, above) => {
    for (const node of nodes.filter((n) => (n.parent_id || null) === parentId)) {
      const trail = [...above, node];
      out.push({ node, trail });
      walk(node.id, trail);
    }
  };
  walk(null, []);
  return out;
}

// parts: [{id: section id or 'all', edit, only}]. A part covers the sections
// inside it (unless `only`), and the nearest part decides whether a section can
// be edited, so "see the whole story, edit Chapter 2" works.
// Returns null when the AI gets nothing of the story.
function context(store, projectId, parts, canEdit) {
  if (!projectId || !Array.isArray(parts) || !parts.length) return null;
  const wanted = new Map(parts.filter((p) => p && p.id).map((p) => [p.id, p]));
  const sections = [];
  for (const { node, trail } of outline(store.storyData(projectId).nodes)) {
    const near = [...trail].reverse().find((n) => wanted.has(n.id) && (n.id === node.id || !wanted.get(n.id).only));
    const part = near ? wanted.get(near.id) : wanted.get('all');
    if (!part) continue;
    sections.push({ ref: `s${sections.length + 1}`, node, path: trail.map((n) => n.title).join(' › '), edit: !!(canEdit && part.edit) });
  }
  // new top-level sections need the whole story to be editable
  const top = !!(canEdit && wanted.get('all')?.edit);
  return sections.length || top ? { sections, top } : null;
}

const canChange = (ctx) => !!ctx && (ctx.top || ctx.sections.some((s) => s.edit));

// Share `budget` characters out: short texts in full, long ones equally.
function share(sections, budget) {
  const out = new Map();
  const byLength = [...sections].sort((a, b) => (a.node.plain || '').length - (b.node.plain || '').length);
  byLength.forEach((s, i) => {
    const n = Math.min((s.node.plain || '').length, Math.floor(budget / (byLength.length - i)));
    out.set(s.ref, n);
    budget -= n;
  });
  return out;
}

// How much of each section is sent: editable ones come first.
function fit(ctx, limit) {
  const editable = ctx.sections.filter((s) => s.edit);
  const others = ctx.sections.filter((s) => !s.edit);
  const othersLength = others.reduce((n, s) => n + (s.node.plain || '').length, 0);
  const first = share(editable, limit - Math.min(othersLength, Math.floor(limit / 4)));
  const used = [...first.values()].reduce((n, v) => n + v, 0);
  return new Map([...first, ...share(others, limit - used)]);
}

// Paths of the sections that are too long to be sent in full.
function trimmed(ctx, limit) {
  const room = fit(ctx, textRoom(ctx, limit));
  return ctx.sections.filter((s) => (s.node.plain || '').length > room.get(s.ref)).map((s) => s.path);
}

function excerpt(section, room) {
  const text = section.node.plain || '';
  if (!text) return '(empty)';
  if (text.length <= room) return text;
  if (room < 200) return '(too long to include)';
  // the end matters most where writing is added; elsewhere keep both ends
  if (section.edit) return `(earlier text left out)\n${text.slice(-room)}`;
  const half = Math.floor(room / 2);
  return `${text.slice(0, half)}\n(middle left out)\n${text.slice(-half)}`;
}

function prompt(ctx, limit) {
  const room = fit(ctx, textRoom(ctx, limit));
  const blocks = ctx.sections.map((s) => `SECTION ${s.ref}: ${s.path} (${s.edit ? 'YOU CAN EDIT' : 'read only'})\n<<<\n${excerpt(s, room.get(s.ref))}\n>>>`);
  if (ctx.top) blocks.push('You may add new sections at the top level (leave "inside" empty).');
  const pictures = storyboard(ctx);
  return `STORY, in reading order:\n${blocks.join('\n') || '(nothing written yet)'}${pictures ? `\n\n${pictures}` : ''}`;
}


// The content with `find` replaced, looking only at text (never inside tags).
// null unless it appears exactly once, unbroken by formatting.
function replaced(content, find, text) {
  const parts = asHtml(content).split(/(<[^>]*>)/);
  const needle = escapeHtml(find);
  let at = -1;
  let count = 0;
  for (let i = 0; i < parts.length; i += 2) {
    const n = parts[i].split(needle).length - 1;
    if (n) at = i;
    count += n;
  }
  if (count !== 1) return null;
  parts[at] = parts[at].replace(needle, () => escapeHtml(text).replace(/\n+/g, '<br>'));
  return parts.join('');
}

// Models often quote the passage to change slightly wrong (a changed word, other quote marks).
// When one paragraph is clearly the one meant, its exact text is used instead.
function nearest(content, find) {
  const want = words(find);
  if (want.length < 3) return null;
  const wantSet = new Set(want);
  const scored = [];
  for (const [i, part] of asHtml(content).split(/(<[^>]*>)/).entries()) {
    if (i % 2 || !part.trim()) continue;
    const text = unescapeHtml(part);
    const have = new Set(words(text));
    if (!have.size) continue;
    const covered = want.filter((w) => have.has(w)).length / want.length;
    const matched = [...have].filter((w) => wantSet.has(w)).length / have.size;
    scored.push({ text, score: Math.min(covered, matched) });
  }
  scored.sort((a, b) => b.score - a.score);
  // clearly the best one, and a good match
  return scored[0] && scored[0].score >= 0.6 && (!scored[1] || scored[0].score - scored[1].score >= 0.2) ? scored[0].text : null;
}

// One story action from the model -> a proposal, or a reason it was refused.
// refs: new sections proposed so far in this reply (ref -> title).
function check(action, ctx, add, rejected, refs) {
  const value = typeof action.text === 'string' ? action.text.replace(/\r\n/g, '\n').trim() : '';
  const named = String(action.type === 'story_new_section' ? action.inside || '' : action.section || '');

  // models sometimes "create" the section they were asked to write in
  const same = action.type === 'story_new_section' && value && ctx.sections.find((s) => s.edit && s.node.title.toLowerCase() === String(action.title || '').trim().toLowerCase());
  if (same) return check({ type: 'story_append', section: same.ref, text: value }, ctx, add, rejected, refs);

  if (action.type === 'story_new_section') {
    const title = String(action.title || '').trim().slice(0, 200);
    const parent = ctx.sections.find((s) => s.ref === named);
    if (!title) return rejected.push('Skipped a new section without a name.');
    if (named ? !refs.has(named) && !parent?.edit : !ctx.top) {
      return rejected.push(`Blocked: the AI may not add “${title}” there. Give it edit access to the part it belongs in.`);
    }
    const ref = String(action.ref || `n${refs.size + 1}`);
    add({
      type: action.type,
      ref,
      title,
      value,
      parentId: parent ? parent.node.id : null,
      parentRef: refs.has(named) ? named : null,
      parentTitle: parent ? parent.node.title : refs.get(named) || null,
    });
    return refs.set(ref, title);
  }

  // with a single editable section there is no doubt which one is meant
  const editable = ctx.sections.filter((s) => s.edit);
  const section = ctx.sections.find((s) => s.ref === named) || (!named && editable.length === 1 ? editable[0] : null);
  if (!section) return rejected.push('Skipped a change that did not say which section it belongs to.');
  if (!section.edit) return rejected.push(`Blocked: the AI may only read “${section.node.title}”.`);
  const base = { type: action.type, nodeId: section.node.id, title: section.node.title, value };

  if (action.type === 'story_append') {
    // models often start by repeating the last paragraph they were shown
    const last = (section.node.plain || '').trim().split(/\n+/).pop();
    let added = value;
    if (last.length > 15 && added.startsWith(last)) added = added.slice(last.length).trim();
    if (added) return add({ ...base, value: added });
    return rejected.push('The AI only repeated what was already written. Ask again, or say what should happen next.');
  }
  let find = typeof action.find === 'string' ? action.find : '';
  if (find && replaced(section.node.content, find, value) === null) find = nearest(section.node.content, find) || find;
  if (!find || replaced(section.node.content, find, value) === null) {
    return rejected.push('Skipped a rewrite: the passage must appear exactly once, in one paragraph, without a change of formatting inside it.');
  }
  return add({ ...base, before: find });
}

// Save the approved story proposals. Nothing is written if any of them no longer
// fits. Returns the ids of the sections that changed or were created.
function apply(store, projectId, proposals) {
  if (!proposals.length) return [];
  const nodes = store.storyData(projectId).nodes;
  const find = (id) => {
    const node = nodes.find((n) => n.id === id);
    if (!node) throw new Error('That story section no longer exists.');
    return node;
  };
  const next = new Map();
  const fresh = [];
  for (const p of proposals) {
    if (p.type === 'story_new_section') {
      if (p.parentId) find(p.parentId);
      fresh.push(p);
      continue;
    }
    const node = find(p.nodeId);
    const content = next.get(p.nodeId) ?? node.content;
    const result = p.type === 'story_append' ? asHtml(content) + paragraphs(p.value) : replaced(content, p.before, p.value);
    if (result === null) throw new Error(`“${node.title}” has changed since the AI read it. Ask again.`);
    next.set(p.nodeId, result);
  }
  for (const [id, content] of next) store.updateStoryNode(id, { content });
  const created = new Map(); // ref -> id
  for (const p of fresh) {
    if (p.parentRef && !created.has(p.parentRef)) continue; // its parent was not approved
    const node = store.createStoryNode({ projectId, parentId: p.parentRef ? created.get(p.parentRef) : p.parentId, title: p.title });
    if (p.value) store.updateStoryNode(node.id, { content: paragraphs(p.value) });
    created.set(p.ref, node.id);
  }
  return [...next.keys(), ...created.values()];
}

module.exports = { ACTIONS, EDIT_RULES, PICTURE_RULES, hasPictures, outline, isStoryAction, isStoryProposal, context, canChange, trimmed, prompt, check, apply };
