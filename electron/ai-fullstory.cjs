// "Create a full story": the writer gives a premise and what each chapter is about; the AI plans the
// scenes of each chapter, then writes them one request at a time, each following on from the last.
// Chapters and scenes are made as new sections at the end of the story (nothing existing is touched),
// so the writer can edit and fine-tune everything afterwards.
const pictures = require('./ai-pictures.cjs');
const { styleBlock, cleanStyle } = require('./writing-style.cjs');
const { WRITE, PLAN, lines, askPlain, writeScene } = require('./ai-scenes.cjs');
const { tagIds, tagWearing, tagLines } = require('./picture-tags.cjs');
const { paragraphs } = require('./text.cjs');
const { momentsOf } = require('./moments.cjs');
const { existing } = require('./card-json.cjs');

// How the AI is told to treat a chapter's pictures: they set the situation, they are not the text.
const PICTURE_RULE = `HOW TO USE THE PICTURES OF A CHAPTER: each says who is there, where, and roughly what is going on at one moment. They are NOT text to write. Never retell or reword them. Write the story around them with new dialogue, action and thought, and use only a detail or two in passing. The writer's own words about a picture are what happens: follow them exactly.`;

let stopping = false;
const stop = () => {
  stopping = true;
};

const MAX_CHAPTERS = 30;

// What the writer filled in, tidied. Chapters with nothing said about them are dropped.
function cleanChapters(input) {
  return (Array.isArray(input) ? input : [])
    .map((c, i) => ({ title: String(c?.title || '').trim().slice(0, 120) || `Chapter ${i + 1}`, about: String(c?.about || '').trim().slice(0, 1500), nodeId: String(c?.nodeId || ''), named: !!String(c?.title || '').trim() }))
    .filter((c) => c.about || c.nodeId)
    .slice(0, MAX_CHAPTERS);
}

async function writeFullStory(store, settings, request, { accessOf }) {
  const access = accessOf(settings);
  if (access.story !== 'edit') throw new Error('Set Story to “Can see and edit” in Preferences → AI first.');
  const { projectId, premise = '', notes = '', onProgress } = request;
  const chapters = cleanChapters(request.chapters);
  if (!chapters.length) throw new Error('Say what at least one chapter is about.');
  const perChapter = Math.min(8, Math.max(1, Math.round(Number(request.scenesPerChapter)) || 3));
  const style = store.getStyle(projectId);
  const target = cleanStyle(style).sceneWords;
  const contextIds = existing(store, request.contextIds).found;
  const cardsOn = access.cards !== 'none';
  const everything = `${premise} ${chapters.map((c) => c.about).join(' ')}`;
  const nodeOf = (id) => (id ? store.storyData(projectId).nodes.find((n) => n.id === id) || null : null);
  const say = (text) => (typeof onProgress === 'function' ? onProgress(text) : undefined);
  const ask = (system, user, options) => askPlain(settings, system, user, options);

  const outline = chapters.map((c, i) => `${i + 1}. ${c.title}: ${c.about || '(told by its pictures)'}`).join('\n');
  const base = [
    premise.trim() && `THE STORY: ${premise.trim()}`,
    `THE WHOLE STORY, CHAPTER BY CHAPTER:\n${outline}`,
    notes && `NOTES FROM THE WRITER: ${notes}`,
  ].filter(Boolean);
  let system = `${WRITE}${style ? `\n\n${styleBlock(style)}` : ''}`;
  const wear = request.wearing || {};

  stopping = false;
  const made = [];
  const recaps = [];
  let tail = '';
  let scenes = 0;
  let stopped = false;

  for (let c = 0; c < chapters.length && !stopped; c += 1) {
    const chapter = chapters[c];
    const where = `Chapter ${c + 1} of ${chapters.length}`;
    // the pictures the writer put in this chapter, read if they have not been, and who is tagged in them
    let own = nodeOf(chapter.nodeId);
    if (own?.pictures.length) {
      if (own.pictures.some((p) => !p.seen)) {
        say(`${where}: looking at its pictures…`);
        try {
          await pictures.look(store, settings, own.pictures, cardsOn ? contextIds : []);
        } catch {
          /* the writer's own notes still count */
        }
        own = nodeOf(chapter.nodeId);
      }
      for (const p of own.pictures) p.tagText = tagLines(store, p).join('; ');
    }
    const shown = (own?.pictures || []).slice(0, pictures.MAX_READ).filter(pictures.momentText);
    if (!chapter.about) {
      if (!shown.length) continue;
      chapter.about = 'Told by its pictures: write what they show happening.';
    }
    const cards = cardsOn ? existing(store, [...contextIds, ...tagIds(shown)]).found : [];
    const worn = { ...tagWearing(shown), ...wear };
    const facts = cards.length ? pictures.facts(store, cards, worn, `${everything} ${shown.map((p) => p.note).join(' ')}`) : '';
    const wornText = cards.length ? pictures.wornBlock(store, cards, worn) : '';
    const pictureText = shown.length
      ? `PICTURES IN THIS CHAPTER (moments, in the order they happen; pictures under one moment are details of that ONE moment):\n${momentsOf(shown).map((group, k) => (group.length > 1 ? `Moment ${k + 1}:\n${group.map((p) => `- ${pictures.momentText(p)}`).join('\n')}` : `Moment ${k + 1}:\n${pictures.momentText(group[0])}`)).join('\n\n')}`
      : '';
    const sayChapter = [facts && `PEOPLE AND PLACES:\n${facts}`, wornText].filter(Boolean);
    const chapterBase = [...sayChapter, ...base];
    system = `${WRITE}\n${shown.length ? `${PICTURE_RULE}\n` : ''}${style ? `\n${styleBlock(style)}` : ''}`;
    // 1. what happens in each scene of this chapter
    say(`${where}: planning its scenes…`);
    let beats = [];
    if (perChapter > 1) {
      try {
        const user = [...chapterBase, pictureText, recaps.length && `WHAT HAS HAPPENED SO FAR:\n${recaps.join('\n')}`, `Plan the ${perChapter} scenes of chapter ${c + 1}, “${chapter.title}”: ${chapter.about}${shown.length ? ` Spread the pictures over the scenes${own.picture_mode === 'views' ? ' (they are views of one scene, so they all belong to the scene where it happens)' : ', in order'}.` : ''}`].filter(Boolean).join('\n\n');
        beats = lines(await ask(PLAN.replace('N lines', `${perChapter} lines`), user, { maxTokens: 800 }), perChapter);
      } catch {
        beats = [];
      }
    }
    while (beats.length < perChapter) beats.push(perChapter === 1 ? chapter.about : '');
    // a chapter that already exists because it holds pictures is written into, not duplicated
    let chapterNode = own;
    if (chapterNode) {
      if (chapter.named) store.updateStoryNode(chapterNode.id, { title: chapter.title }); // only a title the writer typed
    } else chapterNode = store.createStoryNode({ projectId, title: chapter.title, parentId: request.parentId || null });
    made.push(chapterNode.id);

    // 2. one request per scene
    for (let s = 0; s < perChapter; s += 1) {
      if (stopping) {
        stopped = true;
        break;
      }
      say(`${where}, ${perChapter > 1 ? `scene ${s + 1} of ${perChapter}` : 'writing it'}: writing and checking…`);
      const beat = beats[s];
      const user = [
        ...chapterBase,
        pictureText,
        recaps.length && `WHAT HAS HAPPENED SO FAR (earlier chapters):\n${recaps.join('\n')}`,
        perChapter > 1 && beats.some(Boolean) && `PLAN FOR THIS CHAPTER:\n${beats.map((b, k) => `Scene ${k + 1}: ${b}`).join('\n')}`,
        tail && `THE STORY SO FAR (end; follow straight on from it, do not repeat it):\n${tail.slice(-3000)}`,
        perChapter > 1
          ? `Write Scene ${s + 1} of ${perChapter} of chapter ${c + 1}, “${chapter.title}”, and nothing else, about ${target} words, and never more than ${Math.round(target * 1.4)}. It covers: ${(beat || chapter.about).replace(/[.\s]+$/, '')}.${s < perChapter - 1 ? ` Stop there: the next scene comes after, so do not write what happens in it.` : ' This is the last scene of the chapter.'}`
          : `Write chapter ${c + 1}, “${chapter.title}”, as one piece, about ${target} words, and never more than ${Math.round(target * 1.4)}. It covers: ${chapter.about}`,
      ].filter(Boolean).join('\n\n');
      const said = shown.map((p) => [p.note, p.tagText].filter(Boolean).join('; ')).filter(Boolean).join('\n');
      const rules = [facts && `PEOPLE:\n${facts}`, premise && `THE STORY: ${premise}`, `THIS CHAPTER: ${chapter.about}`, beat && `THIS SCENE: ${beat}`, said && `THE WRITER SAYS ABOUT THE PICTURES:\n${said}`, notes].filter(Boolean).join('\n');
      const text = await writeScene(settings, { system, user, rules, target, previous: tail, style });
      if (!text) continue;
      if (perChapter > 1) {
        const scene = store.createStoryNode({ projectId, title: `Scene ${s + 1}`, parentId: chapterNode.id });
        store.updateStoryNode(scene.id, { content: paragraphs(text) });
        made.push(scene.id);
      } else {
        store.updateStoryNode(chapterNode.id, { content: `${chapterNode.content || ''}${paragraphs(text)}` });
      }
      scenes += 1;
      tail = text;
    }
    recaps.push(`Chapter ${c + 1} (${chapter.title}): ${beats.filter(Boolean).join(' ') || chapter.about}`.slice(0, 700));
  }
  return { chapters: made.length ? Math.min(chapters.length, recaps.length) : 0, scenes, ids: made, stopped };
}

module.exports = { writeFullStory, stop };
