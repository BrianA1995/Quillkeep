// How much of a conversation the model is given. Small local models have little
// room, so older messages are summarised ("compacted") and, past a hard limit,
// the oldest are left out. Sizes are in characters (about four to a token).
const providers = require('./ai-providers.cjs');

// budget: summary + messages sent word for word; summary: longest summary;
// keep: newest messages a compaction leaves as they are.
const memory = (settings) =>
  !settings || settings.aiProvider === 'local' ? { budget: 8000, summary: 1600, keep: 4 } : { budget: 60000, summary: 6000, keep: 6 };

// The newest messages that fit in `room`, starting with one from the writer and
// taking turns, as chat templates expect. dropped: how many were left out.
function recent(history, room) {
  const list = (history || []).filter((h) => h?.content && (h.role === 'user' || h.role === 'assistant'));
  const kept = [];
  let used = 0;
  for (let i = list.length - 1; i >= 0; i--) {
    const content = String(list[i].content).slice(0, Math.floor(room / 2));
    if (used + content.length > room) break;
    used += content.length;
    kept.unshift({ role: list[i].role, content });
  }
  while (kept[0]?.role === 'assistant') kept.shift();
  const dropped = list.length - kept.length;
  const turns = [];
  for (const m of kept) {
    if (turns.at(-1)?.role === m.role) turns.at(-1).content += `\n${m.content}`;
    else turns.push(m);
  }
  return { turns, dropped };
}

const summaryBlock = (summary) => (summary?.trim() ? `EARLIER IN THIS CHAT (summary):\n${summary.trim()}` : '');

const SUMMARISE = `You shorten a chat between a writer and their writing assistant so it can carry on later.
Write short bullet points, at most 200 words, keeping: what the writer wants and dislikes (tone, style, rules),
decisions and facts agreed about characters, places and plot, what has been done, and what is still open.
Leave out greetings and the wording of any story text (the story itself is kept elsewhere). Plain text only.`;

// Fold messages (and any earlier summary) into one summary.
async function compact(settings, { summary, history }) {
  const limits = memory(settings);
  const lines = (history || []).filter((h) => h?.content).map((h) => `${h.role === 'user' ? 'Writer' : 'Assistant'}: ${String(h.content).slice(0, 800)}`);
  if (!lines.length) return { summary: summary || '' };
  while (lines.length > 1 && lines.join('\n').length > limits.budget * 1.5) lines.shift();
  const raw = await providers.chat(
    settings,
    [
      { role: 'system', content: SUMMARISE },
      { role: 'user', content: [summary?.trim() && `Summary so far (keep what still matters):\n${summary.trim()}`, `The chat:\n${lines.join('\n')}`].filter(Boolean).join('\n\n') },
    ],
    { json: false }
  );
  const text = String(raw || '').replace(/<think>[\s\S]*?<\/think>/g, '').trim();
  if (!text) throw new Error('The AI did not return a summary.');
  return { summary: text.slice(0, limits.summary) };
}

module.exports = { memory, recent, summaryBlock, compact };
