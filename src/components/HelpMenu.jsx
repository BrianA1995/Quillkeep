import { useEffect, useRef, useState } from 'react';

// "Help" at the top of the app: the walkthrough, the PDF guide and AI setup.
export default function HelpMenu({ onTour, onGuide, onAiSetup, version }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => !ref.current?.contains(e.target) && setOpen(false);
    const esc = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  const pick = (fn) => () => {
    setOpen(false);
    fn();
  };
  return (
    <div className="help-menu" ref={ref} data-tour="help">
      <button className={`btn btn-small ${open ? 'active' : ''}`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        ❓ Help ▾
      </button>
      {open && (
        <div className="help-dropdown" role="menu">
          <button role="menuitem" onClick={pick(onTour)}>🧭 Run the walkthrough again</button>
          <button role="menuitem" onClick={pick(onGuide)}>📘 User Guide (PDF)</button>
          <button role="menuitem" onClick={pick(onAiSetup)}>✨ Set up the AI</button>
          {version && <div className="meta help-version">AI Story Telling v{version}</div>}
        </div>
      )}
    </div>
  );
}
