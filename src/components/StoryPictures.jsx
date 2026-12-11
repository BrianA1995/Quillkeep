import { useEffect, useState } from 'react';
import { api, imgUrl } from '../api.js';
import { HELP } from '../help.js';
import { Modal, useDialogs } from './Dialogs.jsx';
import InfoTip from './InfoTip.jsx';
import { useSettings } from '../settingsContext.js';
import EntryPickerModal from './EntryPickerModal.jsx';
import { useMenu } from '../useMenu.js';

// Pictures of what a story section is about, for the writer and the AI. Folded
// into one line so the writing stays in view; a picture's notes open in a window.
export default function StoryPictures({ projectId, node, entries = [], onChange }) {
  const dialogs = useDialogs();
  const pictures = node.pictures || [];
  // pictures marked "same moment" are other views of the one before: they share its number (2, 2b, 2c)
  const places = [];
  pictures.forEach((p, i) => {
    const again = i > 0 && p.same_moment;
    const no = again ? places[i - 1].no : (places[i - 1]?.no || 0) + 1;
    const nth = again ? places[i - 1].nth + 1 : 0;
    places.push({ no, nth, again });
  });
  const spot = (i) => `${places[i].no}${places[i].nth ? String.fromCharCode(97 + places[i].nth) : ''}`;
  const [menu, setMenu] = useMenu(); // right-click on a picture: { x, y, id }
  const [open, setOpen] = useState(() => readOpen());
  const [shown, setShown] = useState(null); // picture id in the window
  const [drag, setDrag] = useState(null);
  const [drop, setDrop] = useState(false);

  function toggle(next = !open) {
    setOpen(next);
    try {
      localStorage.setItem('story-pictures-open', next ? '1' : '');
    } catch {
      /* convenience only */
    }
  }

  async function run(fn) {
    try {
      const result = await fn();
      if (result?.errors?.length) dialogs.toast(`Skipped: ${result.errors.join('; ')}`, 'error');
    } catch (err) {
      dialogs.error(err);
    }
    onChange();
  }

  function moveTo(id, to) {
    const ids = pictures.map((p) => p.id);
    const from = ids.indexOf(id);
    if (from < 0 || to < 0 || to >= ids.length || from === to) return;
    ids.splice(to, 0, ...ids.splice(from, 1));
    run(() => api.reorderStoryImages(node.id, ids));
  }

  async function remove(picture) {
    const ok = await dialogs.confirm({ title: 'Remove Picture', danger: true, okLabel: 'Remove', message: 'Remove this picture and its notes from the section?' });
    if (!ok) return;
    setShown(null);
    run(() => api.deleteStoryImage(picture.id));
  }

  const add = () => {
    toggle(true);
    run(() => api.pickStoryImages(projectId, node.id));
  };
  const isFileDrag = (e) => [...e.dataTransfer.types].includes('Files');
  const label = (i) => (places[i].nth || pictures[i + 1]?.same_moment ? `Moment ${places[i].no}, picture ${places[i].nth + 1}` : `Moment ${places[i].no}`);
  const index = pictures.findIndex((p) => p.id === shown);

  return (
    <div
      data-tour="story-pictures"
      className={`story-pictures ${drop ? 'drop-active' : ''}`}
      onDragOver={(e) => {
        if (!isFileDrag(e)) return;
        e.preventDefault();
        setDrop(true);
      }}
      onDragLeave={() => setDrop(false)}
      onDrop={(e) => {
        if (!isFileDrag(e)) return;
        e.preventDefault();
        setDrop(false);
        toggle(true);
        const files = [...e.dataTransfer.files];
        run(() => api.addStoryImageFiles(projectId, node.id, files));
      }}
    >
      <div className="pictures-head">
        <button className="pictures-toggle" disabled={!pictures.length} onClick={() => toggle()}>
          {pictures.length ? (open ? '▾' : '▸') : '🖼'} Pictures{pictures.length ? ` (${pictures.length})` : ''}
        </button>
        <InfoTip text={HELP.storyPictures} />
        {!open && (
          <span className="pictures-peek">
            {pictures.slice(0, 5).map((p, i) => (
              <button key={p.id} title={p.note || label(i)} onClick={() => setShown(p.id)}>
                <img src={imgUrl(p.thumb_path || p.file_path)} alt={label(i)} />
              </button>
            ))}
            {pictures.length > 5 && <span className="meta">+{pictures.length - 5}</span>}
          </span>
        )}
        <span className="grow" />
        <button className="btn btn-small" title="Or drop picture files here" onClick={add}>＋ Add</button>
      </div>

      {open && pictures.length > 0 && (
        <div className="picture-grid">
          {pictures.map((p, i) => (
            <button
              key={p.id}
              className={`picture-tile ${drag === p.id ? 'dragging' : ''} ${places[i].again ? 'linked' : ''}`}
              onContextMenu={(e) => {
                e.preventDefault();
                setMenu({ x: e.clientX, y: e.clientY, id: p.id });
              }}
              draggable
              onDragStart={() => setDrag(p.id)}
              onDragEnd={() => setDrag(null)}
              onDragOver={(e) => drag && e.preventDefault()}
              onDrop={(e) => {
                if (!drag) return;
                e.preventDefault();
                moveTo(drag, i);
              }}
              onClick={() => setShown(p.id)}
              title="Click for notes. Drag to reorder. Right-click to group pictures into one moment."
            >
              <img src={imgUrl(p.thumb_path || p.file_path)} alt={label(i)} draggable={false} />
              <span className="picture-number">{spot(i)}</span>
              <span className="picture-caption">{p.note || (p.seen ? '✓ described' : <em>add a note</em>)}</span>
            </button>
          ))}
        </div>
      )}

      {menu && (() => {
        const i = pictures.findIndex((p) => p.id === menu.id);
        if (i < 0) return null;
        return (
          <div className="context-menu" style={{ left: menu.x, top: menu.y }} onClick={(e) => e.stopPropagation()}>
            {i > 0 && !pictures[i].same_moment && <button onClick={() => { setMenu(null); run(() => api.updateStoryImage(menu.id, { sameMoment: true })); }}>🔗 Same moment as the picture before</button>}
            {i > 0 && !!pictures[i].same_moment && <button onClick={() => { setMenu(null); run(() => api.updateStoryImage(menu.id, { sameMoment: false })); }}>✂ Start a new moment here</button>}
            <button onClick={() => { setMenu(null); setShown(menu.id); }}>📝 Notes and tags…</button>
            <button disabled={i === 0} onClick={() => { setMenu(null); moveTo(menu.id, i - 1); }}>← Move earlier</button>
            <button disabled={i === pictures.length - 1} onClick={() => { setMenu(null); moveTo(menu.id, i + 1); }}>→ Move later</button>
            <button className="danger" onClick={() => { setMenu(null); remove(pictures[i]); }}>🗑 Remove</button>
          </div>
        );
      })()}

      {index >= 0 && (
        <PictureWindow
          key={shown}
          picture={pictures[index]}
          projectId={projectId}
          entries={entries}
          title={`${label(index)} (picture ${index + 1} of ${pictures.length})`}
          canLink={index > 0}
          onSave={(patch) => run(() => api.updateStoryImage(shown, patch))}
          onDescribe={async () => {
            const { read } = await api.aiReadPictures({ projectId, nodeId: node.id, imageIds: [shown], contextIds: [], redo: true });
            if (!read) throw new Error('The AI sent no description. Try again.');
            await onChange();
          }}
          onClose={() => setShown(null)}
          onStep={(delta) => setShown(pictures[(index + delta + pictures.length) % pictures.length].id)}
          onMove={(delta) => moveTo(shown, index + delta)}
          onRemove={() => remove(pictures[index])}
          first={index === 0}
          last={index === pictures.length - 1}
        />
      )}
    </div>
  );
}

function readOpen() {
  try {
    return !!localStorage.getItem('story-pictures-open');
  } catch {
    return false;
  }
}

function PictureWindow({ picture, projectId, entries, title, canLink, first, last, onDescribe, onSave, onClose, onStep, onMove, onRemove }) {
  const [note, setNote] = useState(picture.note);
  const [tags, setTags] = useState(picture.tags || []);
  const [picking, setPicking] = useState(null); // { word }: choosing a card to tag
  const [menu, setMenu] = useMenu(); // right-click in the note: { x, y, word }
  const byId = new Map(entries.map((e) => [e.id, e]));

  // Who or what is in the picture: a card, the outfit it wears here, which one it is, and the word used for it in the note.
  async function addTag(entryId, word) {
    const e = byId.get(entryId);
    if (!e) return;
    const label = e.groupLabel || 'Outfit';
    const values = await dialogs.form({
      title: `${e.name} in this picture`,
      okLabel: 'Tag',
      message: 'The AI is told this card is in the picture, so it knows who or what you mean.',
      fields: [
        ...(e.groups.length ? [{ name: 'groupId', label: `${label} shown here`, type: 'select', value: '', options: [{ value: '', label: 'Not set' }, ...e.groups.map((g) => ({ value: g.id, label: g.name }))] }] : []),
        { name: 'where', label: 'Which one in the picture (optional)', placeholder: 'e.g. on the left, in the background, holding the crown' },
        { name: 'wears', label: 'What they are wearing here (optional)', placeholder: 'e.g. a long green dress down to the floor, brown boots' },
        { name: 'newOutfit', label: 'Save that as a new outfit named (optional)', placeholder: 'e.g. Green Gown' },
        { name: 'word', label: 'What your note calls it (optional)', value: word || '', placeholder: 'e.g. the knight' },
      ],
    });
    if (!values) return;
    let groupId = values.groupId || null;
    if (values.newOutfit?.trim()) {
      try {
        const made = await api.createGroup(entryId, values.newOutfit.trim());
        if (values.wears?.trim()) await api.updateGroup(made.id, { description: values.wears.trim() });
        groupId = made.id;
      } catch (err) {
        dialogs.error(err);
      }
    }
    const next = [...tags, { entryId, groupId, where: values.where || '', word: values.word || '', wears: values.wears || '' }];
    setTags(next);
    onSave({ tags: next });
  }
  const untag = (i) => {
    const next = tags.filter((_, n) => n !== i);
    setTags(next);
    onSave({ tags: next });
  };
  const [seen, setSeen] = useState(picture.seen);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const dialogs = useDialogs();
  const settings = useSettings();
  const canDescribe = settings.aiEnabled && (settings.aiStory || 'none') !== 'none';
  useEffect(() => setSeen(picture.seen), [picture.seen]);
  async function describe() {
    setBusy(true);
    try {
      if (touched) await onSave({ note });
      setTouched(false);
      await onDescribe();
    } catch (err) {
      dialogs.error(err);
    } finally {
      setBusy(false);
    }
  }
  // saved on leaving, however the window is left
  const then = (action) => () => {
    if (touched) onSave({ note, ...(seen !== picture.seen ? { seen } : {}) });
    setTouched(false);
    action();
  };
  const edit = (set) => (e) => {
    set(e.target.value);
    setTouched(true);
  };
  return (
    <Modal
      title={title}
      wide
      onClose={then(onClose)}
      footer={
        <>
          <button className="btn btn-danger" onClick={onRemove}>Remove</button>
          <span className="grow" />
          <button className="btn" disabled={first} onClick={then(() => onMove(-1))}>Move earlier</button>
          <button className="btn" disabled={last} onClick={then(() => onMove(1))}>Move later</button>
          <button className="btn" onClick={then(() => onStep(-1))}>‹ Previous</button>
          <button className="btn" onClick={then(() => onStep(1))}>Next ›</button>
          <button className="btn btn-primary" onClick={then(onClose)}>Done</button>
        </>
      }
    >
      <img className="picture-large" src={imgUrl(picture.file_path)} alt={title} />
      <label>
        Your note: who is in it, what happens
        <textarea
          rows={2}
          value={note}
          onChange={edit(setNote)}
          onContextMenu={(e) => {
            const { selectionStart: a, selectionEnd: b } = e.target;
            const word = note.slice(a, b).trim();
            if (!word || word.length > 60) return;
            e.preventDefault();
            setMenu({ x: e.clientX, y: e.clientY, word });
          }}
        />
        <span className="meta">Highlight a word, like “the knight”, and right-click it to say which card it is.</span>
      </label>
      {canLink && (
        <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <input type="checkbox" style={{ width: 'auto' }} checked={!!picture.same_moment} onChange={(e) => onSave({ sameMoment: e.target.checked })} />
          Another view of the picture before it (the same moment)
        </label>
      )}
      <div className="picture-tags">
        <strong>In this picture:</strong>
        {tags.map((t, i) => {
          const e = byId.get(t.entryId);
          const g = e?.groups.find((x) => x.id === t.groupId);
          return (
            <span key={i} className="cast-chip">
              {e ? e.icon : '❔'} {e ? e.name : '(card removed)'}
              {g ? ` · ${g.name}` : ''}
              {t.where ? ` · ${t.where}` : ''}
              {t.wears ? ` · wearing ${t.wears}` : ''}
              {t.word ? ` · “${t.word}”` : ''}
              <button className="icon-btn small" title="Remove this tag" onClick={() => untag(i)}>×</button>
            </span>
          );
        })}
        <button className="btn btn-small" onClick={() => setPicking({ word: '' })}>🏷 Tag who or what is in it…</button>
      </div>
      {menu && (
        <div className="context-menu" style={{ left: menu.x, top: menu.y }} onClick={(e) => e.stopPropagation()}>
          <button onClick={() => { setPicking({ word: menu.word }); setMenu(null); }}>🏷 Tag “{menu.word}” as a card…</button>
        </div>
      )}
      {picking && (
        <EntryPickerModal
          single
          title={picking.word ? `Who or what is “${picking.word}”?` : 'Who or what is in this picture?'}
          hint="Only for this picture."
          projectId={projectId}
          onClose={() => setPicking(null)}
          onPick={([id]) => {
            const { word } = picking;
            setPicking(null);
            addTag(id, word);
          }}
        />
      )}
      <label>
        Description
        <textarea rows={4} value={seen} disabled={busy} placeholder="What is in the picture. Write it yourself, or let the AI fill it in." onChange={edit(setSeen)} />
        <span className="meta">The AI writes from both the picture and this text, so correct anything that is wrong.</span>
      </label>
      {settings.aiEnabled && (
        <button
          className="btn btn-small ai-describe"
          disabled={busy || !canDescribe}
          title={canDescribe ? 'The AI looks at this picture and writes the description' : 'Let the AI see the story first (Preferences → AI)'}
          onClick={describe}
        >
          {busy ? 'Looking…' : '✨ Fill with AI'}
        </button>
      )}
    </Modal>
  );
}
