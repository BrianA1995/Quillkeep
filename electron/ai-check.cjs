// A second look at what the AI wrote. Small models drop an instruction as soon as the scene gets
// interesting: a secret is said out loud, or what the writer said happens does not. So the text is
// checked against the writer's own words, and written again once if it breaks them.
const providers = require('./ai-providers.cjs');
const { echoed } = require('./text.cjs');

const JUDGE = `You check a piece of story text against what the writer asked for and the facts about the characters.
Reply NONE if the text follows all of it. Otherwise reply with one short line per problem, each saying what is wrong and quoting the words that break it.
Check these and nothing else:
- what the writer says happens really happens, and nothing in the text goes against it;
- a secret stays secret: no character says it aloud, or gives it away, to a person who must not know it. Go through every line a character speaks (they are listed again at the end) and check each one against the secrets;
- the facts about the people (names, who knows what, what they are like) are not contradicted.
Do not judge the style. Do not suggest improvements.`;

// Every line a character says aloud, listed again so the check does not skim past them.
function spoken(text) {
  const said = (String(text).match(/[“"][^”"\n]{3,300}[”"]/g) || []).slice(0, 40);
  return said.length ? `\n\nEVERY LINE SPOKEN ALOUD IN IT:\n${said.map((q) => `- ${q}`).join('\n')}` : '';
}

// Returns the problems found (a short text), or '' when there are none or the check could not be done.
async function problems(settings, { rules, text }) {
  if (!String(rules || '').trim() || !String(text || '').trim()) return '';
  try {
    const reply = String(
      await providers.chat(settings, [{ role: 'system', content: JUDGE }, { role: 'user', content: `WHAT THE WRITER ASKED FOR, AND THE FACTS:\n${rules}\n\nTEXT TO CHECK:\n${text}${spoken(text)}` }], { json: false, maxTokens: 400 })
    ).trim();
    if (!reply || /^none\b/i.test(reply) || /^(no problems?|nothing)\b/i.test(reply)) return '';
    return reply.slice(0, 800);
  } catch {
    return '';
  }
}

// Write, check, and write once more with the problems named when the check finds any.
// `write(extra)` returns the text; `extra` is '' the first time.
async function checked(settings, { rules, write }) {
  const first = await write('');
  const found = await problems(settings, { rules, text: first });
  if (!found) return first;
  const again = await write(`THE LAST ATTEMPT BROKE WHAT THE WRITER ASKED FOR. Fix every one of these problems and keep the rest:\n${found}`);
  return again || first;
}

// A scene far shorter than asked for is written once more, told how long it should be.
async function longEnough(text, target, write) {
  const have = (String(text).match(/\S+/g) || []).length;
  if (have >= target * 0.4) return text;
  const again = await write(`THE LAST ATTEMPT WAS FAR TOO SHORT (${have} words). Write the whole scene, about ${target} words, with its dialogue and action.`);
  return again && (again.match(/\S+/g) || []).length > have ? again : text;
}

// A scene that mostly repeats the one before it is written once more, told so.
async function unrepeated(text, before, write) {
  if (!before || echoed(text, before) <= 0.15) return text;
  const again = await write('YOUR LAST ATTEMPT REPEATED THE SCENE BEFORE IT. Do not do that. Start where that scene ended, with something new happening: new words, new actions, new places or events. Do not describe the same moments again.');
  return again && echoed(again, before) < echoed(text, before) ? again : text;
}

module.exports = { checked, unrepeated, longEnough };
