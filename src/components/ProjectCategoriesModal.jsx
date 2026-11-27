import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { HELP } from '../help.js';
import { Modal, useDialogs } from './Dialogs.jsx';
import InfoTip from './InfoTip.jsx';

export default function ProjectCategoriesModal({ projectId, onClose, onChanged, onBuild, onEdit }) {
  const dialogs = useDialogs();
  const [cats, setCats] = useState(null);
  const [presets, setPresets] = useState([]);

  const load = useCallback(async () => {
    try {
      setCats(await api.listCategories(projectId, { includeHidden: true }));
    } catch (err) {
      dialogs.error(err);
    }
  }, [projectId, dialogs]);

  useEffect(() => {
    load();
    api.templates().then((t) => setPresets(t.presets)).catch(dialogs.error);
  }, [load, dialogs]);

  async function toggle(c) {
    try {
      await api.setCategoryHidden(projectId, c.id, !c.hidden);
      await load();
      onChanged();
      if (!c.hidden && c.entry_count) {
        dialogs.toast(`“${c.name}” is hidden. Its ${c.entry_count} entr${c.entry_count === 1 ? 'y is' : 'ies are'} kept and will come back if you turn it on again.`);
      }
    } catch (err) {
      dialogs.error(err);
    }
  }

  async function preset(p) {
    const ok = await dialogs.confirm({
      title: `Use the ${p.label} preset`,
      okLabel: 'Apply',
      message: `Show only the built-in categories that suit ${p.label.toLowerCase()} stories? Your custom categories stay as they are. Nothing is deleted.`,
    });
    if (!ok) return;
    try {
      await api.applyPreset(projectId, p.key);
      await load();
      onChanged();
    } catch (err) {
      dialogs.error(err);
    }
  }

  const groups = cats
    ? [
        ['Built-in categories', cats.filter((c) => c.builtin)],
        ['Your shared categories', cats.filter((c) => !c.builtin && !c.project_id)],
        ['This project’s own categories', cats.filter((c) => !c.builtin && c.project_id)],
      ]
    : [];

  return (
    <Modal title="Project Categories" wide onClose={onClose} footer={<button className="btn btn-primary" onClick={onClose}>Done</button>}>
      <p className="muted small-text">
        Choose which categories this project uses. <InfoTip text={HELP.projectCategories} />
      </p>
      <div className="row wrap">
        <span className="meta">Quick presets:</span>
        {presets.map((p) => (
          <button key={p.key} className="btn btn-small" onClick={() => preset(p)}>{p.label}</button>
        ))}
        <InfoTip text={HELP.preset} />
      </div>
      {!cats ? (
        <p className="muted">Loading…</p>
      ) : (
        groups.map(([title, list]) =>
          list.length === 0 ? null : (
            <div key={title} className="cat-group">
              <h3>{title}</h3>
              {list.map((c) => (
                <div key={c.id} className={`cat-row ${c.hidden ? 'off' : ''}`}>
                  <label className="switch">
                    <input type="checkbox" checked={!c.hidden} onChange={() => toggle(c)} />
                    <span className="slider" />
                  </label>
                  <span className="cat-icon">{c.icon}</span>
                  <div className="grow min-w-0">
                    <div className="truncate"><strong>{c.name}</strong></div>
                    {c.description && <div className="meta truncate">{c.description}</div>}
                  </div>
                  <span className="meta">{c.entry_count} entr{c.entry_count === 1 ? 'y' : 'ies'}</span>
                  {!c.builtin && (
                    <button className="btn btn-small" onClick={() => onEdit(c)}>✎ Edit layout</button>
                  )}
                </div>
              ))}
            </div>
          )
        )
      )}
      <button className="btn" onClick={onBuild}>＋ Build a custom category…</button>
    </Modal>
  );
}
