import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, onEvent } from '../api.js';
import { buildTerms, findMentions } from '../mentions.mjs';
import { Modal, useDialogs } from './Dialogs.jsx';
import EntryPickerModal from './EntryPickerModal.jsx';
import StoryPictures from './StoryPictures.jsx';
import { useMenu } from '../useMenu.js';
import { recall, remember } from '../storage.js';

const SAVED = 'full-story-plan';
const blank = () => ({ title: '', about: '', nodeId: '' });

// Make a whole story from a plan: what it is about, then what each chapter is about.
// The AI plans each chapter's scenes and writes them one at a time as new sections to edit.
// A chapter can hold pictures (the same pictures as in the Story tab) and words can be tagged as cards.
export default function FullStoryModal({ projectId, contextIds, wearing = {}, cardNames, onClose, onDone }) {
  const dialogs = useDialogs();
  const [plan, setPlan] = useState(() => {
    const saved = recall(`${SAVED}-${projectId}`, null);
    if (saved?.chapters?.length) return { ...saved, chapters: saved.chapters.map((c) => ({ ...blank(), ...c })) };
    return { premise: '', scenes: 3, chapters: [blank(), blank(), blank()] };
  });
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  const [data, setData] = useState(null); // the story: its sections (with pictures), cards and tags
  const [menu, setMenu] = useMenu(); // right-click on selected words: { x, y, word }
  const [picking, setPicking] = useState(null); // the word being tagged

  const reload = useCallback(async () => setData(await api.storyData(projectId)), [projectId]);
  useEffect(() => {
    reload().catch(() => {});
  }, [reload]);

  // a chapter whose section was deleted in the meantime is just a chapter again
  useEffect(() => {
    if (!data) return;
    const ids = new Set(data.nodes.map((n) => n.id));
    setPlan((p) => (p.chapters.some((c) => c.nodeId && !ids.has(c.nodeId)) ? { ...p, chapters: p.chapters.map((c) => (c.nodeId && !ids.has(c.nodeId) ? { ...c, nodeId: '' } : c)) } : p));
  }, [data]);

  useEffect(() => {
    remember(`${SAVED}-${projectId}`, plan);
  }, [plan, projectId]);
  useEffect(() => onEvent('ai:progress', setProgress), []);

  const entries = data?.entries || [];
  const byId = useMemo(() => new Map(entries.map((e) => [e.id, e])), [entries]);
  const nodeOf = (id) => (id ? data?.nodes.find((n) => n.id === id) : null);
  const terms = useMemo(() => (data ? buildTerms(data.entries, data.terms) : []), [data]);

  // the cards (and outfits) named or tagged in what the writer typed
  const typed = [plan.premise, ...plan.chapters.map((c) => c.about)].join('\n');
  const named = useMemo(() => {
    const ids = [];
    const worn = {};
    for (const m of findMentions(typed, terms)) {
      if (m.entryIds.length !== 1) continue;
      if (!ids.includes(m.entryIds[0])) ids.push(m.entryIds[0]);
      if (m.groupId) worn[m.entryIds[0]] = m.groupId;
    }
    return { ids, worn };
  }, [typed, terms]);

  const setChapter = (i, patch) => setPlan((p) => ({ ...p, chapters: p.chapters.map((c, n) => (n === i ? { ...c, ...patch } : c)) }));
  const filled = plan.chapters.filter((c) => c.about.trim() || nodeOf(c.nodeId)?.pictures.length);
  const scenes = filled.length * plan.scenes;

  // Pictures are kept on a section, so a chapter that gets pictures becomes an (empty) section in the story now.
  async function addPictures(i) {
    try {
      let { nodeId } = plan.chapters[i];
      if (!nodeId || !nodeOf(nodeId)) {
        const made = await api.createStoryNode({ projectId, title: plan.chapters[i].title.trim() || `Chapter ${i + 1}` });
        nodeId = made.id;
        setChapter(i, { nodeId });
      }
      await api.pickStoryImages(projectId, nodeId);
    } catch (err) {
      dialogs.error(err);
    }
    await reload();
  }

  async function removeChapter(i) {
    const c = plan.chapters[i];
    const node = nodeOf(c.nodeId);
    if (node && !node.plain?.trim()) {
      if (node.pictures.length) {
        const ok = await dialogs.confirm({ title: 'Remove Chapter', danger: true, okLabel: 'Remove', message: `Remove this chapter and its ${node.pictures.length} picture${node.pictures.length === 1 ? '' : 's'}? The empty section is deleted from your story too.` });
        if (!ok) return;
      }
      try {
        await api.deleteStoryNode(node.id);
      } catch (err) {
        dialogs.error(err);
        return;
      }
      await reload();
    }
    setPlan((p) => ({ ...p, chapters: p.chapters.filter((_, n) => n !== i) }));
  }

  // Right-click on highlighted words in any of the plan's text boxes.
  const onTag = (e) => {
    let { selectionStart: a, selectionEnd: b } = e.target;
    const { value } = e.target;
    if (a === b) {
      // nothing highlighted: take the word the cursor is in
      const around = /[\p{L}\p{N}'’-]/u;
      while (a > 0 && around.test(value[a - 1])) a -= 1;
      while (b < value.length && around.test(value[b])) b += 1;
    }
    const word = value.slice(a, b).trim().replace(/^[“"(]+|[.,;:!?”")]+$/g, '');
    if (!word || word.length > 60 || word.includes('\n')) return;
    e.preventDefault();
    setMenu({ x: e.clientX, y: e.clientY, word });
  };

  // After choosing a card that has outfits (or areas…), say whether the word names one.
  async function tagWord(term, entryId) {
    const e = byId.get(entryId);
    let groupId = null;
    if (e?.groups.length) {
      const label = (e.groupLabel || 'Outfit').toLowerCase();
      const values = await dialogs.form({
        title: `“${term}”: ${e.name}`,
        okLabel: 'Tag',
        message: `Is “${term}” itself a name for one of ${e.name}’s ${label}s? This is remembered for the whole story.`,
        fields: [{ name: 'groupId', label: `“${term}” always means`, type: 'select', value: '', options: [{ value: '', label: `Just ${e.name}` }, ...e.groups.map((g) => ({ value: g.id, label: g.name }))] }],
      });
      if (!values) return;
      groupId = values.groupId || null;
    }
    try {
      await api.setStoryTerm(projectId, term, entryId, groupId);
      await reload();
    } catch (err) {
      dialogs.error(err);
    }
  }

  async function start() {
    const ok = await dialogs.confirm({
      title: 'Create Full Story',
      okLabel: 'Create',
      message: `This writes ${filled.length} chapter${filled.length === 1 ? '' : 's'}${plan.scenes > 1 ? ` of ${plan.scenes} scenes each` : ''} as new sections at the end of your story. Nothing you have written is changed. It takes a while (several minutes per chapter on a local model) and you can stop it at any time; what is already written stays.`,
    });
    if (!ok) return;
    setBusy(true);
    setProgress('Starting…');
    try {
      const ids = [...new Set([...contextIds, ...named.ids])];
      const res = await api.aiWriteStory({
        projectId,
        premise: plan.premise,
        chapters: plan.chapters,
        scenesPerChapter: plan.scenes,
        contextIds: ids,
        wearing: { ...named.worn, ...wearing },
      });
      dialogs.toast(`${res.stopped ? 'Stopped. ' : ''}Wrote ${res.scenes} ${res.scenes === 1 ? 'piece' : 'scenes'} in ${res.chapters} chapter${res.chapters === 1 ? '' : 's'}.`);
      // the pictures stay with the chapters they were added to; a second run starts from fresh chapters
      setPlan((p) => ({ ...p, chapters: p.chapters.map((c) => ({ ...c, nodeId: '' })) }));
      onDone(res);
    } catch (err) {
      dialogs.error(err);
    } finally {
      setBusy(false);
      setProgress('');
      reload().catch(() => {});
    }
  }

  // the cards found in one text box, so a tag shows at once; a word the writer tagged can be forgotten here
  const tagged = (text) => {
    const explicit = new Set((data?.terms || []).map((x) => x.term.toLowerCase()));
    const seen = new Set();
    const chips = [];
    for (const m of findMentions(text || '', terms)) {
      const e = byId.get(m.entryIds[0]);
      const word = (text || '').slice(m.start, m.end);
      if (!e || seen.has(word.toLowerCase())) continue;
      seen.add(word.toLowerCase());
      const g = m.groupId ? e.groups.find((x) => x.id === m.groupId) : null;
      chips.push({ word, e, g, own: explicit.has(m.term.toLowerCase()), term: m.term });
    }
    return chips;
  };
  const chipsFor = (text) => {
    const list = tagged(text);
    if (!list.length) return null;
    return (
      <div className="picture-tags">
        <strong>Cards named here:</strong>
        {list.map((c) => (
          <span key={c.word} className="cast-chip" title={c.own ? 'You tagged this word' : 'Recognised by name'}>
            {c.e.icon} {c.word}{c.word.toLowerCase() !== c.e.name.toLowerCase() ? ` → ${c.e.name}` : ''}{c.g ? ` · ${c.g.name}` : ''}
            {c.own && (
              <button className="icon-btn small" title="Forget this tag" disabled={busy} onClick={() => api.removeStoryTerm(projectId, c.term).then(reload).catch(dialogs.error)}>×</button>
            )}
          </span>
        ))}
      </div>
    );
  };

  const knows = [...new Set([...contextIds, ...named.ids])].map((id) => byId.get(id)?.name).filter(Boolean);

  return (
    <Modal
      title="Create Full Story"
      wide
      onClose={busy ? () => {} : onClose}
      footer={
        busy ? (
          <>
            <span className="grow">{progress}</span>
            <button className="btn btn-danger" onClick={() => api.aiStopStory()}>Stop after this scene</button>
          </>
        ) : (
          <>
            <span className="muted grow">{filled.length ? `${filled.length} chapters, about ${scenes} scenes` : 'Say what each chapter is about'}</span>
            <button className="btn" onClick={onClose}>Close</button>
            <button className="btn btn-primary" disabled={!filled.length} onClick={start}>Create story</button>
          </>
        )
      }
    >
      <label className="field">
        <span>What the story is about (optional)</span>
        <textarea rows={3} value={plan.premise} disabled={busy} placeholder="e.g. A thief takes a job to rob a shop owner and slowly falls for him. Slow-burn, dry humour." onContextMenu={onTag} onChange={(e) => setPlan({ ...plan, premise: e.target.value })} />
        {chipsFor(plan.premise)}
      </label>
      <p className="small-text muted">
        {knows.length ? `The AI knows these cards: ${knows.join(', ')}. ` : cardNames.length ? `The AI knows these cards: ${cardNames.join(', ')}. ` : 'No cards are in the AI’s context: add the characters and places first, or just use their names below. '}
        Right-click a word (or highlight a few) to say which card it is; the cards named in each box are listed under it. Pictures are added to a chapter, with the same notes and tags as in the Story tab. How it should sound, and how long each scene is, are set under ✍ Writing style.
      </p>
      <label className="field">
        <span>Scenes in each chapter</span>
        <select value={plan.scenes} disabled={busy} onChange={(e) => setPlan({ ...plan, scenes: Number(e.target.value) })}>
          <option value={1}>1: write each chapter as one piece</option>
          {[2, 3, 4, 5, 6, 7, 8].map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
      </label>
      {plan.chapters.map((c, i) => {
        const node = nodeOf(c.nodeId);
        return (
          <div key={i} className="field">
            <div className="row">
              <strong>Chapter {i + 1}</strong>
              <input className="grow" value={c.title} disabled={busy} placeholder={`Title (optional, “Chapter ${i + 1}”)`} maxLength={120} onChange={(e) => setChapter(i, { title: e.target.value })} />
              <button className="btn btn-small" disabled={busy || plan.chapters.length <= 1} title="Remove this chapter" onClick={() => removeChapter(i)}>×</button>
            </div>
            <textarea rows={2} value={c.about} disabled={busy} placeholder="What happens in this chapter?" onContextMenu={onTag} onChange={(e) => setChapter(i, { about: e.target.value })} />
            {chipsFor(c.about)}
            {node ? (
              <StoryPictures projectId={projectId} node={node} entries={entries} onChange={reload} />
            ) : (
              <button className="btn btn-small" style={{ alignSelf: 'flex-start' }} disabled={busy || !data} title="Pictures of this chapter's moments. The AI writes a story around them." onClick={() => addPictures(i)}>🖼 Add pictures…</button>
            )}
          </div>
        );
      })}
      <button className="btn btn-small" style={{ alignSelf: 'flex-start' }} disabled={busy || plan.chapters.length >= 30} onClick={() => setPlan((p) => ({ ...p, chapters: [...p.chapters, blank()] }))}>＋ Add a chapter</button>
      {plan.chapters.some((c) => nodeOf(c.nodeId)) && <p className="small-text muted">A chapter with pictures already exists in your story as an empty section so its pictures can be kept. The AI writes into it.</p>}
      {menu && (
        <div className="context-menu" style={{ left: menu.x, top: menu.y }} onClick={(e) => e.stopPropagation()}>
          <button onClick={() => { setPicking(menu.word); setMenu(null); }}>🏷 Tag “{menu.word}” as a card…</button>
          <button onClick={() => { document.execCommand('copy'); setMenu(null); }}>Copy</button>
        </div>
      )}
      {picking && (
        <EntryPickerModal
          single
          title={`Who or what is “${picking}”?`}
          hint="Remembered for the whole story, including the Story tab."
          projectId={projectId}
          onClose={() => setPicking(null)}
          onPick={([id]) => {
            const term = picking;
            setPicking(null);
            tagWord(term, id);
          }}
        />
      )}
    </Modal>
  );
}
