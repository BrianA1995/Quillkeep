import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import { isWeb } from '../api.js';

// First-run walkthrough: the screen is dimmed except for the part being
// explained. Targets are elements with a matching data-tour attribute; a step
// without a target (or whose target isn't on screen) is shown in the middle.
// `go` moves the app to where the step's target lives (the app opens an example
// project for this); later steps stay there until another `go`.
//   go: 'home' | 'cards' (a project's Story Cards tab) | 'card' (a card) | 'story' (a chapter)
const STEPS = [
  {
    go: 'home',
    icon: '📖',
    title: 'Welcome to Quillkeep',
    text: 'Plan and write your stories: characters, places, items and the story itself, all linked together, with an optional AI helper that runs on your own computer. This walkthrough shows every part. Leave it any time with Skip.',
  },
  {
    target: 'new-project',
    title: 'Start with a project',
    text: 'Make one project for each book. It comes ready with categories for characters, races, creatures, places, items, factions, magic, scenes and more.',
  },
  {
    target: 'projects',
    title: 'Your projects and series',
    text: 'Every project is listed here. The 📚 button makes a series (like a trilogy), so a sequel can bring characters and places over from earlier books.',
  },
  {
    target: 'global',
    title: 'Global Library',
    text: 'Cards that belong to every project: a world, a magic system, a recurring hero. Change them once and every book sees it.',
  },
  {
    go: 'cards',
    target: 'tabs',
    title: 'Two tabs in every project',
    text: '“📖 Story” is where you write. “🗂 Story Cards” holds a card for everything in your world. We’ve opened an example project so you can see both.',
  },
  {
    target: 'categories',
    title: 'Categories',
    text: 'Cards are sorted into categories. Only the ones with cards in them are shown; “⋯ empty” reveals the rest, and “＋ Category” designs your own. 🗂 Categories (top right) switches categories on or off.',
  },
  {
    target: 'toolbar-cards',
    title: 'Search and new cards',
    text: 'Search finds names, descriptions, tags and picture captions. “＋ New …” makes a card in the category you are looking at, and “🌐 Add from Global” brings in a shared one.',
  },
  {
    target: 'cards',
    title: 'Your cards',
    text: 'Each card shows its picture and one-line summary. Click a card to open it.',
  },
  {
    go: 'card',
    target: 'profile',
    title: 'A card’s details',
    text: 'The heart of a card: sections that fit its kind (a character has Basics, Appearance, Personality, Background, Story Arc…). Fill in as much as you like; it saves as you type. With the AI on, “✨ Fill with AI” and “Fill all sections” write them for you to approve.',
  },
  {
    target: 'gallery',
    title: 'Pictures and outfits',
    text: 'Drag pictures in, then click one to see it full size. Characters can have outfits (places have areas, items have variants), each with its own pictures and pieces: top, bottom, shoes, makeup and more.',
  },
  {
    target: 'card-actions',
    title: 'The ⋯ More menu',
    text: 'Copy the profile as text, edit the card as JSON, share it with every project (Make global), or delete it. Everything you do not use every day lives in menus like this one, to keep the screen clear.',
  },
  {
    go: 'story',
    target: 'outline',
    title: 'The outline',
    text: 'Your story in drop-downs: a story holds acts, acts hold chapters, chapters hold scenes. Click a line to write in it. Use ⋯ on a line, or right-click it, to add inside, move up or down, or delete.',
  },
  {
    target: 'story-pictures',
    title: 'Pictures for a chapter',
    text: 'Add pictures of what a chapter or scene is about, in the order things happen, with a short note under each. Right-click a picture and choose “Same moment as the picture before” to make it another view of that moment (numbered 2, 2b…), so one chapter can mix a sequence with several angles. Right-click a word in a note to tag who is in it, and what they are wearing.',
  },
  {
    target: 'toolbar',
    title: 'Formatting',
    text: 'Headings, bold, italics, underline, bullet and numbered lists, indents (or the Tab key), quotes and alignment, just like a word processor.',
  },
  {
    target: 'cast',
    title: 'Names tag themselves',
    text: 'Card names in your writing are underlined automatically, and outfits are tagged next to their character. Everyone in the section is listed here. Select any word and right-click it to tag it as a card yourself; it is remembered for the whole story and for the AI.',
  },
  {
    target: 'export',
    title: 'Export to Word',
    text: 'Save your story as a Word document with all its formatting. Acts and chapters become headings, ready to print or send.',
  },
  {
    go: 'home',
    target: 'ai',
    title: 'The AI helper (optional)',
    text: 'Switch it on when you want help and off when you don’t. It only sees the cards and story parts you allow, and you approve every change first. Choose what it may see or edit in Preferences → AI.',
  },
  {
    go: 'story',
    target: 'ai-panel',
    title: 'Chatting with the AI',
    text: 'Ask for a new card, a question about your story, or a rewrite. Type @ to tag a card or an outfit. The Context line shows which cards and which part of the story it can see. Nothing changes until you approve it.',
  },
  {
    target: 'ai-actions',
    title: 'Writing with the AI',
    text: '🖼 “Write from pictures” turns a chapter’s pictures into scenes. 📚 “Create full story” plans chapters and writes the whole story one scene at a time, with pictures and tagged cards if you add them. ✍ “Writing style” sets the tone, detail and scene length for this story.',
  },
  {
    go: 'home',
    target: 'prefs',
    title: 'Preferences',
    text: 'Choose the look, where your library is saved, and make backups. Under “AI”, download the engine and a model to run on your own computer, or use an online one with an API key. You can pick one model for writing and another that looks at pictures.',
  },
  {
    target: isWeb ? 'help' : undefined, // desktop: Help is in the window's menu bar
    icon: '❓',
    title: 'Help is always here',
    text: 'The Help menu at the top of the window (next to File) lets you run this walkthrough again, open the full User Guide (PDF), or set up the AI.',
  },
  {
    icon: '🚀',
    title: 'You’re ready',
    text: 'Explore the example project, or create your own with ＋ New Project. Everything saves automatically as you go.',
  },
];

const PAD = 8;
// where the app should be for step i: the latest `go` at or before it
const placeFor = (i) => STEPS.slice(0, i + 1).reverse().find((s) => s.go)?.go || 'home';

export default function Tour({ onDone, onGo }) {
  const [i, setI] = useState(0);
  const [rect, setRect] = useState(null);
  const [waiting, setWaiting] = useState(false);
  const step = STEPS[i];
  const last = i === STEPS.length - 1;
  const place = placeFor(i);

  useEffect(() => {
    onGo?.(place);
  }, [place, onGo]);

  const measure = useCallback(() => {
    const el = step.target && document.querySelector(`[data-tour="${step.target}"]`);
    const r = el && el.getBoundingClientRect();
    setRect(r && r.width && r.height ? { top: r.top - PAD, left: r.left - PAD, width: r.width + PAD * 2, height: Math.min(r.height, window.innerHeight - r.top - PAD) + PAD * 2 } : null);
  }, [step]);

  // The target may appear a moment later (after moving to another page).
  useLayoutEffect(() => {
    setRect(null);
    if (!step.target) return undefined;
    setWaiting(true);
    let tries = 0;
    let timer;
    const find = () => {
      const el = document.querySelector(`[data-tour="${step.target}"]`);
      if (el) {
        el.scrollIntoView({ block: 'nearest' });
        measure();
        setWaiting(false);
      } else if (++tries < 25) timer = setTimeout(find, 120);
      else setWaiting(false); // not on screen: shown in the middle
    };
    timer = setTimeout(find, 60);
    return () => clearTimeout(timer);
  }, [step, measure]);

  useEffect(() => {
    window.addEventListener('resize', measure);
    const onKey = (e) => {
      if (e.key === 'Escape') onDone();
      if (e.key === 'ArrowRight' || e.key === 'Enter') (last ? onDone() : setI((n) => n + 1));
      if (e.key === 'ArrowLeft') setI((n) => Math.max(0, n - 1));
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('resize', measure);
      window.removeEventListener('keydown', onKey);
    };
  }, [measure, last, onDone]);

  // Card beside the highlighted part: to its right if there's room, else below, above, or in a corner.
  let cardStyle = {};
  if (rect) {
    const w = 360;
    const h = 260;
    const left = Math.max(16, Math.min(rect.left, window.innerWidth - w - 16));
    if (rect.left + rect.width + w + 24 < window.innerWidth) cardStyle = { left: rect.left + rect.width + 16, top: Math.max(16, Math.min(rect.top, window.innerHeight - h)) };
    else if (rect.top + rect.height + h < window.innerHeight) cardStyle = { left, top: rect.top + rect.height + 16 };
    else if (rect.top > h) cardStyle = { left, bottom: window.innerHeight - rect.top + 16 };
    else cardStyle = { right: 32, bottom: 32 };
  }

  return (
    <div className="tour" role="dialog" aria-modal="true" aria-label="Guided walkthrough">
      {rect ? <div className="tour-hole" style={rect} /> : <div className="tour-dim" />}
      {!waiting && (
        <div className={`tour-card ${rect ? '' : 'centered'}`} style={cardStyle}>
          <div className="tour-step">{i + 1} of {STEPS.length}</div>
          {step.icon && !rect && <div className="tour-icon">{step.icon}</div>}
          <h3>{step.title}</h3>
          <p>{step.text}</p>
          <div className="row">
            <button className="btn btn-small btn-ghost" onClick={onDone}>{last ? 'Close' : 'Skip'}</button>
            <span className="grow" />
            {i > 0 && <button className="btn btn-small" onClick={() => setI(i - 1)}>Back</button>}
            <button className="btn btn-small btn-primary" autoFocus onClick={() => (last ? onDone() : setI(i + 1))}>{last ? 'Start writing' : 'Next'}</button>
          </div>
          <div className="tour-dots">
            {STEPS.map((_, n) => <span key={n} className={n === i ? 'on' : ''} />)}
          </div>
        </div>
      )}
    </div>
  );
}
