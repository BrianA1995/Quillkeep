import { useEffect, useRef, useState } from 'react';
import { api, imgUrl, isWeb, VIEW_LABELS } from '../api.js';
import { useDialogs } from './Dialogs.jsx';
import { AutoField } from './Fields.jsx';
import Lightbox from './Lightbox.jsx';
import InfoTip from './InfoTip.jsx';
import { HELP } from '../help.js';
import { useSettings } from '../settingsContext.js';

function formatSize(bytes) {
  if (!bytes) return '';
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

// groupsConfig (from the category template) names the image sets:
// Outfits for characters, Areas for places, Shots for scenes, Variants for items.
export default function ImageGallery({ entry, groupsConfig, onChange, onAdded }) {
  const dialogs = useDialogs();
  const images = entry.images;
  const groups = groupsConfig ? entry.groups : [];
  const [activeGroup, setActiveGroup] = useState('none'); // 'none' = the main images | group id (an outfit)
  const [selectedId, setSelectedId] = useState(entry.primary_image_id || images[0]?.id || null);
  const [lightbox, setLightbox] = useState(null);
  const [dragId, setDragId] = useState(null);
  const [dropActive, setDropActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [describing, setDescribing] = useState(null); // image id the AI is looking at
  const settings = useSettings();
  const canDescribe = settings.aiEnabled && (settings.aiCards || 'edit') === 'edit';

  async function describe(imageId) {
    setDescribing(imageId);
    try {
      await api.aiDescribePicture({ entryId: entry.id, imageId });
    } catch (err) {
      dialogs.error(err);
    } finally {
      setDescribing(null);
      onChange();
    }
  }

  const group = groups.find((g) => g.id === activeGroup) || null;
  useEffect(() => {
    if (activeGroup !== 'none' && !group) setActiveGroup('none');
  }, [activeGroup, group]);

  // Main pictures and each outfit's pictures are kept apart.
  const visible = activeGroup === 'none' ? images.filter((i) => !i.group_id) : images.filter((i) => i.group_id === activeGroup);

  useEffect(() => {
    if (!visible.some((i) => i.id === selectedId)) {
      const preferred = visible.find((i) => i.id === entry.primary_image_id);
      setSelectedId((preferred || visible[0])?.id || null);
    }
  }, [visible, selectedId, entry.primary_image_id]);

  const selected = visible.find((i) => i.id === selectedId) || null;
  const selectedIndex = visible.findIndex((i) => i.id === selectedId);
  const targetGroupId = group ? group.id : null;
  const ungroupedCount = images.filter((i) => !i.group_id).length;

  // "Fill all outfits": every picture of every outfit, then each outfit as a whole,
  // one request at a time. Pictures that already have a description are kept.
  const [filling, setFilling] = useState('');
  const stopFilling = useRef(false);
  // one outfit: its pictures that have no description yet, then its pieces
  async function fillOne(g) {
    setFilling(`${g.name}…`);
    try {
      for (const img of images.filter((i) => i.group_id === g.id && !i.ai_description)) await api.aiDescribePicture({ entryId: entry.id, imageId: img.id });
      await api.aiDescribeOutfit({ entryId: entry.id, groupId: g.id });
    } catch (err) {
      dialogs.error(err);
    } finally {
      setFilling('');
      onChange();
    }
  }

  async function fillAllGroups() {
    stopFilling.current = false;
    try {
      for (const [n, g] of groups.entries()) {
        const shots = images.filter((i) => i.group_id === g.id);
        if (!shots.length) continue;
        for (const [k, img] of shots.entries()) {
          if (stopFilling.current) return;
          if (img.ai_description) continue;
          setFilling(`${g.name} (${n + 1} of ${groups.length}): picture ${k + 1} of ${shots.length}…`);
          await api.aiDescribePicture({ entryId: entry.id, imageId: img.id });
        }
        if (stopFilling.current) return;
        setFilling(`${g.name} (${n + 1} of ${groups.length}): the whole ${groupsConfig.singular.toLowerCase()}…`);
        await api.aiDescribeOutfit({ entryId: entry.id, groupId: g.id });
      }
      dialogs.toast(`Filled in the ${groupsConfig.plural.toLowerCase()}`);
    } catch (err) {
      dialogs.error(err);
    } finally {
      setFilling('');
      onChange();
    }
  }

  function report(result) {
    if (result.ids?.length) setTimeout(() => onAdded?.(result.ids)); // after the gallery refreshes
    if (result.imported) dialogs.toast(`Added ${result.imported} image${result.imported === 1 ? '' : 's'}${group ? ` to “${group.name}”` : ''}`);
    if (result.errors?.length) dialogs.toast(`Skipped: ${result.errors.join('; ')}`, 'error');
  }

  async function run(fn) {
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      dialogs.error(err);
    } finally {
      setBusy(false);
      onChange();
    }
  }

  const addImages = () => run(async () => report(await api.pickImages(entry.id, targetGroupId)));

  const onDropFiles = (e) => {
    e.preventDefault();
    setDropActive(false);
    const files = [...e.dataTransfer.files];
    if (files.length) run(async () => report(await api.addImageFiles(entry.id, files, targetGroupId)));
  };

  const isFileDrag = (e) => [...e.dataTransfer.types].includes('Files');

  // Reorder within the visible set while keeping other images' positions.
  function reorderTo(targetId) {
    if (!dragId || dragId === targetId) return;
    const visIds = visible.map((i) => i.id).filter((id) => id !== dragId);
    visIds.splice(visIds.indexOf(targetId), 0, dragId);
    const visSet = new Set(visIds);
    let k = 0;
    const full = images.map((i) => (visSet.has(i.id) ? visIds[k++] : i.id));
    setDragId(null);
    run(() => api.reorderImages(entry.id, full));
  }

  async function removeSelected() {
    const ok = await dialogs.confirm({
      title: 'Remove Image',
      danger: true,
      okLabel: 'Remove',
      message: `Remove this image from "${entry.name}"?`,
    });
    if (ok) run(() => api.deleteImage(selected.id));
  }

  async function newGroup() {
    const values = await dialogs.form({
      title: `New ${groupsConfig.singular}`,
      okLabel: 'Create',
      fields: [
        { name: 'name', label: 'Name', required: true, placeholder: groupsConfig.singular === 'Outfit' ? 'e.g. Royal Gown, Battle Armor, Casual' : '' },
        ...(groupsConfig.parts ? [] : [{ name: 'description', label: groupsConfig.descriptionLabel || 'Description', type: 'textarea', placeholder: groupsConfig.descriptionPlaceholder }]),
      ],
    });
    if (!values) return;
    run(async () => {
      const g = await api.createGroup(entry.id, values.name);
      if (values.description?.trim()) await api.updateGroup(g.id, { description: values.description });
      setActiveGroup(g.id);
    });
  }

  async function deleteGroup() {
    const ok = await dialogs.confirm({
      title: `Delete ${groupsConfig.singular}`,
      danger: true,
      okLabel: 'Delete',
      message: `Delete “${group.name}”? Its ${group.image_count} image${group.image_count === 1 ? '' : 's'} will be kept as unassigned.`,
    });
    if (ok) run(() => api.deleteGroup(group.id));
  }

  const coverFor = (g) => images.find((i) => i.group_id === g.id);

  return (
    <section
      className={`gallery ${dropActive ? 'drop-active' : ''}`}
      onDragOver={(e) => {
        if (isFileDrag(e)) {
          e.preventDefault();
          setDropActive(true);
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setDropActive(false);
      }}
      onDrop={(e) => isFileDrag(e) && onDropFiles(e)}
    >
      {groupsConfig && (
        <div className="groups">
          <div className="groups-head">
            <h3>🖼️ Main images <InfoTip text={HELP.mainImages} /></h3>
          </div>
          <div className="group-tabs">
            <button className={`group-tab ${activeGroup === 'none' ? 'active' : ''}`} onClick={() => setActiveGroup('none')} title="The main pictures of this card, apart from its outfits">
              <span className="group-thumb">
                {images.find((i) => !i.group_id) ? <img src={imgUrl(images.find((i) => !i.group_id).thumb_path || images.find((i) => !i.group_id).file_path)} alt="" /> : '🖼️'}
              </span>
              <span className="group-name">Main images<span className="meta"> {ungroupedCount}</span></span>
            </button>
          </div>
          <div className="groups-head">
            <h3>{groupsConfig.icon} {groupsConfig.plural} <InfoTip text={HELP.groups} /></h3>
            <div className="row">
              {settings.aiEnabled && groups.length > 0 && (
                filling ? (
                  <button className="btn btn-small" onClick={() => { stopFilling.current = true; }} title="Stop after the request in progress">⏹ Stop</button>
                ) : (
                  <button
                    className="btn btn-small"
                    disabled={!canDescribe}
                    title={`The AI describes every ${groupsConfig.singular.toLowerCase()} picture one at a time, then each ${groupsConfig.singular.toLowerCase()} as a whole: only what is worn or styled, not the background. Pictures that already have a description are kept.`}
                    onClick={fillAllGroups}
                  >
                    ✨ Fill all {groupsConfig.plural.toLowerCase()}
                  </button>
                )
              )}
              <button className="btn btn-small" onClick={newGroup}>＋ New {groupsConfig.singular}</button>
            </div>
          </div>
          {filling && <p className="hint"><span className="spinner" /> {filling}</p>}
          <div className="group-tabs">
            {groups.map((g) => {
              const cover = coverFor(g);
              return (
                <button key={g.id} className={`group-tab ${activeGroup === g.id ? 'active' : ''}`} onClick={() => setActiveGroup(g.id)} title={g.description || g.name}>
                  <span className="group-thumb">
                    {cover ? <img src={imgUrl(cover.thumb_path || cover.file_path)} alt="" /> : groupsConfig.icon}
                  </span>
                  <span className="group-name truncate">{g.name}<span className="meta"> {g.image_count}</span></span>
                </button>
              );
            })}
          </div>
          {groups.length === 0 && (
            <p className="hint">
              Create {groupsConfig.plural.toLowerCase()} to keep separate sets of images, e.g.{' '}
              {groupsConfig.singular === 'Outfit' ? 'one per costume, each with its own front/back/side views.' : `one per ${groupsConfig.singular.toLowerCase()}.`}
            </p>
          )}
          {group && (
            <div className="group-editor" key={group.id}>
              <div className="row">
                <label className="field grow">
                  <span>{groupsConfig.singular} name</span>
                  <AutoField value={group.name} maxLength={80} onSave={(name) => run(() => api.updateGroup(group.id, { name }))} />
                </label>
                <button className="btn btn-ghost-danger btn-small align-end" onClick={deleteGroup}>🗑 Delete {groupsConfig.singular}</button>
              </div>
              {groupsConfig.parts ? (
                <div className="outfit-parts">
                  <div className="row wrap">
                    <label className="check">
                      <input type="checkbox" checked={!!group.parts.onePiece} onChange={(e) => run(() => api.updateGroup(group.id, { parts: { onePiece: e.target.checked } }))} />
                      {' '}One-piece outfit (dress, leotard, jumpsuit…)
                    </label>
                    {settings.aiEnabled && (
                      <button
                        className="btn btn-small"
                        disabled={!canDescribe || !!filling || !group.image_count}
                        title={group.image_count ? 'The AI fills in the empty pieces from this outfit’s pictures: only what is worn or styled, not the background.' : 'Add pictures of this outfit first'}
                        onClick={() => fillOne(group)}
                      >
                        {filling ? 'Looking…' : '✨ Fill this outfit'}
                      </button>
                    )}
                  </div>
                  <div className="bucket-grid">
                    {groupsConfig.parts
                      .filter((s) => (group.parts.onePiece ? s.key !== 'top' && s.key !== 'bottom' : s.key !== 'piece'))
                      .map((s) => (
                        <label className="field" key={s.key}>
                          <span>{s.key === 'piece' ? 'One-piece' : s.label}</span>
                          <AutoField value={group.parts[s.key] || ''} placeholder={s.hint} maxLength={300} onSave={(v) => run(() => api.updateGroup(group.id, { parts: { [s.key]: v } }))} />
                        </label>
                      ))}
                  </div>
                  <label className="field">
                    <span>Anything else</span>
                    <AutoField multiline rows={2} value={group.parts.notes || ''} placeholder="Other details about this outfit" onSave={(v) => run(() => api.updateGroup(group.id, { parts: { notes: v } }))} />
                  </label>
                </div>
              ) : (
                <label className="field">
                  <span>{groupsConfig.descriptionLabel || 'Description'}</span>
                  <AutoField multiline rows={2} value={group.description} placeholder={groupsConfig.descriptionPlaceholder} onSave={(description) => run(() => api.updateGroup(group.id, { description }))} />
                </label>
              )}
              <label className="field">
                <span>{groupsConfig.usageLabel || 'Notes'}</span>
                <AutoField value={group.usage} placeholder={groupsConfig.usagePlaceholder} onSave={(usage) => run(() => api.updateGroup(group.id, { usage }))} />
              </label>
            </div>
          )}
        </div>
      )}

      <div className="gallery-main">
        {selected ? (
          <button className="gallery-stage" onClick={() => setLightbox(selectedIndex)} title="Click to view full screen">
            <img src={imgUrl(selected.file_path)} alt={selected.caption || selected.view_label || entry.name} />
            {selected.view_label && <span className="stage-label">{selected.view_label}</span>}
          </button>
        ) : (
          <button className="gallery-empty" onClick={addImages} disabled={busy}>
            <span className="empty-icon">🖼️</span>
            <strong>{group ? `Add images of “${group.name}”` : groupsConfig ? 'Add main images' : 'Add images'}</strong>
            <span className="muted">Click to browse, or drag files here. Add several views: front, side, close-up…</span>
          </button>
        )}
      </div>

      <div className="thumb-strip">
        {visible.map((img) => (
          <button
            key={img.id}
            className={`thumb ${img.id === selectedId ? 'selected' : ''} ${dragId === img.id ? 'dragging' : ''}`}
            draggable
            onDragStart={(e) => {
              setDragId(img.id);
              e.dataTransfer.effectAllowed = 'move';
            }}
            onDragEnd={() => setDragId(null)}
            onDragOver={(e) => dragId && e.preventDefault()}
            onDrop={(e) => {
              if (dragId) {
                e.preventDefault();
                e.stopPropagation();
                reorderTo(img.id);
              }
            }}
            onClick={() => setSelectedId(img.id)}
            onDoubleClick={() => setLightbox(visible.indexOf(img))}
            title={img.view_label || img.original_name}
          >
            <img src={imgUrl(img.thumb_path || img.file_path)} alt="" loading="lazy" draggable={false} />
            {entry.primary_image_id === img.id && <span className="thumb-star" title="Main image">★</span>}
            {img.view_label && <span className="thumb-label truncate">{img.view_label}</span>}
          </button>
        ))}
        <button className="thumb thumb-add" onClick={addImages} disabled={busy} title={group ? `Add images to “${group.name}”` : 'Add images'}>
          {busy ? '…' : '＋'}
        </button>
      </div>
      {visible.length > 1 && <p className="hint">Click the picture (or double-click a thumbnail) to see it full size. Drag thumbnails to reorder, and drag the bar on the right to resize this panel.</p>}

      {selected && (
        <div className="image-editor" key={selected.id}>
          <div className="row">
            <label className="field grow">
              <span>View / angle <InfoTip text={HELP.viewLabel} /></span>
              <AutoField
                value={selected.view_label}
                placeholder="e.g. Front, Side, Close-up"
                maxLength={60}
                onSave={(v) => run(() => api.updateImage(selected.id, { view_label: v }))}
              />
            </label>
            {groupsConfig && groups.length > 0 && (
              <label className="field grow">
                <span>{groupsConfig.singular}</span>
                <select value={selected.group_id || ''} onChange={(e) => run(() => api.setImageGroup(selected.id, e.target.value || null))}>
                  <option value="">— Main images —</option>
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>{g.name}</option>
                  ))}
                </select>
              </label>
            )}
          </div>
          <label className="field">
            <span>Caption / notes for this image <InfoTip text={HELP.caption} /></span>
            <AutoField
              multiline
              rows={2}
              value={selected.caption}
              placeholder="What does this image show? Useful context for the story and for AI later."
              onSave={(v) => run(() => api.updateImage(selected.id, { caption: v }))}
            />
          </label>
          <label className="field">
            <span>Description <InfoTip text={HELP.aiDescription} /></span>
            <AutoField
              multiline
              rows={3}
              value={selected.ai_description}
              placeholder="What is in the picture. Write it yourself, or let the AI fill it in."
              onSave={(v) => run(() => api.updateImage(selected.id, { ai_description: v }))}
            />
          </label>
          {settings.aiEnabled && (
            <button
              className="btn btn-small ai-describe"
              disabled={!!describing || !canDescribe}
              title={canDescribe ? 'The AI looks at this picture and writes the description' : 'Let the AI change story cards first (Preferences → AI)'}
              onClick={() => describe(selected.id)}
            >
              {describing === selected.id ? 'Looking…' : '✨ Fill with AI'}
            </button>
          )}
          <div className="row wrap">
            <button
              className="btn"
              disabled={entry.primary_image_id === selected.id}
              onClick={() => run(() => api.setPrimaryImage(entry.id, selected.id))}
            >
              ★ {entry.primary_image_id === selected.id ? 'Main image' : 'Set as main image'}
            </button>
            <InfoTip text={HELP.mainImage} />
            {isWeb ? (
              <a className="btn" href={imgUrl(selected.file_path)} target="_blank" rel="noreferrer">↗ Open</a>
            ) : (
              <>
                <button className="btn" onClick={() => api.showImageInFolder(selected.id).catch(dialogs.error)}>📂 Show in folder</button>
                <button className="btn" onClick={() => api.openImageExternal(selected.id).catch(dialogs.error)}>↗ Open</button>
              </>
            )}
            <button className="btn btn-ghost-danger" onClick={removeSelected}>🗑 Remove</button>
          </div>
          <div className="meta">
            {selected.original_name}
            {selected.width ? ` · ${selected.width}×${selected.height}` : ''}
            {selected.file_size ? ` · ${formatSize(selected.file_size)}` : ''}
          </div>
        </div>
      )}

      {lightbox !== null && visible[lightbox] && (
        <Lightbox images={visible} index={lightbox} title={group ? `${entry.name} · ${group.name}` : entry.name} onIndex={setLightbox} onClose={() => setLightbox(null)} />
      )}
    </section>
  );
}
