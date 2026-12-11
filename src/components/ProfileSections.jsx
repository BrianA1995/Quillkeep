import { useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import { useDialogs } from './Dialogs.jsx';
import { AutoField } from './Fields.jsx';
import InfoTip from './InfoTip.jsx';
import { HELP } from '../help.js';
import SectionPromptModal from './SectionPromptModal.jsx';
import { useMenu } from '../useMenu.js';
import { recall, remember } from '../storage.js';

const parseList = (value) => {
  if (!value) return [];
  try {
    const v = JSON.parse(value);
    return Array.isArray(v) ? v : [String(v)];
  } catch {
    return [value];
  }
};

// Dropdown with a "Custom…" escape hatch for values not in the list.
function SelectField({ value, options, onSave }) {
  const [custom, setCustom] = useState(!!value && !options.includes(value));
  useEffect(() => setCustom(!!value && !options.includes(value)), [value, options]);
  if (custom) {
    return (
      <div className="select-custom">
        <AutoField value={value} placeholder="Type your own…" onSave={onSave} />
        <button className="icon-btn" title="Choose from the list" onClick={() => setCustom(false)}>▾</button>
      </div>
    );
  }
  return (
    <select
      value={value || ''}
      className={value ? '' : 'placeholder'}
      onChange={(e) => (e.target.value === '__custom' ? setCustom(true) : onSave(e.target.value))}
    >
      <option value="">— Choose —</option>
      {options.map((o) => (
        <option key={o} value={o}>{o}</option>
      ))}
      <option value="__custom">✎ Custom…</option>
    </select>
  );
}

// Several values: pick from suggestions or type your own.
function MultiField({ value, options, onSave }) {
  const items = parseList(value);
  const [text, setText] = useState('');
  const remaining = options.filter((o) => !items.includes(o));
  const add = (v) => {
    const clean = v.trim();
    if (clean && !items.includes(clean)) onSave([...items, clean]);
    setText('');
  };
  return (
    <div className="multi-field">
      <div className="multi-chips">
        {items.map((t) => (
          <span key={t} className="tag">
            {t}
            <button aria-label={`Remove ${t}`} onClick={() => onSave(items.filter((x) => x !== t))}>×</button>
          </span>
        ))}
        <input
          value={text}
          placeholder={items.length ? 'Add more…' : 'Type and press Enter…'}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if ((e.key === 'Enter' || e.key === ',') && text.trim()) {
              e.preventDefault();
              add(text);
            } else if (e.key === 'Backspace' && !text && items.length) {
              onSave(items.slice(0, -1));
            }
          }}
          onBlur={() => text.trim() && add(text)}
        />
      </div>
      {remaining.length > 0 && (
        <select className="multi-add" value="" onChange={(e) => e.target.value && add(e.target.value)}>
          <option value="">＋ Pick from list…</option>
          {remaining.map((o) => (
            <option key={o} value={o}>{o}</option>
          ))}
        </select>
      )}
    </div>
  );
}

// Dropdown of entries from another category (e.g. Race → Races & Species).
function RefField({ value, field, projectId, onSave, onOpenEntry }) {
  const [options, setOptions] = useState(null);
  useEffect(() => {
    api.refOptions(projectId, field.refCategory).then(setOptions).catch(() => setOptions([]));
  }, [projectId, field.refCategory]);
  const names = useMemo(() => (options || []).map((o) => o.name), [options]);
  if (options === null) return <select disabled><option>Loading…</option></select>;
  const match = options.find((o) => o.name === value);
  return (
    <div className="ref-field">
      <div className="ref-row">
        <SelectField value={value} options={names} onSave={onSave} />
        {match && onOpenEntry && (
          <button className="icon-btn" title={`Open ${value}`} onClick={() => onOpenEntry(match.id)}>↗</button>
        )}
      </div>
      {names.length === 0 && <span className="hint">Nothing to pick yet. Create entries in that category first, or use Custom….</span>}
    </div>
  );
}

function FieldInput({ field, value, onSave, projectId, onOpenEntry }) {
  if (field.type === 'ref') return <RefField value={value} field={field} projectId={projectId} onSave={onSave} onOpenEntry={onOpenEntry} />;
  if (field.type === 'select') return <SelectField value={value} options={field.options || []} onSave={onSave} />;
  if (field.type === 'multi') return <MultiField value={value} options={field.options || []} onSave={onSave} />;
  if (field.type === 'textarea') {
    return <AutoField multiline rows={field.rows || 3} value={value} placeholder={field.placeholder} onSave={onSave} />;
  }
  return <AutoField value={value} placeholder={field.placeholder} onSave={onSave} />;
}

function CustomDetail({ detail, onRename, onSave, onRemove }) {
  return (
    <div className="field field-wide custom-detail">
      <div className="custom-detail-head">
        <AutoField className="custom-label" value={detail.label} maxLength={80} onSave={onRename} />
        <button className="icon-btn small" title="Remove this detail" onClick={onRemove}>✕</button>
      </div>
      <AutoField multiline rows={2} value={detail.value} placeholder="Write anything…" onSave={onSave} />
    </div>
  );
}

const isFilled = (d) => d && d.value && d.value !== '[]';

export default function ProfileSections({ entry, template, projectId, onChanged, onOpenEntry, onFill, onFillAll, canFill }) {
  const dialogs = useDialogs();
  const storageKey = `profile-open-${entry.template_kind}`;
  const [open, setOpen] = useState(() => {
    const saved = recall(storageKey, null);
    return new Set(Array.isArray(saved) ? saved : ['overview']);
  });
  const [menu, setMenu] = useMenu(); // right-click menu: { x, y, section }
  const [promptFor, setPromptFor] = useState(null);
  const fillTip = canFill
    ? 'The AI suggests details, from the card’s pictures or from what is already written. Nothing is saved until you approve it.'
    : 'Set Story cards to “Can see and edit” in Preferences → AI to use this.';

  useEffect(() => {
    remember(storageKey, [...open]);
  }, [open, storageKey]);

  const run = async (fn) => {
    try {
      await fn();
    } catch (err) {
      dialogs.error(err);
    } finally {
      onChanged();
    }
  };

  // Build the full list of sections: template + custom + leftovers from a previous category.
  const sections = useMemo(() => {
    const byKey = {};
    for (const d of entry.details) (byKey[d.section_key] ||= []).push(d);
    const list = template.sections.map((s) => {
      const rows = byKey[s.key] || [];
      const known = new Set(s.fields.map((f) => f.key));
      return {
        key: s.key,
        title: s.title,
        icon: s.icon,
        hint: s.hint,
        fields: s.fields.map((f) => ({ field: f, detail: rows.find((r) => r.field_key === f.key) })),
        customs: rows.filter((r) => r.field_key.startsWith('custom-')),
        orphans: rows.filter((r) => !r.field_key.startsWith('custom-') && !known.has(r.field_key)),
      };
    });
    for (const s of entry.sections) {
      list.push({ key: s.id, title: s.title, icon: '🔖', custom: true, sectionId: s.id, fields: [], customs: byKey[s.id] || [], orphans: [] });
    }
    const knownKeys = new Set(list.map((s) => s.key));
    const leftovers = entry.details.filter((d) => !knownKeys.has(d.section_key));
    if (leftovers.length) {
      list.push({
        key: '__other',
        title: 'Other details',
        icon: '🗃️',
        hint: 'Details kept from this entry’s previous category.',
        fields: [],
        customs: [],
        orphans: leftovers,
      });
    }
    return list.map((s) => {
      const total = s.fields.length + s.customs.length + s.orphans.length;
      const filled =
        s.fields.filter((f) => isFilled(f.detail)).length + s.customs.filter(isFilled).length + s.orphans.filter(isFilled).length;
      return { ...s, total, filled };
    });
  }, [entry.details, entry.sections, template]);

  const toggle = (key) => {
    const next = new Set(open);
    next.has(key) ? next.delete(key) : next.add(key);
    setOpen(next);
  };

  async function addDetail(section) {
    const values = await dialogs.form({
      title: `Add a detail to “${section.title}”`,
      okLabel: 'Add',
      fields: [
        { name: 'label', label: 'Detail name', required: true, placeholder: 'e.g. Favorite food, Recurring dream, Scent' },
        { name: 'value', label: 'Value (optional)', type: 'textarea' },
      ],
    });
    if (!values) return;
    run(async () => {
      const d = await api.addCustomDetail(entry.id, section.key, values.label);
      if (values.value.trim()) await api.setDetail(entry.id, section.key, d.field_key, values.value);
    });
  }

  async function addSection() {
    const values = await dialogs.form({
      title: 'Add a section',
      okLabel: 'Add Section',
      message: 'Create your own section for anything the template doesn’t cover.',
      fields: [{ name: 'title', label: 'Section name', required: true, placeholder: 'e.g. Magic, Romance, Cybernetics, Diet' }],
    });
    if (!values) return;
    run(async () => {
      const s = await api.addSection(entry.id, values.title);
      setOpen((cur) => new Set([...cur, s.id]));
    });
  }

  async function removeSection(section) {
    const ok = await dialogs.confirm({
      title: 'Remove Section',
      danger: true,
      okLabel: 'Remove',
      message: `Remove the section “${section.title}” and everything written in it?`,
    });
    if (ok) run(() => api.removeSection(section.sectionId));
  }

  async function removeDetail(detail) {
    if (detail.value) {
      const ok = await dialogs.confirm({
        title: 'Remove Detail',
        danger: true,
        okLabel: 'Remove',
        message: `Remove “${detail.label || detail.field_key}” and its text?`,
      });
      if (!ok) return;
    }
    run(() => api.removeDetail(detail.id));
  }

  const totalFilled = sections.reduce((n, s) => n + s.filled, 0);

  return (
    <div className="profile">
      <div className="profile-head">
        <h3>
          Profile <InfoTip text={HELP.profile} />
          <span className="meta"> · {totalFilled} detail{totalFilled === 1 ? '' : 's'} written</span>
        </h3>
        <div className="row wrap">
          {onFill && (
            <button className="btn btn-small btn-primary" disabled={!canFill} title={fillTip} onClick={() => onFill()}>✨ Fill with AI</button>
          )}
          {onFillAll && (
            <button
              className="btn btn-small btn-primary"
              disabled={!canFill}
              title="Sends each section to the AI one at a time, then shows everything it came back with for you to approve."
              onClick={() => onFillAll(sections.filter((s) => s.key !== '__other' && !s.custom && s.fields.length).map((s) => ({ key: s.key, title: s.title })))}
            >
              ✨ Fill all sections
            </button>
          )}
          <button className="btn btn-small" onClick={() => setOpen(new Set(open.size ? [] : sections.map((s) => s.key)))}>
            {open.size ? 'Collapse all' : 'Expand all'}
          </button>
          <button className="btn btn-small" title={HELP.addSection} onClick={addSection}>＋ Section</button>
        </div>
      </div>

      {sections.map((s) => {
        const isOpen = open.has(s.key);
        return (
          <div key={s.key} className={`bucket ${isOpen ? 'open' : ''}`}>
            <div
              className="bucket-head"
              onClick={() => toggle(s.key)}
              onContextMenu={(e) => {
                if (!onFill || s.custom || s.key === '__other') return;
                e.preventDefault();
                setMenu({ x: e.clientX, y: e.clientY, section: s });
              }}
            >
              <span className="chevron">{isOpen ? '▾' : '▸'}</span>
              <span className="bucket-icon">{s.icon}</span>
              {s.custom && isOpen ? (
                <span onClick={(e) => e.stopPropagation()} className="grow">
                  <AutoField className="bucket-title-input" value={s.title} maxLength={60} onSave={(t) => run(() => api.renameSection(s.sectionId, t))} />
                </span>
              ) : (
                <span className={`bucket-title grow ${s.filled ? '' : 'empty'}`}>{s.title}</span>
              )}
              <span className="meta">{s.filled}/{s.total}</span>
              {s.custom && (
                <button className="icon-btn small" title="Remove section" onClick={(e) => { e.stopPropagation(); removeSection(s); }}>🗑</button>
              )}
            </div>
            {isOpen && (
              <div className="bucket-body">
                {s.hint && <p className="hint">{s.hint}</p>}
                <div className="bucket-grid">
                  {s.fields.map(({ field, detail }) => (
                    <div key={field.key} className={`field ${field.type === 'textarea' || field.type === 'multi' ? 'field-wide' : ''}`}>
                      <span>
                        {field.label}
                        {field.help && <InfoTip text={field.help} />}
                      </span>
                      <FieldInput
                        field={field}
                        value={detail?.value || ''}
                        projectId={projectId}
                        onOpenEntry={onOpenEntry}
                        onSave={(v) => run(() => api.setDetail(entry.id, s.key, field.key, v))}
                      />
                    </div>
                  ))}
                  {s.orphans.map((d) => (
                    <div key={d.id} className="field field-wide custom-detail">
                      <div className="custom-detail-head">
                        <span className="custom-label-static">
                          {d.label ||
                            (template.archived || []).find((a) => a.section === d.section_key && a.key === d.field_key)?.label ||
                            d.field_key.replace(/_/g, ' ')}
                        </span>
                        <button className="icon-btn small" title="Remove this detail" onClick={() => removeDetail(d)}>✕</button>
                      </div>
                      <AutoField multiline rows={2} value={d.value} onSave={(v) => run(() => api.setDetail(entry.id, d.section_key, d.field_key, v))} />
                    </div>
                  ))}
                  {s.customs.map((d) => (
                    <CustomDetail
                      key={d.id}
                      detail={d}
                      onRename={(label) => run(() => api.renameDetail(d.id, label))}
                      onSave={(v) => run(() => api.setDetail(entry.id, s.key, d.field_key, v))}
                      onRemove={() => removeDetail(d)}
                    />
                  ))}
                </div>
                {s.key !== '__other' && (
                  <div className="row wrap">
                    {onFill && (
                      <button className="btn btn-small" disabled={!canFill} title={fillTip} onClick={() => onFill({ section: s.key, title: s.title })}>
                        ✨ Fill this section
                      </button>
                    )}
                    {onFill && !s.custom && (
                      <button className="btn btn-small" title="Change the message the AI gets for this section (or right-click the section title)" onClick={() => setPromptFor(s)}>✎ AI prompt</button>
                    )}
                    <button className="btn btn-small add-detail" onClick={() => addDetail(s)}>＋ Add a detail</button>
                    <InfoTip text={HELP.addDetail} />
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}

      {menu && (
        <div className="context-menu" style={{ left: menu.x, top: menu.y }} onClick={(e) => e.stopPropagation()}>
          <button onClick={() => { setPromptFor(menu.section); setMenu(null); }}>✎ Edit AI prompt…</button>
          <button disabled={!canFill} onClick={() => { onFill({ section: menu.section.key, title: menu.section.title }); setMenu(null); }}>✨ Fill this section</button>
        </div>
      )}
      {promptFor && <SectionPromptModal entryId={entry.id} section={promptFor.key} title={promptFor.title} onClose={() => setPromptFor(null)} />}
    </div>
  );
}
