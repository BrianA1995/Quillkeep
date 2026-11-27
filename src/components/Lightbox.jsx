import { useEffect } from 'react';
import { imgUrl } from '../api.js';

export default function Lightbox({ images, index, title, onIndex, onClose }) {
  const img = images[index];
  const go = (delta) => onIndex((index + delta + images.length) % images.length);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight') go(1);
      else if (e.key === 'ArrowLeft') go(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div className="lightbox" onClick={onClose}>
      <div className="lightbox-top" onClick={(e) => e.stopPropagation()}>
        <span>
          <strong>{title}</strong>
          {img.view_label && ` · ${img.view_label}`} <span className="muted">({index + 1} / {images.length})</span>
        </span>
        <button className="icon-btn" onClick={onClose} aria-label="Close">✕</button>
      </div>
      {images.length > 1 && (
        <button className="lightbox-nav prev" onClick={(e) => { e.stopPropagation(); go(-1); }} aria-label="Previous">‹</button>
      )}
      <img className="lightbox-img" src={imgUrl(img.file_path)} alt={img.caption || ''} onClick={(e) => e.stopPropagation()} />
      {images.length > 1 && (
        <button className="lightbox-nav next" onClick={(e) => { e.stopPropagation(); go(1); }} aria-label="Next">›</button>
      )}
      {img.caption && (
        <div className="lightbox-caption" onClick={(e) => e.stopPropagation()}>{img.caption}</div>
      )}
    </div>
  );
}
