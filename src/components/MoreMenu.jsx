import { useMenu } from '../useMenu.js';

// A "⋯ More" button that opens a short list of the less-used actions, so a header shows only what
// is used all the time. items: [{ label, onClick, title, danger, hidden }]; a falsy item is skipped.
export default function MoreMenu({ items, label = '⋯ More' }) {
  const [menu, setMenu] = useMenu();
  const shown = items.filter(Boolean).filter((i) => !i.hidden);
  if (!shown.length) return null;
  return (
    <>
      <button
        className="btn"
        aria-haspopup="menu"
        aria-expanded={!!menu}
        onClick={(e) => {
          e.stopPropagation(); // the window's own click handler would close the menu again at once
          if (menu) return setMenu(null);
          const r = e.currentTarget.getBoundingClientRect();
          setMenu({ x: Math.max(8, Math.min(r.left, window.innerWidth - 230)), y: r.bottom + 4 });
        }}
      >
        {label}
      </button>
      {menu && (
        <div className="context-menu" role="menu" style={{ left: menu.x, top: menu.y }} onClick={(e) => e.stopPropagation()}>
          {shown.map((item) => (
            <button
              key={item.label}
              role="menuitem"
              title={item.title}
              className={item.danger ? 'danger' : undefined}
              onClick={() => {
                setMenu(null);
                item.onClick();
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </>
  );
}
