// "Write scene 1, 2 and 3 in chapter 3": a small model given all of that in one request
// writes one blob and calls it three scenes. So it is split up here: first a plan of
// what each scene does, then one request per scene, each saved as its own new section.
const providers = require('./ai-providers.cjs');
const { PROSE_RULES, polish } = require('./ai-style.cjs');
const { styleBlock, cleanStyle } = require('./writing-style.cjs');
const { checked, unrepeated, longEnough } = require('./ai-check.cjs');

const WORDS = { two: 2, three: 3, four: 4, five: 5, six: 6 };

// How many scenes the writer is asking for, and what to call them. null when it is not that kind of request.
function scenesAsked(text) {
  const t = String(text || '');
  const list = t.match(/\bscenes?\s+((?:\d+(?:\s*(?:,|and|&|to|through|thru|-|–)\s*)*)+)/i);
  let numbers = [];
  if (list) {
    const raw = list[1];
    const found = (raw.match(/\d+/g) || []).map(Number);
    numbers = /(?:to|through|thru|-|–)\s*\d+\s*$/i.test(raw.trim()) && found.length === 2 && found[1] > found[0]
      ? Array.from({ length: found[1] - found[0] + 1 }, (_, i) => found[0] + i)
      : found;
  }
  if (numbers.length < 2) {
    const m = t.match(/\b(two|three|four|five|six)\s+(?:more\s+)?scenes\b/i);
    if (m) numbers = Array.from({ length: WORDS[m[1].toLowerCase()] }, (_, i) => i + 1);
  }
  numbers = [...new Set(numbers)].filter((n) => n > 0 && n < 100).slice(0, 8);
  return numbers.length >= 2 ? numbers : null;
}

// The section the scenes go inside: the one the request names ("chapter 3"), else the one open.
function container(nodes, instruction, openId) {
  const text = String(instruction || '').toLowerCase();
  const named = nodes
    .filter((n) => n.title && text.includes(n.title.toLowerCase()))
    .sort((a, b) => b.title.length - a.title.length)[0];
  return named || nodes.find((n) => n.id === openId) || null;
}

const PLAN = `You plan scenes for a novelist. Reply with exactly N lines, one per scene, in order: "1. <what happens in scene 1>", "2. ..." and so on.
Each line is one sentence about what the characters do and say, and what changes by the end of it. The scenes must follow on from each other and move toward what the writer wants; do not finish the whole story in the first scene.
Keep to the facts you are given. Respect who knows what: a secret stays secret from anyone who is not told it. Use no names other than the ones given.`;

const WRITE = `You are a novelist's writing assistant. Reply with story prose only: no headings, no notes, no list, no title.
Write ONE scene. Show it with dialogue and action: what the characters say out loud, do, notice and feel. Write plain, concrete sentences in short paragraphs.
Keep to the facts you are given and never contradict them. A secret stays secret from anyone who has not been told it: characters never say it aloud to the person it is hidden from.
Use only the names given. Do not invent other people. Match the tense and point of view of the story so far; if there is none, use close third person, past tense.
${PROSE_RULES.join('\n')}`;

// Longer than the writer asked for by a lot: cut back to the last whole paragraph that fits,
// or failing that the last whole sentence.
function capWords(text, max) {
  const count = (s) => (s.match(/\S+/g) || []).length;
  if (count(text) <= max) return text;
  const kept = [];
  for (const p of text.split(/\n\s*\n/)) {
    if (count([...kept, p].join('\n\n')) > max) break;
    kept.push(p);
  }
  // a scene cut to under half its asked length is worse than a long one
  if (kept.length && count(kept.join('\n\n')) >= max / 2) return kept.join('\n\n');
  const end = [...text.matchAll(/\S+/g)][max - 1];
  const head = end ? text.slice(0, end.index + end[0].length) : text;
  const stop = [...head.matchAll(/[.!?…][\"'”’)]*(?=\s|$)/g)].pop();
  const cut = stop ? head.slice(0, stop.index + stop[0].length) : '';
  return count(cut) >= max / 2 ? cut : text;
}

const lines = (text, n) => {
  const out = String(text || '')
    .split('\n')
    .map((l) => l.replace(/^\s*(?:scene\s*)?\d+[.):\-–]\s*/i, '').replace(/^[*\-•]\s*/, '').trim())
    .filter((l) => l.length > 8);
  return out.slice(0, n);
};

const plain = (reply) =>
  String(reply || '')
    .replace(/^```[a-z]*\n?|```$/gim, '')
    .replace(/^\s*(?:#+\s*)?(?:scene\s*\d+[:.\-–]?\s*)\n?/i, '')
    .trim();

// One request to the model, as plain text.
const askPlain = async (settings, system, user, options = {}) =>
  String(await providers.chat(settings, [{ role: 'system', content: system }, { role: 'user', content: user }], { json: false, ...options })).trim();

// One scene: written, checked against the writer's own words, made long enough, kept from repeating
// `previous`, tidied, and cut back to a sensible length. Returns '' when the model gave nothing.
async function writeScene(settings, { system, user, rules, target, previous, style }) {
  const write = async (extra) => plain(await askPlain(settings, system, extra ? `${user}\n\n${extra}` : user, { maxTokens: Math.round(target * 2.6) + 200 }));
  let text = plain(await checked(settings, { rules, write }));
  if (!text) return '';
  text = await longEnough(text, target, write);
  text = await unrepeated(text, previous, write);
  return capWords(await polish(settings, text, style), Math.round(target * 1.5));
}

// Returns a result like the one the assistant gives for any request, or null to carry on normally.
async function writeScenes(store, settings, request, { access, found, cardFacts, style, written, validate, storyContext }) {
  const numbers = scenesAsked(request.instruction);
  if (!numbers || access.story !== 'edit') return null;
  const nodes = store.storyData(request.projectId).nodes;
  const home = container(nodes, request.instruction, request.nodeId);
  if (!home) return null;

  // the section must be one the AI may change; add it when the writer has not
  const parts = [...(request.storyParts || []).filter((p) => p.id !== home.id), { id: home.id, edit: true, only: true }];
  const ctx = storyContext(store, { ...request, storyParts: parts }, access);
  const place = ctx?.sections.find((s) => s.node.id === home.id && s.edit);
  if (!place) return null;

  const target = cleanStyle(style).sceneWords;
  const facts = cardFacts ? cardFacts(`${request.instruction} ${request.notes || ''}`) : '';
  const note = request.notes ? `NOTES FROM THE WRITER: ${request.notes}` : '';
  const before = (home.plain || '').trim();
  const have = nodes.filter((n) => n.parent_id === home.id).map((n) => n.title.toLowerCase());
  const base = [
    facts && `PEOPLE AND PLACES:\n${facts}`,
    before && `THE STORY SO FAR (end of "${home.title}"):\n${before.slice(-2500)}`,
    note,
    `THE WRITER'S REQUEST: ${request.instruction}`,
  ].filter(Boolean);
  const ask = (system, user, options) => askPlain(settings, system, user, options);

  const say = (text) => (typeof request.onProgress === 'function' ? request.onProgress(text) : undefined);
  // 1. what each scene is for
  say(`Planning ${numbers.length} scenes…`);
  let beats = [];
  try {
    beats = lines(await ask(PLAN.replace('N lines', `${numbers.length} lines`), `${base.join('\n\n')}\n\nPlan the ${numbers.length} scenes.`, { maxTokens: 700 }), numbers.length);
  } catch {
    beats = [];
  }
  while (beats.length < numbers.length) beats.push('');

  // 2. one request per scene
  const wrote = [];
  const actions = [];
  const refs = [];
  for (let i = 0; i < numbers.length; i += 1) {
    const title = `Scene ${numbers[i]}`;
    say(`Writing ${title} (${i + 1} of ${numbers.length}), then checking it…`);
    const earlier = wrote.map((w, k) => `${wrote[k].title}:\n${w.text}`).join('\n\n').slice(-3000);
    const user = [
      ...base,
      earlier && `SCENES ALREADY WRITTEN (follow straight on from them; do not repeat them):\n${earlier}`,
      beats.some(Boolean) && `PLAN FOR ALL THE SCENES:\n${beats.map((b, k) => `Scene ${numbers[k]}: ${b}`).join('\n')}`,
      `Write ${title} only (scene ${i + 1} of ${numbers.length}), about ${target} words, and never more than ${Math.round(target * 1.4)}. It covers: ${(beats[i] || 'the next step toward what the writer wants').replace(/[.\s]+$/, '')}.${i > 0 ? ' It begins where the last scene ended: do not introduce the characters or the place again.' : ''}${i < numbers.length - 1 ? ` Stop there: ${`Scene ${numbers[i + 1]}`} comes next, so do not write what happens in it.` : ''}`,
    ].filter(Boolean).join('\n\n');
    const system = `${WRITE}${style ? `\n\n${styleBlock(style)}` : ''}`;
    const rules = [facts && `PEOPLE:\n${facts}`, `THE WRITER'S REQUEST: ${request.instruction}`, note, beats[i] && `THIS SCENE: ${beats[i]}`].filter(Boolean).join('\n');
    const text = await writeScene(settings, { system, user, rules, target, previous: wrote.at(-1)?.text, style });
    if (!text) continue;
    wrote.push({ title, text });
    const ref = `n${i + 1}`;
    refs.push(ref);
    actions.push({ type: 'story_new_section', ref, inside: place.ref, title: have.includes(title.toLowerCase()) ? `${title} (new)` : title, text });
  }
  if (!actions.length) return null;
  const result = validate(store, { reply: `Wrote ${actions.length} separate scenes inside “${home.title}”. Review each one before applying.`, actions }, found, request.projectId, { access, written: ctx, storyOnly: true });
  return result;
}

module.exports = { container, capWords, askPlain, writeScene, writeScenes, WRITE, PLAN, lines, plain };
