import { useCallback, useEffect, useRef, useState } from 'react';
import MoreMenu from './MoreMenu.jsx';
import { api, imgUrl } from '../api.js';
import { useDialogs } from './Dialogs.jsx';
import { AutoField, TagInput, TagWordContext } from './Fields.jsx';
import ImageGallery from './ImageGallery.jsx';
import LinkPickerModal from './LinkPickerModal.jsx';
import ProfileSections from './ProfileSections.jsx';
import InfoTip from './InfoTip.jsx';
import { HELP } from '../help.js';
import { buildTerms, findMentions } from '../mentions.mjs';
import { useSettings } from '../settingsContext.js';
import AiReviewModal from './AiReviewModal.jsx';
import CardJsonModal from './CardJsonModal.jsx';

const LINK_TITLES = {
  scenes: ['In this scene', 'Characters, locations and items that appear in this scene.'],
  characters: ['Relationships & connections', 'People, places and things this character is tied to.'],
  world: ['Connected to', 'Characters, items and scenes tied to this place.'],
};

function LinkCard({ link, onOpen, onRole, onRemove }) {
  return (
    <div className="link-card">
      <button className="link-main" onClick={onOpen} title="Open">
        <span className="link-thumb">
          {link.cover ? <img src={imgUrl(link.cover)} alt="" /> : link.category_icon}
        </span>
        <span className="min-w-0">
          <span className="truncate block"><strong>{link.name}</strong></span>
          <span className="meta truncate block">{link.category_icon} {link.category_name}</span>
        </span>
      </button>
      {onRole && (
        <AutoField className="link-role" value={link.role} placeholder="Role (e.g. ally, villain)" maxLength={80} onSave={onRole} />
      )}
      {!onRole && link.role && <span className="meta">{link.role}</span>}
      {onRemove && <button className="icon-btn small" title="Remove link" onClick={onRemove}>✕</button>}
    </div>
  );
}

// The pictures panel is narrow by default (the details matter most); drag the
// handle beside it to resize. The width is remembered on this computer.
const GALLERY_DEFAULT = 320;
const GALLERY_KEY = 'card-gallery-width';
const clampWidth = (w) => Math.round(Math.max(220, Math.min(w, window.innerWidth * 0.6)));

function useGalleryWidth() {
  const [width, setWidth] = useState(() => {
    try {
      return clampWidth(Number(localStorage.getItem(GALLERY_KEY)) || GALLERY_DEFAULT);
    } catch {
      return GALLERY_DEFAULT;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(GALLERY_KEY, String(width));
    } catch {
      /* convenience only */
    }
  }, [width]);
  return [width, setWidth];
}

function startResize(e, startWidth, setWidth) {
  e.preventDefault();
  const startX = e.clientX;
  const move = (ev) => setWidth(clampWidth(startWidth + ev.clientX - startX));
  const up = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    document.body.classList.remove('resizing');
  };
  document.body.classList.add('resizing');
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
}

export default function EntryDetail({ entryId, projectId, categories, projects, onBack, onOpenEntry, onChanged, version, onOpenStory }) {
  const dialogs = useDialogs();
  const [entry, setEntry] = useState(null);
  const [showLinkPicker, setShowLinkPicker] = useState(false);
  const [linkWord, setLinkWord] = useState(''); // highlighted words in a field, being linked to a card
  const settings = useSettings();
  const [galleryWidth, setGalleryWidth] = useGalleryWidth();
  const [review, setReview] = useState(null); // { title, pending, busyText }
  const [showJson, setShowJson] = useState(false);

  // from the pictures when there are some, else from what is already written
  const fill = ({ imageIds, section, title } = {}) =>
    setReview({
      title: title ? `✨ Fill in “${title}”` : '✨ Fill with AI',
      busyText: 'The AI is working… (this can take a minute with a model on your own computer)',
      pending: api.aiFillFromImages({ projectId, entryId, imageIds, section }),
    });
  // "Fill all sections": one request per section, one at a time, then one review
  // of everything. Closing the window stops it before the next section.
  const [progress, setProgress] = useState('');
  const stopped = useRef(false);
  const fillAll = (sections) => {
    stopped.current = false;
    const run = async () => {
      const merged = { reply: '', proposals: [], rejected: [], applied: true };
      let done = 0;
      for (const [i, s] of sections.entries()) {
        if (stopped.current) break;
        setProgress(`The AI is working on section ${i + 1} of ${sections.length}: ${s.title}…`);
        try {
          const r = await api.aiFillFromImages({ projectId, entryId, section: s.key });
          merged.proposals.push(...r.proposals.map((p) => ({ ...p, id: `${s.key}:${p.id}` })));
          merged.rejected.push(...(r.rejected || []).map((x) => `${s.title}: ${x}`));
          merged.applied = merged.applied && !!r.applied;
          done += 1;
        } catch (err) {
          merged.rejected.push(`${s.title}: ${err.message}`);
        }
      }
      setProgress('');
      merged.reply = `Went through ${done} of ${sections.length} sections, one at a time.`;
      return merged;
    };
    setReview({ title: '✨ Fill all sections', busyText: 'The AI is working…', pending: run() });
  };
  const canFill = (settings.aiCards || 'edit') === 'edit';
  // AI suggestions: offer to fill in the card whenever pictures are added.
  const onPicturesAdded = (ids) => {
    if (settings.aiEnabled && canFill && settings.aiSuggestions && ids?.length) fill({ imageIds: ids });
  };
  const [picturesHidden, setPicturesHidden] = useState(() => {
    try {
      return !!localStorage.getItem('card-pictures-hidden');
    } catch {
      return false;
    }
  });
  const hidePictures = (hidden) => {
    setPicturesHidden(hidden);
    try {
      localStorage.setItem('card-pictures-hidden', hidden ? '1' : '');
    } catch {
      /* convenience only */
    }
  };

  const load = useCallback(() => api.getEntry(entryId).then(setEntry).catch(dialogs.error), [entryId, dialogs]);
  useEffect(() => {
    load();
  }, [load, version]);

  // Story sections that name this card.
  const [appearances, setAppearances] = useState([]);
  useEffect(() => {
    if (!projectId) return;
    api.storyData(projectId)
      .then(({ nodes, entries, terms }) => {
        const matcher = buildTerms(entries, terms);
        setAppearances(nodes.filter((n) => findMentions(n.plain, matcher).some((m) => m.entryIds.length === 1 && m.entryIds[0] === entryId)));
      })
      .catch(() => setAppearances([]));
  }, [projectId, entryId, version]);

  if (!entry) return <div className="page"><p className="muted">Loading…</p></div>;

  const template = entry.template;
  const inProject = projectId !== null;

  async function copyProfile() {
    try {
      await navigator.clipboard.writeText(await api.entryProfileText(entry.id));
      dialogs.toast('Profile copied to the clipboard');
    } catch (err) {
      dialogs.error(err);
    }
  }
  const categoryOptions = categories.filter((c) => !entry.is_global || c.project_id === null);
  const [linkTitle, linkHint] = LINK_TITLES[entry.category_kind] || ['Connections', 'Link related characters, places, items and scenes.'];

  async function act(fn, after) {
    try {
      const result = await fn();
      onChanged();
      if (after) after(result);
      else load();
    } catch (err) {
      dialogs.error(err);
      load();
    }
  }

  const save = (patch) => act(() => api.updateEntry(entry.id, patch));

  async function makeGlobal() {
    const ok = await dialogs.confirm({
      title: 'Make Global',
      okLabel: 'Make Global',
      message: `Move "${entry.name}" to the Global Library?\n\nIt stays in this project and can also be added to any other project. Edits will show up everywhere it is used.`,
    });
    if (ok) act(() => api.makeGlobal(entry.id, projectId), () => {
      dialogs.toast(`"${entry.name}" is now in the Global Library`);
      load();
    });
  }

  async function makeProjectCopy() {
    const ok = await dialogs.confirm({
      title: 'Make Project Copy',
      okLabel: 'Make Copy',
      message: `Replace the global "${entry.name}" in this project with a separate copy that only this project uses?\n\nChanges to the copy will not affect the Global Library, and vice versa.`,
    });
    if (ok) act(() => api.copyEntry(entry.id, projectId), (copy) => onOpenEntry(copy.id));
  }

  async function removeFromProject() {
    const ok = await dialogs.confirm({
      title: 'Remove from Project',
      okLabel: 'Remove',
      message: `Remove "${entry.name}" from this project? It stays in the Global Library.`,
    });
    if (ok) act(() => api.unlinkGlobal(entry.id, projectId), onBack);
  }

  async function chooseProject(title, okLabel) {
    if (!projects.length) {
      dialogs.toast('Create a project first.', 'error');
      return null;
    }
    const values = await dialogs.form({
      title,
      okLabel,
      fields: [{ name: 'projectId', label: 'Project', type: 'select', options: projects.map((p) => ({ value: p.id, label: p.name })) }],
    });
    return values?.projectId || null;
  }

  async function addToProject() {
    const pid = await chooseProject('Add to Project', 'Add');
    if (pid) act(() => api.linkGlobals(pid, [entry.id]), () => {
      dialogs.toast('Added to project');
      load();
    });
  }

  async function copyIntoProject() {
    const pid = await chooseProject('Copy into Project', 'Copy');
    if (pid) act(() => api.copyEntry(entry.id, pid), () => {
      dialogs.toast('Copied: the project now has its own separate version');
      load();
    });
  }

  async function remove() {
    const usage = entry.is_global && entry.projects.length
      ? `\n\nIt is used in ${entry.projects.length} project${entry.projects.length === 1 ? '' : 's'}: ${entry.projects.map((p) => p.name).join(', ')}. It will be removed from all of them.`
      : '';
    const ok = await dialogs.confirm({
      title: 'Delete Entry',
      danger: true,
      okLabel: 'Delete',
      message: `Permanently delete "${entry.name}" and its ${entry.images.length} image${entry.images.length === 1 ? '' : 's'}?${usage}`,
    });
    if (ok) act(() => api.deleteEntry(entry.id), onBack);
  }

  return (
    <TagWordContext.Provider value={(word) => { setLinkWord(word); setShowLinkPicker(true); }}>
    <div className="page entry-page">
      <div className="entry-header">
        <button className="btn" onClick={onBack}>← Back</button>
        <span className="entry-icon">{entry.category_icon}</span>
        <AutoField className="title-input" value={entry.name} maxLength={120} onSave={(name) => save({ name })} />
        {entry.is_global ? (
          <span className="pill pill-global">🌐 Global <InfoTip text={HELP.globalBadge} /></span>
        ) : (
          <span className="pill">Project only</span>
        )}
        <div className="header-actions" data-tour="card-actions">
          {!inProject && <button className="btn" onClick={addToProject}>➕ Add to Project…</button>}
          <MoreMenu
            items={[
              { label: '📋 Copy profile', onClick: copyProfile, title: HELP.copyProfile },
              { label: '{ } Edit as JSON…', onClick: () => setShowJson(true), title: HELP.cardJson },
              inProject && !entry.is_global && { label: '🌐 Make global', onClick: makeGlobal, title: HELP.makeGlobal },
              inProject && entry.is_global && { label: '📄 Make project copy', onClick: makeProjectCopy, title: HELP.makeCopy },
              inProject && entry.is_global && { label: 'Remove from project', onClick: removeFromProject },
              !inProject && { label: '📄 Copy into project…', onClick: copyIntoProject },
              { label: '🗑 Delete', onClick: remove, danger: true },
            ]}
          />
        </div>
      </div>

      <div className={`entry-layout ${picturesHidden ? 'pictures-hidden' : ''}`} style={{ '--gallery-w': `${galleryWidth}px` }}>
        {picturesHidden ? (
          <button className="pictures-bar" data-tour="gallery" onClick={() => hidePictures(false)} title="Show the pictures">
            <span>▸ Pictures ({entry.images.length})</span>
            {entry.images.slice(0, 6).map((i) => (
              <img key={i.id} src={imgUrl(i.thumb_path || i.file_path)} alt="" />
            ))}
          </button>
        ) : (
          <>
            <div className="gallery-column" data-tour="gallery">
              <button className="btn btn-small hide-pictures" onClick={() => hidePictures(true)}>▾ Hide pictures</button>
              <ImageGallery entry={entry} groupsConfig={template.groups} onAdded={onPicturesAdded} onChange={() => { load(); onChanged(); }} />
            </div>
            <div
              className="panel-resizer"
              role="separator"
              aria-orientation="vertical"
              title="Drag to make the pictures bigger or smaller (double-click to reset)"
              onPointerDown={(e) => startResize(e, galleryWidth, setGalleryWidth)}
              onDoubleClick={() => setGalleryWidth(GALLERY_DEFAULT)}
            />
          </>
        )}

        <section className="entry-fields" data-tour="profile">
          <div className="row top-fields">
            <label className="field">
              <span>Category <InfoTip text={HELP.category} /></span>
              <select value={entry.category_id} onChange={(e) => save({ category_id: e.target.value })}>
                {categoryOptions.map((c) => (
                  <option key={c.id} value={c.id}>{c.icon} {c.name}</option>
                ))}
              </select>
            </label>
            <label className="field grow">
              <span>One-line summary <InfoTip text={HELP.summary} /></span>
              <AutoField value={entry.summary} maxLength={200} placeholder="Shown on the card" onSave={(summary) => save({ summary })} />
            </label>
          </div>

          <ProfileSections
            entry={entry}
            template={template}
            projectId={projectId}
            onOpenEntry={onOpenEntry}
            onChanged={() => { load(); onChanged(); }}
            onFill={settings.aiEnabled ? fill : null}
            onFillAll={settings.aiEnabled ? fillAll : null}
            canFill={canFill}
          />

          <div className="field">
            <span>Tags <InfoTip text={HELP.tags} /></span>
            <TagInput tags={entry.tags} onChange={(tags) => save({ tags })} />
          </div>
          <label className="field">
            <span>Notes & ideas <InfoTip text={HELP.notes} /></span>
            <AutoField multiline rows={3} value={entry.notes} placeholder="Loose notes, ideas, to-dos…" onSave={(notes) => save({ notes })} />
          </label>

          <div className="section-block">
            <div className="section-title">
              <div>
                <h3>{linkTitle} <InfoTip text={HELP.connections} /></h3>
                <p className="hint">{linkHint}</p>
              </div>
              <button className="btn" onClick={() => setShowLinkPicker(true)}>＋ Link</button>
            </div>
            {entry.links.length === 0 ? (
              <p className="muted small-text">No links yet.</p>
            ) : (
              <div className="link-list">
                {entry.links.map((l) => (
                  <LinkCard
                    key={l.id}
                    link={l}
                    onOpen={() => onOpenEntry(l.entry_id)}
                    onRole={(role) => act(() => api.updateLink(l.id, role))}
                    onRemove={() => act(() => api.removeLink(l.id))}
                  />
                ))}
              </div>
            )}
          </div>

          {entry.backlinks.length > 0 && (
            <div className="section-block">
              <h3>Referenced by <InfoTip text={HELP.referencedBy} /></h3>
              <div className="link-list">
                {entry.backlinks.map((l) => (
                  <LinkCard key={l.id} link={l} onOpen={() => onOpenEntry(l.entry_id)} />
                ))}
              </div>
            </div>
          )}

          {appearances.length > 0 && (
            <div className="section-block">
              <h3>Appears in the story <InfoTip text={HELP.appearsIn} /></h3>
              <div className="row wrap">
                {appearances.map((n) => (
                  <button key={n.id} className="btn btn-small" onClick={() => onOpenStory(n.id)}>📖 {n.title}</button>
                ))}
              </div>
            </div>
          )}

          <div className="meta">
            {entry.is_global
              ? entry.projects.length
                ? `Used in: ${entry.projects.map((p) => p.name).join(', ')}`
                : 'Not used in any project yet'
              : `Belongs to: ${entry.projects[0]?.name || ''}`}
            {' · '}Updated {new Date(entry.updated_at).toLocaleString()}
          </div>
        </section>
      </div>

      {showLinkPicker && (
        <LinkPickerModal
          entry={entry}
          projectId={projectId}
          initialRole={linkWord}
          onClose={() => {
            setShowLinkPicker(false);
            setLinkWord('');
          }}
          onLinked={() => {
            setShowLinkPicker(false);
            setLinkWord('');
            load();
          }}
        />
      )}
      {showJson && (
        <CardJsonModal
          entry={entry}
          onClose={() => setShowJson(false)}
          onReview={(text) => {
            setShowJson(false);
            setReview({ title: 'Changes from JSON', busyText: 'Checking…', pending: api.cardFromJson(projectId, entry.id, text) });
          }}
        />
      )}
      {review && (
        <AiReviewModal
          {...review}
          busyText={progress || review.busyText}
          projectId={projectId}
          onClose={() => {
            stopped.current = true;
            setReview(null);
          }}
          onApplied={() => {
            load();
            onChanged();
          }}
        />
      )}
    </div>
    </TagWordContext.Provider>
  );
}
