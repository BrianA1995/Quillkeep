import InfoTip from './InfoTip.jsx';
import { HELP } from '../help.js';

export default function Sidebar({ projects, current, libraryPath, onHome, onGlobal, onProject, onNewProject, onPreferences, aiEnabled, onToggleAi }) {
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
        <button className={`nav-item ${current === null ? 'active' : ''}`} onClick={onGlobal}>
          <span className="nav-icon">🌐</span> Global Library
        </button>
        <div className="nav-heading">
          <span>Projects</span>
          <button className="icon-btn small" title="New project (Ctrl+N)" onClick={onNewProject}>＋</button>
        </div>
        <div className="nav-projects">
          {projects.length === 0 && <div className="nav-empty">No projects yet</div>}
          {projects.map((p) => (
            <button
              key={p.id}
              className={`nav-item ${current === p.id ? 'active' : ''}`}
              onClick={() => onProject(p.id)}
              title={p.name}
            >
              <span className="nav-icon">📘</span>
              <span className="truncate">{p.name}</span>
            </button>
          ))}
        </div>
      </nav>
      <div className="sidebar-footer">
        <div className="nav-item ai-toggle">
          <span className="nav-icon">✨</span>
          <span className="grow">AI Assistant <InfoTip text={HELP.aiSwitch} /></span>
          <label className="switch" title={aiEnabled ? 'AI is on' : 'AI is off'}>
            <input type="checkbox" checked={!!aiEnabled} onChange={onToggleAi} />
            <span className="slider" />
          </label>
        </div>
        <button className="nav-item" onClick={onPreferences}>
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
