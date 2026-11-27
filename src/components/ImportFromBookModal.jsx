import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useDialogs } from './Dialogs.jsx';
import EntryPickerModal from './EntryPickerModal.jsx';

// Bring cards from another book (usually the previous one in the series).
export default function ImportFromBookModal({ project, projects, onClose, onDone }) {
  const dialogs = useDialogs();
  const others = projects.filter((p) => p.id !== project.id);
  // Default: the book just before this one in the same series.
  const previous = others
    .filter((p) => p.series_id && p.series_id === project.series_id && p.book_order < project.book_order)
    .sort((a, b) => b.book_order - a.book_order)[0];
  const [sourceId, setSourceId] = useState((previous || others[0])?.id);
  const [mode, setMode] = useState('copy');
  const [here, setHere] = useState({ ids: [], names: new Set() });

  useEffect(() => {
    api.listEntries({ projectId: project.id })
      .then((list) => setHere({ ids: list.map((e) => e.id), names: new Set(list.map((e) => e.name.toLowerCase())) }))
      .catch(dialogs.error);
  }, [project.id, dialogs]);

  async function bring(ids) {
    try {
      const res = await api.importFromBook(project.id, sourceId, ids, { mode });
      dialogs.toast(`Brought ${res.brought} card${res.brought === 1 ? '' : 's'} into “${project.name}”`);
      if (res.skipped.length) dialogs.error(new Error(`Not brought: ${res.skipped.join('; ')}`));
      onDone();
    } catch (err) {
      dialogs.error(err);
    }
  }

  return (
    <EntryPickerModal
      title={`Bring cards into “${project.name}”`}
      hint="Connections between the cards and your story name tags come along too."
      okLabel="Bring"
      projectId={sourceId}
      exclude={here.ids}
      badge={(e) => (here.names.has(e.name.toLowerCase()) ? 'a card with this name is already here' : '')}
      onClose={onClose}
      onPick={bring}
    >
      <div className="form import-options">
        <label className="field">
          <span>From</span>
          <select value={sourceId} onChange={(e) => setSourceId(e.target.value)}>
            {others.map((p) => (
              <option key={p.id} value={p.id}>📘 {p.name}{p.id === previous?.id ? ' (previous book)' : ''}</option>
            ))}
          </select>
        </label>
        <div className="field">
          <span>How</span>
          <label className="row">
            <input type="radio" style={{ width: 'auto' }} checked={mode === 'copy'} onChange={() => setMode('copy')} />
            <span><strong>Copy</strong>: this book gets its own version to change (older, new outfits…) without touching the last book.</span>
          </label>
          <label className="row">
            <input type="radio" style={{ width: 'auto' }} checked={mode === 'link'} onChange={() => setMode('link')} />
            <span><strong>Share</strong>: one card used by both books (moves to the Global Library). Edits show in both.</span>
          </label>
        </div>
      </div>
    </EntryPickerModal>
  );
}
