import { imgUrl } from '../api.js';

export default function HomeView({ projects, series = [], onOpen, onGlobal, onNewProject }) {
  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1>Your Stories</h1>
          <p className="muted">
            Build projects from characters, worlds, items and scenes. Anything in the Global Library can be reused in
            every project.
          </p>
        </div>
        <div className="header-actions">
          <button className="btn" onClick={onGlobal}>🌐 Global Library</button>
          <button className="btn btn-primary" data-tour="new-project" onClick={onNewProject}>＋ New Project</button>
        </div>
      </header>

      {projects.length === 0 ? (
        <div className="empty-state">
          <div className="empty-icon">📚</div>
          <h2>Start your first story</h2>
          <p className="muted">Create a project, then add characters, locations and scenes with as many reference images as you like.</p>
          <button className="btn btn-primary" onClick={onNewProject}>＋ Create a Project</button>
        </div>
      ) : (
        <div className="project-grid">
          {projects.map((p) => (
            <button key={p.id} className="project-card" onClick={() => onOpen(p.id)}>
              <div className="project-cover">
                {p.cover ? <img src={imgUrl(p.cover)} alt="" loading="lazy" /> : <span className="cover-placeholder">📘</span>}
              </div>
              <div className="project-info">
                {p.series_id && <div className="series-label">📚 {series.find((s) => s.id === p.series_id)?.name}</div>}
                <h3 className="truncate">{p.name}</h3>
                {p.description && <p className="muted clamp-2">{p.description}</p>}
                <div className="meta">
                  {p.local_count} entr{p.local_count === 1 ? 'y' : 'ies'}
                  {p.global_count > 0 && ` · ${p.global_count} from global`}
                  {' · '}updated {new Date(p.updated_at).toLocaleDateString()}
                </div>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
