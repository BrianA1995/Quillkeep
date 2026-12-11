import { createContext, useContext, useEffect, useState } from 'react';
import { useMenu } from '../useMenu.js';

// Text field that keeps its own draft and saves when focus leaves.
// A card provides this so that highlighting text in any of its fields and right-clicking
// can link the card to another one: (word) => void.
export const TagWordContext = createContext(null);

export function AutoField({ value, onSave, multiline, rows = 4, placeholder, className = '', maxLength }) {
  const tagWord = useContext(TagWordContext);
  const [menu, setMenu] = useMenu(); // { x, y, word }
  const [draft, setDraft] = useState(value || '');
  useEffect(() => setDraft(value || ''), [value]);
  const commit = () => {
    if (draft !== (value || '')) onSave(draft);
  };
  const props = {
    value: draft,
    placeholder,
    className,
    maxLength,
    onChange: (e) => setDraft(e.target.value),
    onBlur: commit,
    onContextMenu: tagWord
      ? (e) => {
          const word = draft.slice(e.target.selectionStart, e.target.selectionEnd).trim();
          if (!word || word.length > 80) return;
          e.preventDefault();
          setMenu({ x: e.clientX, y: e.clientY, word });
        }
      : undefined,
  };
  const menuView = menu && (
    <div className="context-menu" style={{ left: menu.x, top: menu.y }} onClick={(e) => e.stopPropagation()}>
      <button onClick={() => { tagWord(menu.word); setMenu(null); }}>🏷 Link “{menu.word.length > 30 ? `${menu.word.slice(0, 30)}…` : menu.word}” to a card…</button>
    </div>
  );
  if (multiline) return <><textarea rows={rows} {...props} />{menuView}</>;
  return (
    <>
    <input
      {...props}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') {
          setDraft(value || '');
          setTimeout(() => e.target.blur());
        }
      }}
    />
    {menuView}
    </>
  );
}

export function TagInput({ tags, onChange }) {
  const [text, setText] = useState('');
  const add = (raw) => {
    const parts = raw.split(',').map((t) => t.trim()).filter(Boolean);
    const next = [...new Set([...tags, ...parts])];
    if (next.length !== tags.length) onChange(next);
    setText('');
  };
  return (
    <div className="tag-input">
      {tags.map((t) => (
        <span key={t} className="tag">
          {t}
          <button aria-label={`Remove ${t}`} onClick={() => onChange(tags.filter((x) => x !== t))}>×</button>
        </span>
      ))}
      <input
        value={text}
        placeholder={tags.length ? '' : 'Add tags (press Enter)…'}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if ((e.key === 'Enter' || e.key === ',') && text.trim()) {
            e.preventDefault();
            add(text);
          } else if (e.key === 'Backspace' && !text && tags.length) {
            onChange(tags.slice(0, -1));
          }
        }}
        onBlur={() => text.trim() && add(text)}
      />
    </div>
  );
}
