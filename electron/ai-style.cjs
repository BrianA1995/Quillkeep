// Keeping reference material from turning into the story. Small models recite
// whatever they are handed, so notes lose their camera angles before they are
// sent, and a passage that still talks about views is rewritten once.
const providers = require('./ai-providers.cjs');
const { breaches, styleBlock } = require('./writing-style.cjs');

const PROSE_RULES = [
  '- The notes about people, places and pictures are private reference, not text to repeat. Never list a person’s features or clothes one after another.',
  '- Show looks only in passing: one or two details at a time, when a character would notice them while something happens.',
  '- Notes about people and their outfits are only for what they look like. They are not the scene: take no setting, pose, action or viewpoint from them.',
  '- The scene comes from the section’s own pictures, seen the way they show it. If it has none, invent the setting and events yourself from the request and the story so far.',
  '- Keep description short and plain. One simple adjective is enough: "The yellow flower swayed in the wind", never a string of adjectives or poetic images.',
  '- Write what happens (actions, speech, thoughts). Never describe anyone from the front, then the side, then the back, and never mention views, angles, pictures, cameras or viewers.',
];

// "Front view: …", "from the side, …", "seen from behind" -> just the details.
const ANGLE = '(?:front|back|rear|side|left|right|profile|three[- ]quarter|3/4)';
const scrub = (text) =>
  String(text || '')
    .replace(new RegExp(`\\b(?:the |a |this )?${ANGLE}(?: side)?[- ](?:view|angle|shot)(?: (?:of|shows?|reveals?)\\b)?\\s*[:,-]?\\s*`, 'gi'), '')
    .replace(new RegExp(`\\b(?:(?:seen|viewed|shown) )?(?:from|in) (?:the )?(?:${ANGLE}|behind)(?: view| side| angle)?\\s*[,:]\\s*`, 'gi'), '')
    // "Back: laced up" -> "laced up"
    .replace(/(^|[.;]\s+|\n)(?:front|back|rear|side)(?: side)?\s*:\s*/gi, '$1')
    .replace(/\b(?:in|from) (?:the|this) (?:picture|image|photo|illustration|drawing)\s*[,:]?\s*/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

const VIEW_TALK = new RegExp(
  [
    `\\b${ANGLE}[- ]view\\b`,
    `\\bview(?:ed)? from (?:the )?(?:${ANGLE}|behind)\\b`,
    `\\bfrom the (?:front|side|back|rear),? (?:she|he|they|her|his|their)\\b`,
    `\\bfrom (?:behind|the (?:front|side|back|rear)),`,
    `\\b(?:in|from) (?:the|this) (?:picture|image|photo|angle)\\b`,
    `\\bthe (?:viewer|camera)\\b`,
  ].join('|'),
  'gi'
);
const viewTalk = (text) => (String(text || '').match(VIEW_TALK) || []).length;

const REWRITE = `You edit a passage of a story. It reads like someone studying pictures of a person.
Rewrite it as ordinary story prose: remove every mention of views, angles, pictures and viewers, and stop describing a person
side by side or part by part. Keep the events, names, tense and point of view. It may become shorter.
Reply with the passage only.`;

// One retry for story text that talks about views; the better version is kept.
async function unview(settings, text) {
  if (!viewTalk(text)) return text;
  try {
    const raw = await providers.chat(settings, [{ role: 'system', content: REWRITE }, { role: 'user', content: text }], { json: false });
    const next = String(raw || '').replace(/<think>[\s\S]*?<\/think>/g, '').replace(/^```\w*\s*|\s*```$/g, '').trim();
    return next && viewTalk(next) < viewTalk(text) ? next : text;
  } catch {
    return text; // the first version is still usable
  }
}

// One retry for words and phrases the story's style forbids; the better version is kept.
async function restyle(settings, text, style) {
  const found = breaches(text, style);
  if (!found.length) return text;
  try {
    const system = `You edit a passage of a story to fit its style. Rewrite it so that it does not use these words or phrases: ${found.join(', ')}.
Say the same thing in plainer, shorter words. Keep the events, names, tense and point of view.
${styleBlock(style)}
Reply with the passage only.`;
    const raw = await providers.chat(settings, [{ role: 'system', content: system }, { role: 'user', content: text }], { json: false });
    const next = String(raw || '').replace(/<think>[\s\S]*?<\/think>/g, '').replace(/^```\w*\s*|\s*```$/g, '').trim();
    return next && breaches(next, style).length < found.length ? next : text;
  } catch {
    return text;
  }
}

// Story text on its way to the writer: no talk of views, none of the words the story's style forbids.
const polish = async (settings, text, style) => restyle(settings, await unview(settings, text), style);

module.exports = { PROSE_RULES, scrub, viewTalk, unview, polish };
