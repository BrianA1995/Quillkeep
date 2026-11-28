import { useEffect, useRef } from 'react';
import { imgUrl } from '../api.js';

// The little window that opens when a tagged name in the story is clicked.
// Besides opening the card or changing the tag, it sets what the character is
// wearing (or which variant/area of a card is meant) from this section onwards,
// so it never has to be written out or tagged again until it changes.
//   wearing: Map entryId -> { groupId, fromId, here } (see storyText.wearingAt)
export default function TagPopover({ mention, at, byId, wearing, sectionTitle, onOpen, onWear, onAlways, onChangeTag, onUntag, onClose }) {
  const ref = useRef(null);
  useEffect(() => {
    const esc = (e) => e.key === 'Escape' && onClose();
    const outside = (e) => !ref.current?.contains(e.target) && onClose();
    document.addEventListener('keydown', esc);
    document.addEventListener('mousedown', outside);
    return () => {
      document.removeEventListener('keydown', esc);
      document.removeEventListener('mousedown', outside);
    };
  }, [onClose]);

  const width = 340;
  const style = { left: Math.max(12, Math.min(at.x - 30, window.innerWidth - width - 12)), top: at.y + 18, width };
  if (at.y > window.innerHeight * 0.6) Object.assign(style, { top: 'auto', bottom: window.innerHeight - at.y + 14 });

  return (
    <div className="tag-pop" ref={ref} style={style} role="dialog" aria-label={`Tag: ${mention.term}`}>
      <div className="tag-pop-head">
        <strong>“{mention.term}”</strong>
        <button className="icon-btn small" title="Close" onClick={onClose}>×</button>
      </div>
      {mention.entryIds.map((id) => {
        const e = byId.get(id);
        if (!e) return null;
        const label = e.groupLabel || 'Outfit';
        const now = wearing.get(id);
        const canWear = e.groups.length > 0 && !mention.groupId && mention.entryIds.length === 1;
        return (
          <div key={id} className="tag-pop-card">
            <div className="row">
              {e.cover ? <img className="tag-pop-cover" src={imgUrl(e.cover)} alt="" /> : <span className="tag-pop-icon">{e.icon}</span>}
              <span className="grow">
                <strong>{e.name}</strong>
                {mention.groupId && <span className="meta"> · {e.groups.find((g) => g.id === mention.groupId)?.name}</span>}
              </span>
              <button className="btn btn-small" onClick={() => onOpen(id)}>Open card</button>
            </div>
            {mention.entryIds.length > 1 && <button className="btn btn-small btn-primary" onClick={() => onAlways(id)}>Always this one</button>}
            {canWear && (
              <div className="tag-pop-wear">
                <div className="meta">{label} from here on:</div>
                <div className="wear-chips">
                  {e.groups.map((g) => (
                    <button key={g.id} className={`wear-chip ${now?.groupId === g.id ? 'active' : ''}`} onClick={() => onWear(id, g.id)}>
                      {g.cover ? <img src={imgUrl(g.cover)} alt="" /> : <span>👗</span>} {g.name}
                    </button>
                  ))}
                  <button className={`wear-chip ${now && now.groupId === null ? 'active' : ''}`} onClick={() => onWear(id, 'none')}>Nothing in particular</button>
                </div>
                <div className="meta small-text">
                  {!now && `Choose one and it carries on through the following sections until you change it.`}
                  {now && now.here && `Set in this section; carries on until a later section changes it.`}
                  {now && !now.here && `Carried on from “${sectionTitle(now.fromId)}”.`}
                  {now?.here && (
                    <button className="link-like" onClick={() => onWear(id, 'inherit')}> Undo here</button>
                  )}
                </div>
              </div>
            )}
          </div>
        );
      })}
      <div className="row tag-pop-foot">
        <button className="btn btn-small" onClick={onChangeTag}>🏷 Change tag</button>
        <button className="btn btn-small btn-ghost" onClick={onUntag}>Don’t tag this word</button>
      </div>
    </div>
  );
}
