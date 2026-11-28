import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, imgUrl } from '../api.js';
import { HELP } from '../help.js';
import { buildTerms, findMentions } from '../mentions.mjs';
import { useDialogs } from './Dialogs.jsx';
import { AutoField } from './Fields.jsx';
import EntryPickerModal from './EntryPickerModal.jsx';
import InfoTip from './InfoTip.jsx';
import StoryEditor from './StoryEditor.jsx';
import ExportStoryModal from './ExportStoryModal.jsx';
import { countWords as words } from '../storyText.js';
import TagPopover from './TagPopover.jsx';

const LEVELS = ['Act', 'Chapter', 'Scene'];

export default function StoryView({ projectId, projectName, nodeId, onSelectNode, onOpenEntry, version }) {
  const dialogs = useDialogs();
  const [data, setData] = useState(null);
  const [selection, setSelection] = useState(null); // [start, end]
  const [picking, setPicking] = useState(null); // word being tagged
  const [exporting, setExporting] = useState(false);
  const [pop, setPop] = useState(null); // { mention, x, y }: a clicked tag
  const editorApi = useRef(null);
  const pending = useRef(null);
  const timer = useRef(null);

  const flush = useCallback(() => {
    clearTimeout(timer.current);
    const save = pending.current;
    pending.current = null;
    if (save) api.updateStoryNode(save.id, { content: save.content, plain: save.plain }).catch(dialogs.error);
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
  const groupName = (entryId, groupId) => byId.get(entryId)?.groups.find((g) => g.id === groupId)?.name;
  const node = data?.nodes.find((n) => n.id === nodeId) || data?.nodes.find((n) => !n.parent_id) || null;
  const mentions = useMemo(() => (node ? findMentions(node.plain, terms) : []), [node?.plain, terms]);

  useEffect(() => {
    setSelection(null);
    setPop(null);
  }, [node?.id]);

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

  function edit(content, plain) {
    if (pending.current && pending.current.id !== node.id) flush();
    pending.current = { id: node.id, content, plain };
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, 600);
    setData((d) => ({ ...d, nodes: d.nodes.map((n) => (n.id === node.id ? { ...n, content, plain } : n)) }));
  }

  // What the cursor or selection is on.
  let selected = '';
  let clicked = null;
  if (selection) {
    const [start, end] = selection;
    if (end > start) {
      const text = node.plain.slice(start, end).trim().replace(/^[“"(]+|[.,;:!?”")]+$/g, '').replace(/['’]s$/, '');
      if (text.length > 1 && text.length <= 60 && !text.includes('\n')) selected = text;
    } else clicked = mentions.find((m) => start >= m.start && start <= m.end) || null;
  }
  const word = selected || (!pop && clicked?.term); // the tag window shows the same choices

  const tag = (term, entryId, groupId = null) => run(() => api.setStoryTerm(projectId, term, entryId, groupId)).then(() => setSelection(null));

  // After choosing a card that has outfits (or areas…), optionally pick one.
  async function tagWithGroup(term, entryId) {
    const e = byId.get(entryId);
    if (!e?.groups.length) return tag(term, entryId);
    const label = (e.groupLabel || 'Outfit').toLowerCase();
    const values = await dialogs.form({
      title: `“${term}”: ${e.name}`,
      okLabel: 'Tag',
      message: `Is “${term}” itself a name for one of ${e.name}’s ${label}s? That applies to every “${term}” in the story. (To set what ${e.name} is wearing at one spot, click their tagged name instead.)`,
      fields: [{
        name: 'groupId', label: e.groupLabel || 'Outfit', type: 'select', value: '',
        options: [{ value: '', label: `Just ${e.name}` }, ...e.groups.map((g) => ({ value: g.id, label: g.name }))],
      }],
    });
    if (values) return tag(term, entryId, values.groupId || null);
  }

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
  // Outfits named in the text, plus the ones set on individual tags.
  const setOnTags = [...new DOMParser().parseFromString(node.content || '', 'text/html').querySelectorAll('span[data-wear-group]')];
  const outfitPairs = [
    ...mentions.filter((m) => m.groupId).map((m) => [m.entryIds[0], m.groupId]),
    ...setOnTags.map((el) => [el.dataset.wearCard, el.dataset.wearGroup]),
  ];
  const outfits = [...new Map(outfitPairs.map(([id, gid]) => [gid, id])).entries()]
    .map(([gid, id]) => ({ e: byId.get(id), g: byId.get(id)?.groups.find((g) => g.id === gid) }))
    .filter((o) => o.e && o.g);
  const closePop = () => setPop(null);

  return (
    <div className="story-layout">
      <nav className="story-tree" data-tour="outline">
        <div className="story-tree-head">
          <strong>Outline <InfoTip text={HELP.storyOutline} /></strong>
          <button className="btn btn-small" onClick={() => addNode(null)}>＋ Story</button>
          <button className="btn btn-small" data-tour="export" title="Save as a Word document" onClick={() => setExporting(true)}>⬇ Export</button>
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
        <div className="meta">{words(node.plain)} words · {words(data.nodes.map((n) => n.plain).join(' '))} in the whole project</div>

        <div className="tag-bar">
          {!word && <span className="meta">Names are tagged automatically. Click one to open its card, or select any word to tag it. <InfoTip text={HELP.storyTags} /></span>}
          {word && (
            <>
              <strong>“{word}”</strong>
              {clicked?.entryIds.map((id) => (
                <span key={id} className="row">
                  <button className="btn btn-small" onClick={() => onOpenEntry(id)}>
                    {byId.get(id).icon} Open {byId.get(id).name}{clicked.groupId ? ` · ${groupName(id, clicked.groupId)}` : ''}
                  </button>
                  {clicked.entryIds.length > 1 && <button className="btn btn-small btn-primary" onClick={() => tag(word, id)}>Always this one</button>}
                </span>
              ))}
              <button className="btn btn-small" onClick={() => setPicking(word)}>🏷 {clicked ? 'Change' : 'Tag as…'}</button>
              {selected && <button className="btn btn-small" onClick={() => newCardFor(word)}>＋ New card</button>}
              <button className="btn btn-small" onClick={() => tag(word, null)}>Don’t tag this word</button>
            </>
          )}
        </div>

        <StoryEditor
          key={node.id}
          content={node.content}
          terms={terms}
          onChange={edit}
          onSelect={(a, b) => setSelection([a, b])}
          onClickTag={setPop}
          apiRef={editorApi}
          outfitName={(card, group) => {
            const name = groupName(card, group);
            return name ? `${byId.get(card).name}: ${name}` : null;
          }}
        />
        {pop && (
          <TagPopover
            mention={pop.mention}
            at={pop}
            byId={byId}
            worn={editorApi.current?.wornAt(pop.mention)}
            onClose={closePop}
            onOpen={(id) => {
              closePop();
              onOpenEntry(id);
            }}
            onWear={(card, group) => editorApi.current.wear(pop.mention, card, group)}
            onAlways={(id) => {
              closePop();
              tag(pop.mention.term, id);
            }}
            onChangeTag={() => {
              closePop();
              setPicking(pop.mention.term);
            }}
            onUntag={() => {
              closePop();
              tag(pop.mention.term, null);
            }}
          />
        )}

        {tagged.length > 0 && (
          <div className="story-cast" data-tour="cast">
            <span className="meta">In this section:</span>
            {tagged.map((e) => (
              <button key={e.id} className="cast-chip" onClick={() => onOpenEntry(e.id)} title={e.summary}>
                {e.cover ? <img src={imgUrl(e.cover)} alt="" /> : <span>{e.icon}</span>} {e.name}
              </button>
            ))}
            {outfits.map(({ e, g }) => (
              <button key={g.id} className="cast-chip outfit" onClick={() => onOpenEntry(e.id)} title={`${e.name}: ${g.name}`}>
                {g.cover ? <img src={imgUrl(g.cover)} alt="" /> : <span>{e.groupIcon}</span>} {e.name} · {g.name}
              </button>
            ))}
          </div>
        )}

        {data.terms.length > 0 && (
          <details className="story-terms">
            <summary>Your tags ({data.terms.length})</summary>
            {data.terms.map((t) => (
              <div key={t.term} className="row">
                <span>
                  “{t.term}” → {t.entry_id ? byId.get(t.entry_id)?.name || '(card not in this project)' : 'never tagged'}
                  {t.group_id && groupName(t.entry_id, t.group_id) ? ` · ${groupName(t.entry_id, t.group_id)}` : ''}
                </span>
                <button className="icon-btn small" title="Forget this" onClick={() => run(() => api.removeStoryTerm(projectId, t.term))}>×</button>
              </div>
            ))}
          </details>
        )}
      </section>

      {exporting && (
        <ExportStoryModal projectId={projectId} nodes={data.nodes} currentId={node.id} projectName={projectName} onClose={() => setExporting(false)} />
      )}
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
            tagWithGroup(term, id);
          }}
        />
      )}
    </div>
  );
}
