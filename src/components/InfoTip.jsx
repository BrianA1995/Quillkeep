import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

// A small ⓘ icon that explains a feature on hover or click. The bubble is
// rendered at the document root so it is never clipped by panels.
export default function InfoTip({ text, title }) {
  const ref = useRef(null);
  const bubbleRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [pos, setPos] = useState({ top: 0, left: 0 });

  useLayoutEffect(() => {
    if (!open || !ref.current || !bubbleRef.current) return;
    const r = ref.current.getBoundingClientRect();
    const b = bubbleRef.current.getBoundingClientRect();
    let left = r.left + r.width / 2 - b.width / 2;
    left = Math.max(8, Math.min(left, window.innerWidth - b.width - 8));
    let top = r.top - b.height - 8;
    if (top < 8) top = r.bottom + 8;
    setPos({ top, left });
  }, [open, text]);

  const show = open || pinned;

  return (
    <>
      <span
        ref={ref}
        className={`info-tip ${show ? 'active' : ''}`}
        tabIndex={0}
        role="button"
        aria-label={`About: ${title || text}`}
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => !pinned && setOpen(false)}
        onFocus={() => setOpen(true)}
        onBlur={() => {
          setOpen(false);
          setPinned(false);
        }}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setPinned((p) => !p);
          setOpen(true);
        }}
      >
        ⓘ
      </span>
      {show &&
        createPortal(
          <div ref={bubbleRef} className="info-bubble" role="tooltip" style={{ top: pos.top, left: pos.left }}>
            {title && <strong>{title}</strong>}
            <span>{text}</span>
          </div>,
          document.body
        )}
    </>
  );
}
