import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, imgUrl } from '../api.js';
import { HELP } from '../help.js';
import { buildTerms, findMentions } from '../mentions.mjs';
import { useDialogs } from './Dialogs.jsx';
import { AutoField } from './Fields.jsx';
import EntryPickerModal from './EntryPickerModal.jsx';
import InfoTip from './InfoTip.jsx';

const LEVELS = ['Act', 'Chapter', 'Scene'];
const words = (text) => (text.trim() ? text.trim().split(/\s+/).length : 0);

// Textarea over a mirror of the same text that draws the highlights.
function TaggedEditor({ value, mentions, onChange, onSelect }) {
  const parts = [];
  let at = 0;
  for (const m of mentions) {
    parts.push(value.slice(at, m.start));
    parts.push(<mark key={m.start} className={m.entryIds.length > 1 ? 'unsure' : ''}>{value.slice(m.start, m.end)}</mark>);
    at = m.end;
  }
  parts.push(value.slice(at));
  const report = (e) => onSelect(e.target.selectionStart, e.target.selectionEnd);
  return (
    <div className="story-editor">
      <div className="story-mirror" aria-hidden="true">{parts}{'​'}</div>
      <textarea value={value} placeholder="Write your story here…" onChange={(e) => onChange(e.target.value)} onSelect={report} onClick={report} />
    </div>
  );
}

export default function StoryView({ projectId, projectName, nodeId, onSelectNode, onOpenEntry, version }) {
  const dialogs = useDialogs();
  const [data, setData] = useState(null);
  const [selection, setSelection] = useState(null); // [start, end]
  const [picking, setPicking] = useState(null); // word being tagged
  const pending = useRef(null);
  const timer = useRef(null);

  const flush = useCallback(() => {
    clearTimeout(timer.current);
    const save = pending.current;
    pending.current = null;
    if (save) api.updateStoryNode(save.id, { content: save.content }).catch(dialogs.error);
  }, [dialogs]);

  const load = useCallback(() => {
    flush();
    return api.storyData(projectId).then(setData).catch(dialogs.error);
  }, [projectId, flush, dialogs]);

  useEffect(() => {
    load();
  }, [load, version]);
  useEffect(() => {
    window.addEventListener('beforeunload', flush);
    return () => {
      window.removeEventListener('beforeunload', flush);
      flush();
    };
  }, [flush]);

  const terms = useMemo(() => (data ? buildTerms(data.entries, data.terms) : []), [data?.entries, data?.terms]);
  const byId = useMemo(() => new Map((data?.entries || []).map((e) => [e.id, e])), [data?.entries]);
  const node = data?.nodes.find((n) => n.id === nodeId) || data?.nodes.find((n) => !n.parent_id) || null;
  const mentions = useMemo(() => (node ? findMentions(node.content, terms) : []), [node?.content, terms]);

  useEffect(() => setSelection(null), [node?.id]);

  if (!data) return <p className="muted">Loading story…</p>;

  const childrenOf = (parentId) => data.nodes.filter((n) => n.parent_id === parentId);
  const depthOf = (n) => (n.parent_id ? 1 + depthOf(data.nodes.find((x) => x.id === n.parent_id)) : 0);

  const run = async (fn) => {
    try {
      await fn();
      await load();
    } catch (err) {
      dialogs.error(err);
    }
  };

  // Which drop-downs are closed is a per-computer convenience.
  const openKey = `story-closed-${projectId}`;
  let closed = [];
  try {
    closed = JSON.parse(localStorage.getItem(openKey) || '[]');
  } catch {
    closed = [];
  }
  function setOpen(id, open) {
    const next = closed.filter((x) => x !== id);
    if (!open) next.push(id);
    try {
      localStorage.setItem(openKey, JSON.stringify(next));
    } catch {
      /* convenience only */
    }
    setData((d) => ({ ...d }));
  }

  async function addNode(parent) {
    const siblings = childrenOf(parent?.id ?? null);
    const level = parent ? LEVELS[Math.min(depthOf(parent), LEVELS.length - 1)] : '';
    const values = await dialogs.form({
      title: parent ? `Add inside “${parent.title}”` : 'New Story',
      okLabel: 'Add',
      fields: [{ name: 'title', label: parent ? 'Name' : 'Name of the story', required: true, value: parent ? `${level} ${siblings.length + 1}` : projectName }],
    });
    if (!values) return;
    run(async () => {
      const created = await api.createStoryNode({ projectId, parentId: parent?.id ?? null, title: values.title });
      if (parent) setOpen(parent.id, true);
      onSelectNode(created.id);
    });
  }

  async function removeNode(n) {
    const ok = await dialogs.confirm({
      title: 'Delete Section',
      danger: true,
      okLabel: 'Delete',
      message: `Delete “${n.title}”, everything inside it and all of its writing? This cannot be undone.`,
    });
    if (ok) run(() => api.deleteStoryNode(n.id));
  }

  function moveNode(n, delta) {
    const ids = childrenOf(n.parent_id).map((x) => x.id);
    const i = ids.indexOf(n.id);
    const j = i + delta;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    run(() => api.reorderStoryNodes(ids));
  }

  const renderTree = (parentId, depth) =>
    childrenOf(parentId).map((n) => {
      const kids = childrenOf(n.id).length;
      const isOpen = !closed.includes(n.id);
      return (
        <div key={n.id}>
          <div className={`story-row ${node?.id === n.id ? 'active' : ''}`} style={{ paddingLeft: 4 + depth * 16 }}>
            <button className="story-twist" disabled={!kids} onClick={() => setOpen(n.id, !isOpen)} title={isOpen ? 'Close' : 'Open'}>
              {kids ? (isOpen ? '▾' : '▸') : '·'}
            </button>
            <button className="story-title truncate" onClick={() => onSelectNode(n.id)} title={n.title}>{n.title}</button>
            <span className="story-actions">
              <button title="Add inside" onClick={() => addNode(n)}>＋</button>
              <button title="Move up" onClick={() => moveNode(n, -1)}>↑</button>
              <button title="Move down" onClick={() => moveNode(n, 1)}>↓</button>
              <button title="Delete" onClick={() => removeNode(n)}>🗑</button>
            </span>
          </div>
          {isOpen && renderTree(n.id, depth + 1)}
        </div>
      );
    });

  if (!node) {
    return (
      <div className="empty-state small">
        <div className="empty-icon">📖</div>
        <p className="muted">No story yet. Name it, then add acts, chapters and scenes inside.</p>
        <button className="btn btn-primary" onClick={() => addNode(null)}>＋ Start the story</button>
      </div>
    );
  }

  function edit(content) {
    if (pending.current && pending.current.id !== node.id) flush();
    pending.current = { id: node.id, content };
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, 600);
    setData((d) => ({ ...d, nodes: d.nodes.map((n) => (n.id === node.id ? { ...n, content } : n)) }));
  }

  // What the cursor or selection is on.
  let selected = '';
  let clicked = null;
  if (selection) {
    const [start, end] = selection;
    if (end > start) {
      const text = node.content.slice(start, end).trim().replace(/^[“"(]+|[.,;:!?”")]+$/g, '').replace(/['’]s$/, '');
      if (text.length > 1 && text.length <= 60 && !text.includes('\n')) selected = text;
    } else clicked = mentions.find((m) => start >= m.start && start <= m.end) || null;
  }
  const word = selected || clicked?.term;

  const tag = (term, entryId) => run(() => api.setStoryTerm(projectId, term, entryId)).then(() => setSelection(null));

  async function newCardFor(term) {
    const cats = await api.listCategories(projectId);
    const values = await dialogs.form({
      title: `New card for “${term}”`,
      okLabel: 'Create & tag',
      fields: [
        { name: 'name', label: 'Name', required: true, value: term },
        { name: 'categoryId', label: 'Category', type: 'select', value: cats[0]?.id, options: cats.map((c) => ({ value: c.id, label: `${c.icon} ${c.name}` })) },
      ],
    });
    if (!values) return;
    run(async () => {
      const entry = await api.createEntry({ projectId, categoryId: values.categoryId, name: values.name });
      await api.setStoryTerm(projectId, term, entry.id);
      setSelection(null);
    });
  }

  const tagged = [...new Set(mentions.filter((m) => m.entryIds.length === 1).map((m) => m.entryIds[0]))].map((id) => byId.get(id));

  return (
    <div className="story-layout">
      <nav className="story-tree">
        <div className="story-tree-head">
          <strong>Outline <InfoTip text={HELP.storyOutline} /></strong>
          <button className="btn btn-small" onClick={() => addNode(null)}>＋ Story</button>
        </div>
        {renderTree(null, 0)}
      </nav>

      <section className="story-page">
        <div className="row">
          <AutoField
            key={node.id}
            className="story-heading grow"
            value={node.title}
            onSave={(title) => run(() => api.updateStoryNode(node.id, { title }))}
          />
          <button className="btn btn-small" onClick={() => addNode(node)}>＋ Add inside</button>
        </div>
        <div className="meta">{words(node.content)} words · {words(data.nodes.map((n) => n.content).join(' '))} in the whole project</div>

        <div className="tag-bar">
          {!word && <span className="meta">Names are tagged automatically. Click one to open its card, or select any word to tag it. <InfoTip text={HELP.storyTags} /></span>}
          {word && (
            <>
              <strong>“{word}”</strong>
              {clicked?.entryIds.map((id) => (
                <span key={id} className="row">
                  <button className="btn btn-small" onClick={() => onOpenEntry(id)}>{byId.get(id).icon} Open {byId.get(id).name}</button>
                  {clicked.entryIds.length > 1 && <button className="btn btn-small btn-primary" onClick={() => tag(word, id)}>Always this one</button>}
                </span>
              ))}
              <button className="btn btn-small" onClick={() => setPicking(word)}>🏷 {clicked ? 'Change' : 'Tag as…'}</button>
              {selected && <button className="btn btn-small" onClick={() => newCardFor(word)}>＋ New card</button>}
              <button className="btn btn-small" onClick={() => tag(word, null)}>Don’t tag this word</button>
            </>
          )}
        </div>

        <TaggedEditor key={node.id} value={node.content} mentions={mentions} onChange={edit} onSelect={(a, b) => setSelection([a, b])} />

        {tagged.length > 0 && (
          <div className="story-cast">
            <span className="meta">In this section:</span>
            {tagged.map((e) => (
              <button key={e.id} className="cast-chip" onClick={() => onOpenEntry(e.id)} title={e.summary}>
                {e.cover ? <img src={imgUrl(e.cover)} alt="" /> : <span>{e.icon}</span>} {e.name}
              </button>
            ))}
          </div>
        )}

        {data.terms.length > 0 && (
          <details className="story-terms">
            <summary>Your tags ({data.terms.length})</summary>
            {data.terms.map((t) => (
              <div key={t.term} className="row">
                <span>“{t.term}” → {t.entry_id ? byId.get(t.entry_id)?.name || '(card not in this project)' : 'never tagged'}</span>
                <button className="icon-btn small" title="Forget this" onClick={() => run(() => api.removeStoryTerm(projectId, t.term))}>×</button>
              </div>
            ))}
          </details>
        )}
      </section>

      {picking && (
        <EntryPickerModal
          single
          title={`Who or what is “${picking}”?`}
          hint="Remembered for the whole story."
          projectId={projectId}
          onClose={() => setPicking(null)}
          onPick={([id]) => {
            const term = picking;
            setPicking(null);
            tag(term, id);
          }}
        />
      )}
    </div>
  );
}
