import { useEffect, useMemo, useState } from 'react';
import { api, imgUrl } from '../api.js';
import { Modal, useDialogs } from './Dialogs.jsx';

export default function AddGlobalModal({ projectId, onClose, onAdded }) {
  const dialogs = useDialogs();
  const [items, setItems] = useState(null);
  const [selected, setSelected] = useState(new Set());
  const [filter, setFilter] = useState('');

  useEffect(() => {
    api.availableGlobals(projectId).then(setItems).catch(dialogs.error);
  }, [projectId, dialogs]);

  const visible = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return (items || []).filter(
      (e) => !q || e.name.toLowerCase().includes(q) || e.category_name.toLowerCase().includes(q) || e.tags.some((t) => t.toLowerCase().includes(q))
    );
  }, [items, filter]);

  const toggle = (id) => {
    const next = new Set(selected);
    next.has(id) ? next.delete(id) : next.add(id);
    setSelected(next);
  };

  async function add() {
    try {
      await api.linkGlobals(projectId, [...selected]);
      dialogs.toast(`Added ${selected.size} global entr${selected.size === 1 ? 'y' : 'ies'} to this project`);
      onAdded();
    } catch (err) {
      dialogs.error(err);
    }
  }

  return (
    <Modal
      title="Add from Global Library"
      wide
      onClose={onClose}
      footer={
        <>
          <span className="muted grow">Linked entries stay in sync: edits show up in every project that uses them.</span>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={!selected.size} onClick={add}>Add {selected.size || ''}</button>
        </>
      }
    >
      {items === null ? (
        <p className="muted">Loading…</p>
      ) : items.length === 0 ? (
        <p className="muted">
          There are no global entries left to add. Create them in the 🌐 Global Library, or open an entry in a project and click
          “Make Global”.
        </p>
      ) : (
        <>
          <input className="search" type="search" placeholder="Filter…" value={filter} onChange={(e) => setFilter(e.target.value)} autoFocus />
          <div className="pick-list">
            {visible.map((e) => (
              <label key={e.id} className={`pick-item ${selected.has(e.id) ? 'selected' : ''}`}>
                <input type="checkbox" checked={selected.has(e.id)} onChange={() => toggle(e.id)} />
                <div className="pick-thumb">
                  {e.cover_thumb || e.cover_file ? <img src={imgUrl(e.cover_thumb || e.cover_file)} alt="" /> : e.category_icon}
                </div>
                <div className="min-w-0">
                  <div className="truncate"><strong>{e.name}</strong></div>
                  <div className="meta truncate">{e.category_icon} {e.category_name}{e.summary ? ` · ${e.summary}` : ''}</div>
                </div>
              </label>
            ))}
          </div>
        </>
      )}
    </Modal>
  );
}
