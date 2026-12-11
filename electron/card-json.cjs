// Cards as JSON, the format the AI reads and writes.
//
//   cardJson(store, id)          card -> JSON: every field of the card's layout
//                                (empty ones too), its image groups (outfits,
//                                areas…), pictures and connections
//   cardSchema(entry)            what each field is: label, kind and choices
//   cardToAction(store, id, json) JSON -> an "update" action holding only what
//                                differs from the card now, which ai.validate
//                                then checks field by field like any AI reply
//
// The library stays the one real copy; JSON is made fresh whenever needed.

function parseValue(raw, multi) {
  if (raw === undefined || raw === null || raw === '') return multi ? [] : '';
  if (!multi) return String(raw);
  try {
    const list = JSON.parse(raw);
    return Array.isArray(list) ? list.map(String) : [String(raw)];
  } catch {
    return String(raw).split(',').map((v) => v.trim()).filter(Boolean);
  }
}

const parseTags = (raw) => {
  try {
    const t = JSON.parse(raw || '[]');
    return Array.isArray(t) ? t : [];
  } catch {
    return [];
  }
};

// contextIds: when given, only connections to those cards are included, so the
// AI never learns about cards it wasn't given.
function cardJson(store, id, { contextIds = null } = {}) {
  const e = store.getEntry(id);
  const rows = {};
  for (const d of e.details) (rows[d.section_key] ||= {})[d.field_key] = d;
  const fields = {};
  for (const s of e.template.sections) {
    const out = {};
    for (const f of s.fields) out[f.key] = parseValue(rows[s.key]?.[f.key]?.value, f.type === 'multi');
    for (const [key, d] of Object.entries(rows[s.key] || {})) if (key.startsWith('custom-')) out[key] = d.value || '';
    fields[s.key] = out;
  }
  for (const s of e.sections) {
    fields[s.id] = Object.fromEntries(Object.entries(rows[s.id] || {}).map(([key, d]) => [key, d.value || '']));
  }
  return {
    id: e.id,
    name: e.name,
    category: e.category_name,
    summary: e.summary || '',
    fields,
    groups: e.groups.map((g) => ({ id: g.id, name: g.name, description: g.description || '', usage: g.usage || '' })),
    images: e.images.map((i) => ({
      id: i.id,
      group: e.groups.find((g) => g.id === i.group_id)?.name || null,
      view: i.view_label || '',
      caption: i.caption || '',
      description: i.ai_description || '',
      tags: parseTags(i.ai_tags),
    })),
    links: e.links.filter((l) => !contextIds || contextIds.includes(l.entry_id)).map((l) => ({ to: l.entry_id, name: l.name, role: l.role })),
  };
}

// One line per section: key "Label" kind, with the choices for drop-downs.
function cardSchema(entry) {
  const kind = (f) =>
    f.type === 'multi' ? 'list' : f.options && f.options.length ? `choice: ${f.options.slice(0, 16).join(' / ')}` : f.type === 'textarea' ? 'long text' : 'text';
  const custom = (sectionKey) =>
    entry.details.filter((d) => d.section_key === sectionKey && d.field_key.startsWith('custom-')).map((d) => `${d.field_key} "${d.label}" (text)`);
  const lines = entry.template.sections.map(
    (s) => `[${s.key}] ${s.title}: ` + [...s.fields.map((f) => `${f.key} "${f.label}" (${kind(f)})`), ...custom(s.key)].join('; ')
  );
  for (const s of entry.sections) lines.push(`[${s.id}] ${s.title}: ` + (custom(s.id).join('; ') || '(no details yet)'));
  if (entry.template.groups) lines.push(`groups: each is one ${entry.template.groups.singular} (${entry.template.groups.plural}); fields description, usage`);
  return lines.join('\n');
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Turn a (possibly partial) card JSON into an update action with only the
// differences. Unknown keys are passed on so validation can report them.
function cardToAction(store, id, json) {
  const now = cardJson(store, id);
  const changes = [];
  for (const [section, values] of Object.entries(json.fields || {})) {
    if (!values || typeof values !== 'object') continue;
    for (const [field, value] of Object.entries(values)) {
      const before = now.fields[section]?.[field];
      const empty = value === '' || value === null || (Array.isArray(value) && !value.length);
      if (empty || same(before, Array.isArray(value) ? value.map(String) : String(value))) continue;
      changes.push({ section, field, value });
    }
  }
  const groups = [];
  for (const g of Array.isArray(json.groups) ? json.groups : []) {
    const current = now.groups.find((x) => x.id === g.id) || now.groups.find((x) => g.name && x.name.toLowerCase() === String(g.name).toLowerCase());
    if (!current) continue;
    const patch = { id: current.id };
    if (g.description && g.description !== current.description) patch.description = String(g.description);
    if (g.usage && g.usage !== current.usage) patch.usage = String(g.usage);
    if (patch.description || patch.usage) groups.push(patch);
  }
  const summary = json.summary && json.summary !== now.summary ? String(json.summary) : undefined;
  return { type: 'update', entry: id, changes, groups, summary };
}

// A whole project as one JSON document (cards and story outline), for AI tools.
function projectJson(store, projectId) {
  const project = store.getProject(projectId);
  const { nodes, entries } = store.storyData(projectId);
  const kids = (id) => nodes.filter((n) => n.parent_id === id).sort((a, b) => a.sort_order - b.sort_order);
  // outfits set on individual tags in a section's text, in the order they appear
  const outfits = (n) =>
    [...String(n.content || '').matchAll(/<span data-wear-card="([^"]*)" data-wear-group="([^"]*)">([\s\S]*?)<\/span>/g)]
      .map(([, card, group, text]) => {
        const e = entries.find((x) => x.id === card);
        return { text: text.replace(/<[^>]+>/g, ''), card: e?.name, wears: e?.groups.find((g) => g.id === group)?.name };
      })
      .filter((o) => o.wears);
  const tree = (n) => ({ title: n.title, text: n.plain || '', ...(outfits(n).length ? { outfits: outfits(n) } : {}), sections: kids(n.id).map(tree) });
  return {
    format: 'ai-story-telling/project@1',
    project: { name: project.name, description: project.description || '' },
    cards: store.listEntries({ projectId }).map((e) => cardJson(store, e.id)),
    story: kids(null).map(tree),
  };
}

// The ids that still name a card ({found}) and the ones that do not ({missing}): panels can remember deleted cards.
function existing(store, ids) {
  const found = [];
  const missing = [];
  for (const id of new Set(ids || [])) {
    try {
      store.getEntry(id);
      found.push(id);
    } catch {
      missing.push(id);
    }
  }
  return { found, missing };
}

module.exports = { existing, cardJson, cardSchema, cardToAction, projectJson };
