// A story's own writing style: how much to describe, the tone, the words to use
// and to avoid, and a sample of the writer's own prose. It is saved with the story
// (project), sent with every request that writes, and the avoid list is checked
// afterwards, because small models drift back to flowery language.
const DETAILS = {
  spare: {
    label: 'Spare',
    rule: 'SPARE. Say what happens in plain, everyday words. At most one adjective for a thing, short sentences, no stacked adjectives, no similes (no "like a…" or "as if…"), no poetic filler. Do not stop the action to describe. Write "The yellow flower swayed in the wind." and never "The bright, translucent, sun-yellow flower swayed to the music of the wind."',
  },
  balanced: {
    label: 'Balanced',
    rule: 'BALANCED. Plain prose with an occasional vivid image. Keep description brief and never put more than two adjectives together. Write "The yellow flower swayed in the wind." rather than a long flowery description.',
  },
  rich: {
    label: 'Rich',
    rule: 'RICH. Fuller description and imagery are welcome, but keep the story moving and do not repeat the same image or phrase.',
  },
};

// Flowery filler small models reach for. Avoided unless the writer chose Rich.
const FLOWERY = ['tapestry', 'symphony', 'ethereal', 'translucent', 'iridescent', 'kaleidoscope', 'palpable', 'myriad', 'dance of', 'whispered secrets', 'weaved', 'shimmering', 'a testament to'];

const text = (v, n) => String(v ?? '').replace(/\r/g, '').trim().slice(0, n);

function cleanStyle(input) {
  let raw = input;
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw || '{}');
    } catch {
      raw = {};
    }
  }
  raw = raw && typeof raw === 'object' ? raw : {};
  return {
    detail: DETAILS[raw.detail] ? raw.detail : 'spare',
    tone: text(raw.tone, 300),
    voice: text(raw.voice, 300),
    use: text(raw.use, 800),
    avoid: text(raw.avoid, 800),
    rules: text(raw.rules, 1000),
    sample: text(raw.sample, 2500),
    // how long a scene is when the AI writes several at once (words)
    sceneWords: Math.min(2000, Math.max(100, Math.round(Number(raw.sceneWords)) || 500)),
  };
}

// "gleaming, shimmer; tapestry" -> ['gleaming', 'shimmer', 'tapestry']
const list = (s) => String(s || '').split(/[,;\n]+/).map((x) => x.trim()).filter(Boolean);

function styleBlock(input) {
  const s = cleanStyle(input);
  const lines = [
    `- How much to describe: ${DETAILS[s.detail].rule}`,
    s.tone && `- Tone: ${s.tone}`,
    s.voice && `- Voice, point of view and tense: ${s.voice}`,
    s.use && `- Words and phrases to use where they fit: ${s.use}`,
    s.avoid && `- Never use these words or phrases: ${s.avoid}`,
    s.rules && `- Also: ${s.rules}`,
  ].filter(Boolean);
  if (s.sample) lines.push(`- Write like this sample from the writer: the same rhythm, word choice and amount of description. Do not copy its content.\n"""\n${s.sample}\n"""`);
  return `WRITING STYLE FOR THIS STORY (follow it in everything you write):\n${lines.join('\n')}`;
}

// Words or phrases in the text that the story's style forbids.
function breaches(content, input) {
  const s = cleanStyle(input);
  const banned = [...list(s.avoid), ...(s.detail === 'rich' ? [] : FLOWERY)];
  const found = banned.filter((w) => new RegExp(`(^|[^\\p{L}])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'iu').test(content));
  // Spare prose has hardly any similes; two or more is the flowery habit coming back
  if (s.detail === 'spare' && (content.match(/\b(?:like (?:a|an|the|tiny|small|little)|as if|as though)\b/gi) || []).length >= 2) found.push('similes (“like a…”, “as if…”)');
  return [...new Set(found)];
}

module.exports = { DETAILS, cleanStyle, styleBlock, breaches };
