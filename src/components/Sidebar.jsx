import { useState } from 'react';
import InfoTip from './InfoTip.jsx';
import { HELP } from '../help.js';

const CLOSED_KEY = 'sidebar-closed-series';
function loadClosed() {
  try {
    return JSON.parse(localStorage.getItem(CLOSED_KEY) || '[]');
  } catch {
    return [];
  }
}

export default function Sidebar({
  projects, series, current, libraryPath, onHome, onGlobal, onProject, onNewProject, onNewSeries, onEditSeries, onDeleteSeries,
  onPreferences, aiEnabled, onToggleAi,
}) {
  const [closed, setClosed] = useState(loadClosed);
  const toggle = (id) => {
    const next = closed.includes(id) ? closed.filter((x) => x !== id) : [...closed, id];
    setClosed(next);
    try {
      localStorage.setItem(CLOSED_KEY, JSON.stringify(next));
    } catch {
      /* convenience only */
    }
  };

  const book = (p, nested) => (
    <button
      key={p.id}
      className={`nav-item ${nested ? 'nav-book' : ''} ${current === p.id ? 'active' : ''}`}
      onClick={() => onProject(p.id)}
      title={p.name}
    >
      <span className="nav-icon">📘</span>
      <span className="truncate">{p.name}</span>
    </button>
  );
  const standalone = projects.filter((p) => !p.series_id);

  return (
    <aside className="sidebar">
      <div className="brand">
        <span className="brand-mark">✦</span>
        <span>AI Story Telling</span>
      </div>
      <nav className="nav">
        <button className={`nav-item ${current === 'home' ? 'active' : ''}`} onClick={onHome}>
          <span className="nav-icon">🏠</span> Home
        </button>
        <button data-tour="global" className={`nav-item ${current === null ? 'active' : ''}`} onClick={onGlobal}>
          <span className="nav-icon">🌐</span> Global Library
        </button>
        <div className="nav-heading" data-tour="projects">
          <span>Projects <InfoTip text={HELP.series} /></span>
          <span>
            <button className="icon-btn small" title="New series (e.g. a trilogy)" onClick={onNewSeries}>📚</button>
            <button className="icon-btn small" title="New project (Ctrl+N)" onClick={() => onNewProject()}>＋</button>
          </span>
        </div>
        <div className="nav-projects">
          {projects.length === 0 && series.length === 0 && <div className="nav-empty">No projects yet</div>}
          {series.map((s) => {
            const books = projects.filter((p) => p.series_id === s.id).sort((a, b) => a.book_order - b.book_order);
            const open = !closed.includes(s.id);
            return (
              <div key={s.id}>
                <div className="nav-item nav-series" title={s.description || s.name}>
                  <button className="nav-twist" onClick={() => toggle(s.id)}>{open ? '▾' : '▸'}</button>
                  <button className="nav-series-name truncate" onClick={() => toggle(s.id)}>📚 {s.name}</button>
                  <span className="nav-series-actions">
                    <button title="Add a book to this series" onClick={() => onNewProject(s.id)}>＋</button>
                    <button title="Rename series" onClick={() => onEditSeries(s)}>✎</button>
                    <button title="Delete series (books are kept)" onClick={() => onDeleteSeries(s)}>🗑</button>
                  </span>
                </div>
                {open && books.map((p) => book(p, true))}
                {open && books.length === 0 && <div className="nav-empty nav-book">No books yet. Use ＋.</div>}
              </div>
            );
          })}
          {standalone.map((p) => book(p, false))}
        </div>
      </nav>
      <div className="sidebar-footer">
        <div className="nav-item ai-toggle" data-tour="ai">
          <span className="nav-icon">✨</span>
          <span className="grow">AI Assistant <InfoTip text={HELP.aiSwitch} /></span>
          <label className="switch" title={aiEnabled ? 'AI is on' : 'AI is off'}>
            <input type="checkbox" checked={!!aiEnabled} onChange={onToggleAi} />
            <span className="slider" />
          </label>
        </div>
        <button className="nav-item" data-tour="prefs" onClick={onPreferences}>
          <span className="nav-icon">⚙️</span> Preferences
        </button>
        {libraryPath && (
          <div className="library-path" title={libraryPath}>
            Library: {libraryPath}
          </div>
        )}
      </div>
    </aside>
  );
}
