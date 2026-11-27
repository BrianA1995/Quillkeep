import { useEffect, useState } from 'react';
import { api, imgUrl } from '../api.js';
import { Modal } from './Dialogs.jsx';

// Pick one card (single) or several from everything visible in a project.
// children: extra controls shown above the list; badge(entry): optional note shown on an item.
export default function EntryPickerModal({ title, hint, projectId, exclude = [], single = false, okLabel = 'Add', badge, children, onClose, onPick }) {
  const [items, setItems] = useState(null);
  const [filter, setFilter] = useState('');
  const [picked, setPicked] = useState(new Set());
  useEffect(() => {
    setPicked(new Set());
    api.listEntries({ projectId }).then(setItems).catch(() => setItems([]));
  }, [projectId]);
  const visible = (items || []).filter((e) => !exclude.includes(e.id) && (!filter || `${e.name} ${e.category_name}`.toLowerCase().includes(filter.toLowerCase())));
  const toggle = (id) => {
    if (single) return onPick([id]);
    const n = new Set(picked);
    n.has(id) ? n.delete(id) : n.add(id);
    setPicked(n);
  };
  return (
    <Modal
      title={title}
      wide
      onClose={onClose}
      footer={
        <>
          <span className="muted grow">{hint}</span>
          <button className="btn" onClick={onClose}>Cancel</button>
          {!single && <button className="btn btn-primary" disabled={!picked.size} onClick={() => onPick([...picked])}>{okLabel} {picked.size || ''}</button>}
        </>
      }
    >
      {children}
      <div className="row">
        <input className="search grow" type="search" placeholder="Filter…" autoFocus value={filter} onChange={(e) => setFilter(e.target.value)} />
        {!single && visible.length > 0 && (
          <button className="btn btn-small" onClick={() => setPicked(picked.size ? new Set() : new Set(visible.map((e) => e.id)))}>
            {picked.size ? 'Select none' : 'Select all'}
          </button>
        )}
      </div>
      <div className="pick-list">
        {visible.map((e) => (
          <label key={e.id} className={`pick-item ${picked.has(e.id) ? 'selected' : ''}`}>
            <input type={single ? 'radio' : 'checkbox'} checked={picked.has(e.id)} onChange={() => toggle(e.id)} />
            <div className="pick-thumb">{e.cover_thumb || e.cover_file ? <img src={imgUrl(e.cover_thumb || e.cover_file)} alt="" /> : e.category_icon}</div>
            <div className="min-w-0">
              <div className="truncate"><strong>{e.name}</strong></div>
              <div className="meta truncate">{e.category_icon} {e.category_name}{badge?.(e) ? ` · ${badge(e)}` : ''}</div>
            </div>
          </label>
        ))}
        {items && visible.length === 0 && <p className="muted">Nothing to pick.</p>}
      </div>
    </Modal>
  );
}
