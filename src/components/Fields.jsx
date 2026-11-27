import { useEffect, useState } from 'react';

// Text field that keeps its own draft and saves when focus leaves.
export function AutoField({ value, onSave, multiline, rows = 4, placeholder, className = '', maxLength }) {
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
  };
  if (multiline) return <textarea rows={rows} {...props} />;
  return (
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
