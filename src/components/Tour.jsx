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
    title: 'Welcome to AI Story Telling',
    text: 'Plan and write your stories: characters, places, items and the story itself, all linked together. This walkthrough shows you every part. Leave it any time with Skip.',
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
    text: 'Cards are sorted into categories. Click one to see only those cards, use ＋ Add to make a new card, and 🗂 Categories (top right) to switch categories on or off or design your own.',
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
    text: 'The heart of a card: sections that fit its kind (a character has Basics, Appearance, Personality, Background, Story Arc…). Fill in as much as you like; it saves as you type.',
  },
  {
    target: 'gallery',
    title: 'Pictures and outfits',
    text: 'Drag pictures in, then click one to see it full size. Characters can have outfits (places have areas, items have variants), each with its own pictures and description.',
  },
  {
    target: 'card-actions',
    title: 'Card tools',
    text: '✨ Fill from Pictures lets the AI fill in the card from its pictures. { } JSON shows the card in the format AI tools read and write. You can also copy the profile or share the card with every project.',
  },
  {
    go: 'story',
    target: 'outline',
    title: 'The outline',
    text: 'Your story in drop-downs: a story holds acts, acts hold chapters, chapters hold scenes. ＋ adds a part inside, ↑ ↓ reorder. Click any line to write in it.',
  },
  {
    target: 'toolbar',
    title: 'Formatting',
    text: 'Headings, bold, italics, underline, bullet and numbered lists, indents (or the Tab key), quotes and alignment, just like a word processor.',
  },
  {
    target: 'cast',
    title: 'Names tag themselves',
    text: 'Card names in your writing are underlined automatically, and outfits are tagged next to their character. Everyone in the section is listed here. Select any words and use “Tag as…” to tag them yourself.',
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
    text: 'Switch it on when you want help creating and filling in cards, and off when you don’t. It only sees the cards you give it, and you approve every change first.',
  },
  {
    target: 'prefs',
    title: 'Preferences',
    text: 'Choose the look, where your library is saved, and make backups. Under “AI”, pick a free model on your own computer or an online one with an API key.',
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
