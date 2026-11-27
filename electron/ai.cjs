// AI assistant: builds a prompt from ONLY the entries the user put in context,
// asks the model for structured proposals, and validates every proposal so the
// AI can never touch an entry outside that context. Nothing is written until
// the user applies a proposal.
const http = require('http');
const https = require('https');

const SYSTEM = `You are a story-writing assistant inside a worldbuilding app.
You can ONLY see and change the entries listed under CONTEXT. Never mention, change or link any other entry.
Reply with a single JSON object and nothing else:
{
  "reply": "short message to the writer",
  "actions": [
    {"type": "update", "entry": "<context entry id>", "changes": [{"section": "<section key>", "field": "<field key>", "value": "<text, or array of strings for multi fields>"}], "summary": "<optional new one-line summary>"},
    {"type": "create", "ref": "new1", "category": "<category id>", "name": "<name>", "summary": "<one line>", "changes": [{"section": "...", "field": "...", "value": "..."}]},
    {"type": "link", "from": "<context entry id or new ref>", "to": "<context entry id or new ref>", "role": "<relationship, e.g. uncle>"}
  ]
}
Rules:
- Use only section/field keys listed in FIELDS for that entry's category.
- Only update fields the writer asked about; leave everything else alone.
- For dropdown fields prefer one of the listed options.
- If the writer only asks a question, answer in "reply" with an empty "actions" list.`;

function fieldsList(template) {
  return template.sections
    .map((s) => `  [${s.key}] ${s.title}: ` + s.fields.map((f) => `${f.key}${f.type === 'multi' ? '[]' : ''}${f.options && f.options.length ? ` (${f.options.slice(0, 12).join('/')})` : ''}`).join(', '))
    .join('\n');
}

function buildMessages(store, { projectId, contextIds, notes, instruction, history }) {
  const project = projectId ? store.getProject(projectId) : null;
  const cats = store.listCategories(projectId);
  // Connections are limited to ones between context entries, so no other names leak.
  const ctx = contextIds.map((id) => {
    const profile = store.entryProfile(id);
    profile.links = store
      .getEntry(id)
      .links.filter((l) => contextIds.includes(l.entry_id))
      .map((l) => ({ to: l.entry_id, name: l.name, role: l.role }));
    return profile;
  });
  const usedCats = new Set(ctx.map((p) => store.getEntry(p.id).category_id));
  const parts = [];
  parts.push(project ? `PROJECT: ${project.name}${project.description ? ` - ${project.description}` : ''}` : 'SCOPE: Global Library');
  if (notes && notes.trim()) parts.push(`WRITER'S NOTES:\n${notes.trim()}`);
  parts.push(
    'CONTEXT (the only entries you may see or change):\n' +
      (ctx.length
        ? ctx.map((p) => `- id=${p.id} | ${p.name} (${p.category})\n${JSON.stringify({ summary: p.summary, sections: p.sections.map((s) => ({ key: s.key, fields: Object.fromEntries(s.fields.map((f) => [f.key, f.value])) })), groups: p.groups.map((g) => g.name), links: p.links })}`).join('\n')
        : '(none: you may only create new entries)')
  );
  parts.push('CATEGORIES you may create entries in:\n' + cats.map((c) => `- ${c.id}: ${c.name}`).join('\n'));
  const fieldCats = cats.filter((c) => usedCats.has(c.id) || c.builtin === 1 || c.builtin === true);
  parts.push(
    'FIELDS by category:\n' +
      fieldCats.map((c) => `${c.id}:\n${fieldsList(store.resolveTemplate(c))}`).join('\n')
  );
  const messages = [{ role: 'system', content: `${SYSTEM}\n\n${parts.join('\n\n')}` }];
  for (const h of (history || []).slice(-6)) messages.push({ role: h.role, content: h.content });
  messages.push({ role: 'user', content: instruction });
  return messages;
}

function postJson(url, body, timeoutMs = 180000) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const lib = u.protocol === 'https:' ? https : http;
    const data = JSON.stringify(body);
    const req = lib.request(
      { hostname: u.hostname, port: u.port, path: u.pathname, method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) }, timeout: timeoutMs },
      (res) => {
        let text = '';
        res.on('data', (c) => (text += c));
        res.on('end', () => {
          if (res.statusCode >= 400) return reject(new Error(`AI server error ${res.statusCode}: ${text.slice(0, 200)}`));
          try {
            resolve(JSON.parse(text));
          } catch {
            reject(new Error('AI server sent an unreadable response'));
          }
        });
      }
    );
    req.on('timeout', () => req.destroy(new Error('The AI took too long to answer')));
    req.on('error', (err) =>
      reject(err.code === 'ECONNREFUSED' ? new Error('Could not reach the AI. Is Ollama running? (see Preferences → AI)') : err)
    );
    req.end(data);
  });
}

function getJson(url) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    (u.protocol === 'https:' ? https : http)
      .get(u, { timeout: 4000 }, (res) => {
        let t = '';
        res.on('data', (c) => (t += c));
        res.on('end', () => {
          try {
            resolve(JSON.parse(t));
          } catch {
            reject(new Error('Bad response'));
          }
        });
      })
      .on('error', reject)
      .on('timeout', function onTimeout() {
        this.destroy(new Error('timeout'));
      });
  });
}

// Providers: currently local Ollama. Add more here (same signature).
const PROVIDERS = {
  async ollama(settings, messages) {
    const res = await postJson(`${settings.aiUrl.replace(/\/$/, '')}/api/chat`, {
      model: settings.aiModel,
      messages,
      stream: false,
      format: 'json',
      options: { temperature: 0.7, num_ctx: 16384 },
    });
    return res.message && res.message.content;
  },
};

async function status(settings) {
  try {
    const tags = await getJson(`${settings.aiUrl.replace(/\/$/, '')}/api/tags`);
    return { connected: true, models: (tags.models || []).map((m) => m.name) };
  } catch {
    return { connected: false, models: [] };
  }
}

// Turn raw model output into safe proposals. Anything outside the context is dropped.
function validate(store, raw, contextIds, projectId) {
  let parsed;
  try {
    parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch {
    return { reply: String(raw || '').slice(0, 2000), proposals: [], rejected: ['The AI reply was not valid JSON.'] };
  }
  const allowed = new Set(contextIds);
  const visibleCats = new Map(store.listCategories(projectId).map((c) => [c.id, c]));
  const newRefs = new Set();
  const rejected = [];
  const proposals = [];

  const checkChanges = (template, changes, label) => {
    const out = [];
    for (const ch of Array.isArray(changes) ? changes : []) {
      const section = template.sections.find((s) => s.key === ch.section);
      const field = section && section.fields.find((f) => f.key === ch.field);
      if (!field) {
        rejected.push(`${label}: unknown field ${ch.section}.${ch.field}`);
        continue;
      }
      let value = ch.value;
      if (field.type === 'multi') value = Array.isArray(value) ? value.map(String) : String(value || '').split(',').map((v) => v.trim()).filter(Boolean);
      else value = Array.isArray(value) ? value.join(', ') : String(value ?? '');
      out.push({ section: section.key, sectionTitle: section.title, field: field.key, label: field.label, type: field.type, value });
    }
    return out;
  };

  for (const a of Array.isArray(parsed.actions) ? parsed.actions : []) {
    if (a.type === 'create') {
      const cat = visibleCats.get(a.category);
      if (!cat || !a.name) {
        rejected.push(`Create "${a.name || '?'}": unknown or hidden category`);
        continue;
      }
      const ref = String(a.ref || `new${proposals.length + 1}`);
      newRefs.add(ref);
      const changes = checkChanges(store.resolveTemplate(cat), a.changes, a.name);
      proposals.push({ id: `p${proposals.length}`, type: 'create', ref, categoryId: cat.id, categoryName: cat.name, categoryIcon: cat.icon, name: String(a.name).slice(0, 120), summary: String(a.summary || '').slice(0, 200), changes });
    }
  }
  for (const a of Array.isArray(parsed.actions) ? parsed.actions : []) {
    if (a.type === 'update') {
      if (!allowed.has(a.entry)) {
        rejected.push(`Blocked: the AI tried to change an entry that is not in your context (${a.entry}).`);
        continue;
      }
      const entry = store.getEntry(a.entry);
      const current = {};
      for (const d of entry.details) current[`${d.section_key}.${d.field_key}`] = d.value;
      const changes = checkChanges(entry.template, a.changes, entry.name).map((c) => {
        let before = current[`${c.section}.${c.field}`] || '';
        if (c.type === 'multi' && before) {
          try {
            before = JSON.parse(before).join(', ');
          } catch {
            /* keep raw */
          }
        }
        return { ...c, before };
      });
      const summary = a.summary && String(a.summary) !== entry.summary ? String(a.summary).slice(0, 200) : null;
      if (changes.length || summary) {
        proposals.push({ id: `p${proposals.length}`, type: 'update', entryId: entry.id, name: entry.name, categoryIcon: entry.category_icon, summary, summaryBefore: entry.summary, changes });
      }
    } else if (a.type === 'link') {
      const ok = (x) => allowed.has(x) || newRefs.has(x);
      if (!ok(a.from) || !ok(a.to) || a.from === a.to) {
        rejected.push('Blocked: the AI tried to link an entry that is not in your context.');
        continue;
      }
      const label = (x) => (newRefs.has(x) ? proposals.find((p) => p.ref === x).name : store.getEntry(x).name);
      proposals.push({ id: `p${proposals.length}`, type: 'link', from: a.from, to: a.to, fromName: label(a.from), toName: label(a.to), role: String(a.role || '').slice(0, 80) });
    }
  }
  return { reply: String(parsed.reply || '').slice(0, 4000), proposals, rejected };
}

async function ask(store, settings, request) {
  const provider = PROVIDERS[settings.aiProvider];
  if (!provider) throw new Error('No AI provider selected');
  for (const id of request.contextIds) store.getEntry(id); // throws if missing
  const raw = await provider(settings, buildMessages(store, request));
  return validate(store, raw, request.contextIds, request.projectId);
}

// Apply the proposals the user approved. `selection` maps proposal id -> array of
// approved change indexes (or true for whole proposal). Returns created entry ids.
function apply(store, projectId, proposals, selection) {
  const created = {};
  const touched = [];
  for (const p of proposals.filter((x) => x.type === 'create' && selection[x.id])) {
    const e = store.createEntry({ projectId, categoryId: p.categoryId, name: p.name });
    if (p.summary) store.updateEntry(e.id, { summary: p.summary });
    p.changes.forEach((c, i) => {
      if (selection[p.id] === true || selection[p.id].includes(i)) store.setDetail(e.id, c.section, c.field, c.value);
    });
    created[p.ref] = e.id;
    touched.push(e.id);
  }
  for (const p of proposals.filter((x) => x.type === 'update' && selection[x.id])) {
    p.changes.forEach((c, i) => {
      if (selection[p.id] === true || selection[p.id].includes(i)) store.setDetail(p.entryId, c.section, c.field, c.value);
    });
    if (p.summary && (selection[p.id] === true || selection[p.id].includes('summary'))) store.updateEntry(p.entryId, { summary: p.summary });
    touched.push(p.entryId);
  }
  const newRefs = new Set(proposals.filter((x) => x.type === 'create').map((x) => x.ref));
  const resolve = (x) => (newRefs.has(x) ? created[x] : x); // undefined if its create was not approved
  for (const p of proposals.filter((x) => x.type === 'link' && selection[x.id])) {
    const from = resolve(p.from);
    const to = resolve(p.to);
    if (!from || !to) continue;
    store.addLink(from, to, p.role);
    touched.push(from);
  }
  return { created: Object.values(created), touched: [...new Set(touched)] };
}

module.exports = { ask, apply, status, validate, buildMessages };
