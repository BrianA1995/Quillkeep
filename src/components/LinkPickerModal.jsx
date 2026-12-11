import { useEffect, useMemo, useState } from 'react';
import { api, imgUrl } from '../api.js';
import { Modal, useDialogs } from './Dialogs.jsx';

export default function LinkPickerModal({ entry, projectId, initialRole = '', onClose, onLinked }) {
  const dialogs = useDialogs();
  const [items, setItems] = useState(null);
  const [selected, setSelected] = useState(new Set());
  const [filter, setFilter] = useState('');
  const [role, setRole] = useState(initialRole);

  useEffect(() => {
    api.linkCandidates(entry.id, projectId).then(setItems).catch(dialogs.error);
  }, [entry.id, projectId, dialogs]);

  const visible = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return (items || []).filter((e) => !q || e.name.toLowerCase().includes(q) || e.category_name.toLowerCase().includes(q));
  }, [items, filter]);

  const toggle = (id) => {
    const next = new Set(selected);
    next.has(id) ? next.delete(id) : next.add(id);
    setSelected(next);
  };

  async function link() {
    try {
      for (const id of selected) await api.addLink(entry.id, id, role.trim());
      onLinked();
    } catch (err) {
      dialogs.error(err);
    }
  }

  return (
    <Modal
      title={`Link to “${entry.name}”`}
      wide
      onClose={onClose}
      footer={
        <>
          <input className="grow" placeholder="Role for these links (optional), e.g. protagonist, setting" value={role} onChange={(e) => setRole(e.target.value)} />
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={!selected.size} onClick={link}>Link {selected.size || ''}</button>
        </>
      }
    >
      {items === null ? (
        <p className="muted">Loading…</p>
      ) : items.length === 0 ? (
        <p className="muted">There is nothing else to link to yet.</p>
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
                  <div className="truncate">
                    <strong>{e.name}</strong> {e.is_global && <span title="Global">🌐</span>}
                  </div>
                  <div className="meta truncate">{e.category_icon} {e.category_name}</div>
                </div>
              </label>
            ))}
          </div>
        </>
      )}
    </Modal>
  );
}
