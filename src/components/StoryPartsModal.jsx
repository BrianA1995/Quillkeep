import { useState } from 'react';
import { Modal } from './Dialogs.jsx';

// Choose which parts of the story the AI gets, and which it may change.
// Each section is chosen on its own, so Scene 1 of Chapter 3 and Scene 4 of Chapter 1 can be
// the only ones it sees. Tick "with everything inside" to take the sections inside too; a
// section inside can still have a choice of its own (see the whole story, edit this chapter).
export default function StoryPartsModal({ nodes, parts, canEdit, onClose, onSave }) {
  const [choice, setChoice] = useState(() => Object.fromEntries(parts.map((p) => [p.id, p.edit ? 'edit' : 'read'])));
  const [inside, setInside] = useState(() => Object.fromEntries(parts.map((p) => [p.id, !p.only])));
  const [filter, setFilter] = useState('');

  const rows = [{ id: 'all', title: 'Whole story', depth: 0, parent: null, hasKids: false }];
  const walk = (parentId, depth) => {
    for (const n of nodes.filter((x) => (x.parent_id || null) === parentId)) {
      rows.push({ id: n.id, title: n.title, depth, hasKids: nodes.some((x) => x.parent_id === n.id) });
      walk(n.id, depth + 1);
    }
  };
  walk(null, 1);

  const q = filter.trim().toLowerCase();
  // with a search, show matching sections and the chapters they sit in
  const shown = q
    ? rows.filter((r, i) => {
        if (r.id === 'all') return false;
        const end = rows.findIndex((o, k) => k > i && o.depth <= r.depth);
        return rows.slice(i, end < 0 ? rows.length : end).some((o) => o.title.toLowerCase().includes(q));
      })
    : rows;

  const save = () =>
    onSave(
      rows
        .filter((r) => choice[r.id])
        .map((r) => ({ id: r.id, edit: canEdit && choice[r.id] === 'edit', ...(r.id !== 'all' && !inside[r.id] ? { only: true } : {}) }))
    );
  const picked = rows.filter((r) => choice[r.id]).length;

  return (
    <Modal
      title="Story parts for the AI"
      wide
      onClose={onClose}
      footer={
        <>
          <span className="muted grow">{picked ? `${picked} chosen` : 'Nothing chosen'}. Pick any sections, in any chapter.</span>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" onClick={save}>Save</button>
        </>
      }
    >
      <input className="search" type="search" placeholder="Find a section…" value={filter} onChange={(e) => setFilter(e.target.value)} />
      {shown.map((r) => (
        <div key={r.id} className="row" style={{ paddingLeft: (r.depth || 0) * 20 }}>
          <span className="grow truncate">{r.id === 'all' ? <strong>{r.title}</strong> : r.title}</span>
          {r.hasKids && choice[r.id] && (
            <label className="small-text" title="Also give the AI every section inside this one">
              <input type="checkbox" checked={!!inside[r.id]} onChange={(e) => setInside((c) => ({ ...c, [r.id]: e.target.checked }))} /> with everything inside
            </label>
          )}
          <select style={{ width: 180 }} value={choice[r.id] || ''} onChange={(e) => setChoice((c) => ({ ...c, [r.id]: e.target.value }))}>
            <option value="">{r.id === 'all' ? 'Not added' : 'Not added'}</option>
            <option value="read">Can see</option>
            {canEdit && <option value="edit">Can see and edit</option>}
          </select>
        </div>
      ))}
      {q && shown.length === 0 && <p className="muted">No section matches.</p>}
    </Modal>
  );
}
