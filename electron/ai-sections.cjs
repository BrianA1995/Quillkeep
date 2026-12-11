// Filling in ONE section of a card: its own request, with the section's own message
// (see section-prompts.cjs). Sections that are not about looks get no pictures, so
// "Personality" is written from the story and the connections instead of repeating
// what the picture shows. Anything the AI leaves out is asked for once more.
const providers = require('./ai-providers.cjs');
const { cardJson, cardSchema, cardToAction } = require('./card-json.cjs');

const SYSTEM = (section, prompt, pictures) => `You fill in ONE section, "${section.title}", of a story card in a worldbuilding app. Do only this section.

HOW TO FILL IT IN:
${prompt}

RULES:
- Fill in EVERY empty field listed under FIELDS. Do not skip any. If the card and the story do not say, choose something that fits them.
- Everything already written on the card and in the story is the writer's own: use it, stay consistent with it, and do not repeat it. Keep each value short: a phrase, or one to three sentences for long text.
- For choice fields use one of the listed options. For list fields give an array of short strings.
- Show how it matters to the story where the section is about that, using the story lines and connections you are given. Never make up names for people who are not mentioned.
${pictures ? '- The pictures are only a source for what can really be seen. Never mention or describe a picture, its background, lighting, art style, or a view (front, back, side).' : '- You are given no pictures. Never mention pictures.'}

Reply with a single JSON object and nothing else:
{"reply": "one short sentence", "fields": {"<field key>": "<value>"}${section.key === 'overview' ? ', "summary": "<one line about this card>"' : ''}}`;

// Everything already written on the card, as plain lines, so the AI builds on it.
function writtenOnCard(entry, now) {
  const lines = [];
  for (const s of entry.template.sections) {
    for (const field of s.fields) {
      const v = now.fields[s.key]?.[field.key];
      if (v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length)) continue;
      lines.push(`${s.title} › ${field.label}: ${Array.isArray(v) ? v.join(', ') : v}`);
    }
  }
  for (const d of entry.details) {
    if (d.field_key.startsWith('custom-') && d.value && d.value !== '[]') lines.push(`${d.label || 'Note'}: ${d.value}`);
  }
  if (entry.notes?.trim()) lines.push(`Notes: ${entry.notes.trim()}`);
  for (const g of entry.groups) if (g.description) lines.push(`${entry.template.groups?.singular || 'Outfit'} “${g.name}”: ${g.description}`);
  return lines.join('\n').slice(0, 4000);
}

// What the writer has already written in the story about this card: the paragraphs
// that name it, by section, in reading order. With none, just the story's outline.
function storyAbout(store, projectId, entry) {
  if (!projectId) return '';
  const nodes = store.storyData(projectId).nodes;
  const order = [];
  const walk = (id) =>
    nodes
      .filter((n) => (n.parent_id || null) === id)
      .sort((a, b) => a.sort_order - b.sort_order)
      .forEach((n) => {
        order.push(n);
        walk(n.id);
      });
  walk(null);
  const name = entry.name.toLowerCase();
  const out = [];
  for (const n of order) {
    const paragraphs = String(n.plain || '').split(/\n+/).filter((p) => p.toLowerCase().includes(name));
    if (paragraphs.length) out.push(`In “${n.title}”:\n${paragraphs.join('\n')}`);
  }
  if (out.length) return out.join('\n\n').slice(0, 5000);
  return order.length ? `(The card is not named in the story yet.) The story's sections: ${order.map((n) => n.title).join(', ')}` : '';
}

const isEmpty = (v) => v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length);

function read(raw, section, parseReply) {
  let parsed;
  try {
    parsed = parseReply(raw);
  } catch {
    const text = String(raw || '');
    parsed = parseReply(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
  }
  // the fields may be nested under the section key; but a field can share the section's name
  // (Overview › overview), so only an object counts as the nested form
  const nested = [parsed.fields?.[section], parsed.card?.fields?.[section]].find((v) => v && typeof v === 'object' && !Array.isArray(v));
  const fields = nested ?? parsed.fields ?? parsed[section] ?? {};
  return { reply: parsed.reply, summary: parsed.summary ?? parsed.card?.summary, fields: fields && typeof fields === 'object' ? fields : {} };
}

async function fillSection(store, settings, { projectId, entryId, section: key }, { validate, parseReply, storyMentions, accessOf }) {
  const entry = store.getEntry(entryId);
  const section = entry.template.sections.find((s) => s.key === key);
  const { prompt, usePictures } = store.sectionPrompt(entryId, key);
  const now = cardJson(store, entryId, { contextIds: [] });
  const known = (k) => now.fields[key]?.[k];

  const main = entry.images.filter((i) => !i.group_id);
  const pool = entry.template.groups && main.length ? main : entry.images;
  const images = usePictures ? pool.slice(0, 6) : [];

  const wanted = cardSchema(entry)
    .split('\n')
    .filter((line) => line.startsWith(`[${key}]`));
  const allowed = new Set(section.fields.map((f) => f.key));
  for (const d of entry.details) if (d.section_key === key && d.field_key.startsWith('custom-')) allowed.add(d.field_key);
  const empty = () => [...allowed].filter((k) => isEmpty(known(k)));
  if (!empty().length && !(key === 'overview' && !now.summary)) return { reply: 'Every field in this section already has something written.', proposals: [], rejected: [] };

  const access = accessOf(settings);
  const project = projectId ? store.getProject(projectId) : null;
  const said = access.story === 'none' ? '' : storyAbout(store, projectId, entry);
  const written = writtenOnCard(entry, now);
  const connections = entry.links.map((l) => `${l.role || 'connected to'} ${l.name}`).join('; ');
  const context = [
    project && `STORY: ${project.name}${project.description ? ` - ${project.description}` : ''}`,
    `CARD: ${entry.name} (${entry.category_name})${entry.summary ? `: ${entry.summary}` : ''}`,
    connections && `CONNECTIONS: ${connections}`,
    written && `ALREADY WRITTEN ON THIS CARD (build on it and never contradict it):\n${written}`,
    said && `ALREADY WRITTEN IN THE STORY ABOUT IT (what the writer has put down; stay consistent with it):\n${said}`,
  ].filter(Boolean);
  const system = `${SYSTEM(section, prompt, images.length > 0)}\n\nCARD AS JSON:\n${JSON.stringify(now)}\n\nFIELDS ([section key] Title: field key "Label" (kind)):\n${wanted.join('\n')}`;

  const ask = async (note) => {
    const user = { content: `${context.join('\n')}\n\n${note}`, ...(images.length ? { images: images.map((i) => store.imageForAi(i.id)) } : {}) };
    return read(await providers.chat(settings, [{ role: 'system', content: system }, { role: 'user', ...user }], { maxTokens: 1800 }), key, parseReply);
  };

  let result;
  const first = `Fill in the empty fields of the "${section.title}" section: ${empty().join(', ')}.`;
  try {
    result = await ask(first);
  } catch (err) {
    if (/see pictures/i.test(err.message)) throw err; // not a bad reply: the model needs to see the card's pictures
    // a story model can run on past the end of the form: once more, told to be brief
    try {
      result = await ask(`${first} Reply with ONLY the JSON object, and keep every value to one to three sentences.`);
    } catch {
      return { reply: '', proposals: [], rejected: [`${section.title}: the AI reply was not valid JSON.`] };
    }
  }
  const got = { ...result.fields };
  const has = (k) => !isEmpty(got[k]) || !isEmpty(known(k));
  const left = [...allowed].filter((k) => !has(k));
  if (left.length) {
    try {
      const more = await ask(`You left these fields empty: ${left.join(', ')}. Fill in only these now. Give every one a value that fits the card and the story.`);
      for (const k of left) if (!isEmpty(more.fields[k])) got[k] = more.fields[k];
    } catch {
      /* what the first answer gave is still useful */
    }
  }
  const usable = (from) => Object.fromEntries(Object.entries(from).filter(([k, v]) => allowed.has(k) && isEmpty(known(k)) && !isEmpty(v)));
  let values = usable(got);
  // nothing usable (the reply used other field names, or none): once more, with the form spelled out
  if (!Object.keys(values).length) {
    const blank = JSON.stringify({ fields: Object.fromEntries(empty().map((k) => [k, ''])) });
    try {
      const again = await ask(`Your last reply had no usable fields. Reply with exactly this JSON, every value filled in: ${blank}`);
      values = usable(again.fields);
      if (!result.summary && again.summary) result.summary = again.summary;
    } catch {
      /* reported below */
    }
    if (!Object.keys(values).length && !(key === 'overview' && result.summary)) {
      return { reply: '', proposals: [], rejected: [`${section.title}: the AI did not fill in any field. Try again.`] };
    }
  }
  // the one-line summary: the model's own, else the first sentence of the overview
  let summary;
  if (key === 'overview' && !now.summary) {
    const overview = String(values.overview || known('overview') || '');
    summary = String(result.summary || '').trim() || (overview.match(/^[^.!?]+[.!?]?/) || [''])[0].trim().slice(0, 200);
  }
  const action = cardToAction(store, entryId, { fields: { [key]: values }, summary: summary || undefined });
  return validate(store, { reply: result.reply, actions: [action] }, [entryId], projectId);
}

module.exports = { fillSection };
