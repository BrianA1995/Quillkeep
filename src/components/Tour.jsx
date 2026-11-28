import { useCallback, useEffect, useLayoutEffect, useState } from 'react';

// First-run guided tour: the screen is dimmed except for the part being
// explained. Targets are elements with a matching data-tour attribute; a step
// without a target (or whose target isn't on screen) is shown in the middle.
const STEPS = [
  {
    title: 'Welcome to AI Story Telling',
    text: 'A place to plan and write your stories: characters, places, items and the story itself, all linked together. This quick tour shows you around. You can leave it at any time.',
  },
  {
    target: 'new-project',
    title: 'Start with a project',
    text: 'Make one project for each book or story. It comes with categories for characters, races, places, items and more, which you can change later.',
  },
  {
    target: 'projects',
    title: 'Your projects',
    text: 'Every project appears here. Use the 📚 button to make a series (like a trilogy) and keep its books together in order.',
  },
  {
    target: 'global',
    title: 'Global Library',
    text: 'Cards you put here (a character, a world, a magic system) can be used in every project. Change them once and every book sees the change.',
  },
  {
    title: 'Inside a project',
    text: '“Story” is where you write, in acts, chapters and scenes, with bold, italics, lists and more. Names of characters, places and outfits are tagged automatically as you type, and ⬇ Export saves it as a Word document. “Story Cards” holds a detailed card for everything in your world, with pictures. Hover over any ⓘ for help.',
  },
  {
    target: 'ai',
    title: 'Optional AI helper',
    text: 'Switch the AI on when you want help and off when you don’t. It only reads and changes the cards you give it, and shows you every change before saving. Set it up in Preferences → AI.',
  },
  {
    target: 'prefs',
    title: 'Preferences',
    text: 'Change the look, choose where your library is saved and make backups, and set up the optional AI: a free model on your own computer, or an online one with an API key.',
  },
  {
    title: 'You’re ready',
    text: 'Create your first project to begin. You can see this tour again from Help → Show the Tour, and the User Guide (Help menu) explains everything step by step.',
  },
];

const PAD = 8;

export default function Tour({ onDone }) {
  const [i, setI] = useState(0);
  const [rect, setRect] = useState(null);
  const step = STEPS[i];
  const last = i === STEPS.length - 1;

  const measure = useCallback(() => {
    const el = step.target && document.querySelector(`[data-tour="${step.target}"]`);
    const r = el && el.getBoundingClientRect();
    setRect(r && r.width && r.height ? { top: r.top - PAD, left: r.left - PAD, width: r.width + PAD * 2, height: r.height + PAD * 2 } : null);
  }, [step]);

  useLayoutEffect(measure, [measure]);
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

  // Card beside the highlighted part: to its right if there's room, else below or above.
  let cardStyle = {};
  if (rect) {
    const w = 360;
    if (rect.left + rect.width + w + 24 < window.innerWidth) cardStyle = { left: rect.left + rect.width + 16, top: Math.max(16, Math.min(rect.top, window.innerHeight - 260)) };
    else if (rect.top + rect.height + 240 < window.innerHeight) cardStyle = { left: Math.max(16, Math.min(rect.left, window.innerWidth - w - 16)), top: rect.top + rect.height + 16 };
    else cardStyle = { left: Math.max(16, Math.min(rect.left, window.innerWidth - w - 16)), bottom: window.innerHeight - rect.top + 16 };
  }

  return (
    <div className="tour" role="dialog" aria-modal="true" aria-label="Guided tour">
      {rect ? <div className="tour-hole" style={rect} /> : <div className="tour-dim" />}
      <div className={`tour-card ${rect ? '' : 'centered'}`} style={cardStyle}>
        <div className="tour-step">{i + 1} of {STEPS.length}</div>
        <h3>{step.title}</h3>
        <p>{step.text}</p>
        <div className="row">
          <button className="btn btn-small btn-ghost" onClick={onDone}>{last ? 'Close' : 'Skip tour'}</button>
          <span className="grow" />
          {i > 0 && <button className="btn btn-small" onClick={() => setI(i - 1)}>Back</button>}
          <button className="btn btn-small btn-primary" autoFocus onClick={() => (last ? onDone() : setI(i + 1))}>{last ? 'Start writing' : 'Next'}</button>
        </div>
        <div className="tour-dots">
          {STEPS.map((_, n) => <span key={n} className={n === i ? 'on' : ''} />)}
        </div>
      </div>
    </div>
  );
}
