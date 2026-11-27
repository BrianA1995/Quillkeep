import { useEffect, useState } from 'react';
import { api, imgUrl, pathForFile, VIEW_LABELS } from '../api.js';
import { useDialogs } from './Dialogs.jsx';
import { AutoField } from './Fields.jsx';
import Lightbox from './Lightbox.jsx';

function formatSize(bytes) {
  if (!bytes) return '';
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export default function ImageGallery({ entry, onChange }) {
  const dialogs = useDialogs();
  const images = entry.images;
  const [selectedId, setSelectedId] = useState(entry.primary_image_id || images[0]?.id || null);
  const [lightbox, setLightbox] = useState(null);
  const [dragId, setDragId] = useState(null);
  const [dropActive, setDropActive] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!images.some((i) => i.id === selectedId)) setSelectedId(entry.primary_image_id || images[0]?.id || null);
  }, [images, selectedId, entry.primary_image_id]);

  const selected = images.find((i) => i.id === selectedId) || null;
  const selectedIndex = images.findIndex((i) => i.id === selectedId);

  function report(result) {
    if (result.imported) dialogs.toast(`Added ${result.imported} image${result.imported === 1 ? '' : 's'}`);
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

  const addImages = () => run(async () => report(await api.pickImages(entry.id)));

  const onDropFiles = (e) => {
    e.preventDefault();
    setDropActive(false);
    const paths = [...e.dataTransfer.files].map((f) => pathForFile(f)).filter(Boolean);
    if (paths.length) run(async () => report(await api.importImages(entry.id, paths)));
  };

  const isFileDrag = (e) => [...e.dataTransfer.types].includes('Files');

  async function reorderTo(targetId) {
    if (!dragId || dragId === targetId) return;
    const ids = images.map((i) => i.id).filter((id) => id !== dragId);
    ids.splice(ids.indexOf(targetId), 0, dragId);
    setDragId(null);
    run(() => api.reorderImages(entry.id, ids));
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
      <div className="gallery-main">
        {selected ? (
          <button className="gallery-stage" onClick={() => setLightbox(selectedIndex)} title="Click to view full screen">
            <img src={imgUrl(selected.file_path)} alt={selected.caption || selected.view_label || entry.name} />
            {selected.view_label && <span className="stage-label">{selected.view_label}</span>}
          </button>
        ) : (
          <button className="gallery-empty" onClick={addImages} disabled={busy}>
            <span className="empty-icon">🖼️</span>
            <strong>Add images</strong>
            <span className="muted">Click to browse, or drag files here. Add several views: front, side, close-up…</span>
          </button>
        )}
      </div>

      <div className="thumb-strip">
        {images.map((img) => (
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
            onDoubleClick={() => setLightbox(images.indexOf(img))}
            title={img.view_label || img.original_name}
          >
            <img src={imgUrl(img.thumb_path || img.file_path)} alt="" loading="lazy" draggable={false} />
            {entry.primary_image_id === img.id && <span className="thumb-star" title="Main image">★</span>}
            {img.view_label && <span className="thumb-label truncate">{img.view_label}</span>}
          </button>
        ))}
        <button className="thumb thumb-add" onClick={addImages} disabled={busy} title="Add images">
          {busy ? '…' : '＋'}
        </button>
      </div>
      {images.length > 1 && <p className="hint">Drag thumbnails to reorder. Double-click to view full screen.</p>}

      {selected && (
        <div className="image-editor" key={selected.id}>
          <div className="row">
            <label className="field grow">
              <span>View / angle</span>
              <AutoField
                value={selected.view_label}
                placeholder="e.g. Front, Side, Close-up"
                maxLength={60}
                onSave={(v) => run(() => api.updateImage(selected.id, { view_label: v }))}
              />
            </label>
          </div>
          <div className="chip-row">
            {VIEW_LABELS.slice(0, 10).map((l) => (
              <button
                key={l}
                className={`chip ${selected.view_label === l ? 'active' : ''}`}
                onClick={() => run(() => api.updateImage(selected.id, { view_label: l }))}
              >
                {l}
              </button>
            ))}
          </div>
          <label className="field">
            <span>Caption / notes for this image</span>
            <AutoField
              multiline
              rows={2}
              value={selected.caption}
              placeholder="What does this image show? Useful context for the story and for AI later."
              onSave={(v) => run(() => api.updateImage(selected.id, { caption: v }))}
            />
          </label>
          <div className="ai-box">
            <div className="ai-box-title">🤖 AI vision description</div>
            {selected.ai_description ? (
              <p>{selected.ai_description}</p>
            ) : (
              <p className="muted">Not described yet. Once the vision AI module is installed, it will describe images here automatically.</p>
            )}
          </div>
          <div className="row wrap">
            <button
              className="btn"
              disabled={entry.primary_image_id === selected.id}
              onClick={() => run(() => api.setPrimaryImage(entry.id, selected.id))}
            >
              ★ {entry.primary_image_id === selected.id ? 'Main image' : 'Set as main image'}
            </button>
            <button className="btn" onClick={() => api.showImageInFolder(selected.id).catch(dialogs.error)}>📂 Show in folder</button>
            <button className="btn" onClick={() => api.openImageExternal(selected.id).catch(dialogs.error)}>↗ Open</button>
            <button className="btn btn-ghost-danger" onClick={removeSelected}>🗑 Remove</button>
          </div>
          <div className="meta">
            {selected.original_name}
            {selected.width ? ` · ${selected.width}×${selected.height}` : ''}
            {selected.file_size ? ` · ${formatSize(selected.file_size)}` : ''}
          </div>
        </div>
      )}

      {lightbox !== null && images[lightbox] && (
        <Lightbox images={images} index={lightbox} title={entry.name} onIndex={setLightbox} onClose={() => setLightbox(null)} />
      )}
    </section>
  );
}
