// Small text helpers the AI files share: story paragraphs <-> HTML, shortening, tidying a model's reply.
const escapeHtml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const unescapeHtml = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

// Blank-line separated text -> the editor's HTML (one <p> each).
const paragraphs = (text) =>
  String(text)
    .split(/\n\s*\n/)
    .filter((p) => p.trim())
    .map((p) => `<p>${escapeHtml(p.trim()).replace(/\n/g, '<br>')}</p>`)
    .join('');

// Sections written before formatting existed are plain text (as in src/storyText.js).
const asHtml = (content) => (/^\s*</.test(content) ? content : paragraphs(content));

// Lower-case words only, for comparing two texts.
const words = (s) => String(s).toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);

const short = (text, n) => {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n)}…` : t;
};

// A model's reply as plain text: no <think> block, code fence or "Moment 1:" heading.
const plainReply = (raw) =>
  String(raw || '')
    .replace(/<think>[\s\S]*?<\/think>/g, '')
    .trim()
    .replace(/^```\w*\s*|\s*```$/g, '')
    .replace(/^(?:#+ .*|(?:moment|picture|scene) \d+[:.]?)\s*\n/i, '')
    .trim();

// How much of a text is lifted straight from a source: the share of its four-word runs found there.
const grams = (text) => {
  const w = String(text).toLowerCase().match(/[\p{L}']+/gu) || [];
  return w.slice(3).map((_, i) => w.slice(i, i + 4).join(' '));
};
function echoed(text, source) {
  const have = new Set(grams(source));
  const mine = grams(text);
  return mine.length ? mine.filter((g) => have.has(g)).length / mine.length : 0;
}

module.exports = { echoed, escapeHtml, unescapeHtml, paragraphs, asHtml, words, short, plainReply };
