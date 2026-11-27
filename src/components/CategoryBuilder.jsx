import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { Modal, useDialogs } from './Dialogs.jsx';
import InfoTip from './InfoTip.jsx';

export const ICONS = ['📁', '⚡', '⚔️', '🐉', '🛡️', '🚀', '🏛️', '🧪', '🎭', '🗺️', '🌿', '🐾', '🔮', '👑', '🎵', '🏴', '🧝', '👽', '🤖',
  '🌙', '☀️', '🔥', '💧', '🌲', '🏔️', '🍷', '💎', '📚', '⚓', '🕯️', '🗡️', '🧿', '🪐', '🦄', '👻', '🧛', '🏹', '🪄', '⚙️', '🔹'];

const TYPES = [
  { value: 'text', label: 'Short text', hint: 'One line, e.g. a name or age' },
  { value: 'textarea', label: 'Long text', hint: 'Paragraphs, e.g. a backstory' },
  { value: 'select', label: 'Dropdown (pick one)', hint: 'Choose one option from your list' },
  { value: 'multi', label: 'Multi-pick (chips)', hint: 'Pick several, e.g. traits' },
  { value: 'ref', label: 'Pick from a category', hint: 'Dropdown of entries in another category, e.g. Races' },
];

// Common fields that can be added with one click.
const QUICK_FIELDS = [
  { label: 'First name', type: 'text' },
  { label: 'Last name', type: 'text' },
  { label: 'Nickname', type: 'text' },
  { label: 'Title / rank', type: 'text' },
  { label: 'Age', type: 'text' },
  { label: 'Gender', type: 'select', options: 'Female, Male, Non-binary, Unknown' },
  { label: 'Race / species', type: 'ref', refCategory: 'cat-races' },
  { label: 'Home / location', type: 'ref', refCategory: 'cat-world' },
  { label: 'Faction', type: 'ref', refCategory: 'cat-factions' },
  { label: 'Appearance', type: 'textarea' },
  { label: 'Personality', type: 'textarea' },
  { label: 'Traits', type: 'multi', options: 'Brave, Kind, Cunning, Proud, Loyal, Cruel, Wise' },
  { label: 'Backstory', type: 'textarea' },
  { label: 'Abilities', type: 'textarea' },
  { label: 'Weaknesses', type: 'textarea' },
  { label: 'Goals', type: 'textarea' },
  { label: 'Description', type: 'textarea' },
  { label: 'Notes', type: 'textarea' },
];

let uid = 0;
const nid = () => `n${++uid}`;

function toDraft(template) {
  return {
    sections: template.sections.map((s) => ({
      _id: nid(),
      key: s.key,
      title: s.title,
      icon: s.icon || '🔹',
      fields: s.fields.map((f) => ({
        _id: nid(),
        key: f.key,
        label: f.label,
        type: f.type,
        options: (f.options || []).join(', '),
        refCategory: f.refCategory || '',
        help: f.help || '',
        rows: f.rows,
      })),
    })),
    groups: template.groups,
  };
}

const BLANK = {
  sections: [
    { title: 'Overview', icon: '📖', fields: [{ label: 'Description', type: 'textarea' }] },
  ],
  groups: null,
};

export default function CategoryBuilder({ category, projectId, onClose, onSaved }) {
  const dialogs = useDialogs();
  const isNew = !category;
  const [templates, setTemplates] = useState(null);
  const [refCats, setRefCats] = useState([]);
  const [name, setName] = useState(category?.name || '');
  const [icon, setIcon] = useState(category?.icon || '📁');
  const [description, setDescription] = useState(category?.description || '');
  const [scope, setScope] = useState(projectId ? 'project' : 'shared');
  const [startFrom, setStartFrom] = useState('blank');
  const [sections, setSections] = useState([]);
  const [groupsOn, setGroupsOn] = useState(false);
  const [groupSingular, setGroupSingular] = useState('');
  const [groupPlural, setGroupPlural] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const t = await api.templates();
        setTemplates(t);
        setRefCats(await api.listCategories(projectId, { includeHidden: true }));
        const base = category ? category.template || t.templates.custom : BLANK;
        load(base);
      } catch (err) {
        dialogs.error(err);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function load(template) {
    const d = toDraft(template);
    setSections(d.sections);
    setGroupsOn(!!d.groups);
    setGroupSingular(d.groups?.singular || '');
    setGroupPlural(d.groups?.plural || '');
  }

  function chooseStart(value) {
    setStartFrom(value);
    if (value === 'blank') load(BLANK);
    else {
      // copy a built-in layout but give it fresh keys so it is independent
      const copy = JSON.parse(JSON.stringify(templates.templates[value]));
      load(copy);
    }
  }

  const updateSection = (id, patch) => setSections((ss) => ss.map((s) => (s._id === id ? { ...s, ...patch } : s)));
  const updateField = (sid, fid, patch) =>
    setSections((ss) => ss.map((s) => (s._id === sid ? { ...s, fields: s.fields.map((f) => (f._id === fid ? { ...f, ...patch } : f)) } : s)));
  const move = (list, index, delta) => {
    const next = [...list];
    const t = index + delta;
    if (t < 0 || t >= next.length) return list;
    [next[index], next[t]] = [next[t], next[index]];
    return next;
  };
  const addField = (sid, field = { label: '', type: 'text' }) =>
    setSections((ss) =>
      ss.map((s) =>
        s._id === sid
          ? { ...s, fields: [...s.fields, { _id: nid(), options: '', refCategory: '', help: '', ...field }] }
          : s
      )
    );

  async function save() {
    if (!name.trim()) {
      dialogs.toast('Give the category a name', 'error');
      return;
    }
    const template = {
      sections: sections.map((s) => ({
        key: s.key,
        title: s.title,
        icon: s.icon,
        fields: s.fields.map((f) => ({
          key: f.key,
          label: f.label,
          type: f.type,
          options: f.options,
          refCategory: f.refCategory,
          help: f.help,
          rows: f.rows,
        })),
      })),
      groups: groupsOn ? { singular: groupSingular || 'Image set', plural: groupPlural } : null,
    };
    setSaving(true);
    try {
      const saved = isNew
        ? await api.createCategory({ projectId: scope === 'project' ? projectId : null, name, icon, description, template })
        : await api.updateCategory(category.id, { name, icon, description, template });
      onSaved(saved);
    } catch (err) {
      dialogs.error(err);
    } finally {
      setSaving(false);
    }
  }

  const fieldCount = sections.reduce((n, s) => n + s.fields.length, 0);

  return (
    <Modal
      title={isNew ? 'Build a Custom Category' : `Edit “${category.name}”`}
      className="modal-xl"
      onClose={onClose}
      footer={
        <>
          <span className="muted grow">
            {sections.length} section{sections.length === 1 ? '' : 's'} · {fieldCount} field{fieldCount === 1 ? '' : 's'}
          </span>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={saving || !templates} onClick={save}>
            {isNew ? 'Create Category' : 'Save Changes'}
          </button>
        </>
      }
    >
      {!templates ? (
        <p className="muted">Loading…</p>
      ) : (
        <div className="builder">
          <div className="builder-top">
            <label className="field">
              <span>Icon</span>
              <select value={icon} onChange={(e) => setIcon(e.target.value)} className="icon-select">
                {[...new Set([icon, ...ICONS])].map((i) => (
                  <option key={i} value={i}>{i}</option>
                ))}
              </select>
            </label>
            <label className="field grow">
              <span>Category name</span>
              <input value={name} autoFocus placeholder="e.g. Gods, Planets, Spells, Ships" onChange={(e) => setName(e.target.value)} />
            </label>
            {isNew && projectId && (
              <label className="field">
                <span>
                  Available in
                  <InfoTip text="“This project only” keeps it out of other projects. “All projects” also makes it available in the Global Library." />
                </span>
                <select value={scope} onChange={(e) => setScope(e.target.value)}>
                  <option value="project">This project only</option>
                  <option value="shared">All projects & Global Library</option>
                </select>
              </label>
            )}
            {isNew && (
              <label className="field">
                <span>
                  Start from
                  <InfoTip text="Begin with a blank layout, or copy a built-in category’s sections and fields and adjust them." />
                </span>
                <select value={startFrom} onChange={(e) => chooseStart(e.target.value)}>
                  <option value="blank">Blank</option>
                  {templates.builtins.map((b) => (
                    <option key={b.kind} value={b.kind}>Copy of {b.name}</option>
                  ))}
                </select>
              </label>
            )}
          </div>
          <label className="field">
            <span>What goes in this category? (optional)</span>
            <input value={description} placeholder="e.g. The deities of the old pantheon" onChange={(e) => setDescription(e.target.value)} />
          </label>

          <div className="builder-help">
            Build the profile layout every entry in this category will have. <strong>Sections</strong> are the collapsible buckets,
            and <strong>fields</strong> are the things you fill in. Renaming a field later keeps what you already wrote.
          </div>

          {sections.map((s, si) => (
            <div key={s._id} className="builder-section">
              <div className="builder-section-head">
                <select className="icon-select" value={s.icon} onChange={(e) => updateSection(s._id, { icon: e.target.value })}>
                  {[...new Set([s.icon, ...ICONS])].map((i) => (
                    <option key={i} value={i}>{i}</option>
                  ))}
                </select>
                <input className="grow section-title-input" value={s.title} placeholder="Section name, e.g. Identity" onChange={(e) => updateSection(s._id, { title: e.target.value })} />
                <button className="icon-btn" title="Move section up" disabled={si === 0} onClick={() => setSections((ss) => move(ss, si, -1))}>▲</button>
                <button className="icon-btn" title="Move section down" disabled={si === sections.length - 1} onClick={() => setSections((ss) => move(ss, si, 1))}>▼</button>
                <button className="icon-btn" title="Remove section" onClick={() => setSections((ss) => ss.filter((x) => x._id !== s._id))}>🗑</button>
              </div>

              {s.fields.length === 0 && <p className="hint">No fields yet. Add one below.</p>}
              {s.fields.map((f, fi) => (
                <div key={f._id} className="builder-field">
                  <div className="builder-field-row">
                    <div className="order-btns">
                      <button className="icon-btn small" disabled={fi === 0} onClick={() => updateSection(s._id, { fields: move(s.fields, fi, -1) })}>▲</button>
                      <button className="icon-btn small" disabled={fi === s.fields.length - 1} onClick={() => updateSection(s._id, { fields: move(s.fields, fi, 1) })}>▼</button>
                    </div>
                    <input className="grow" value={f.label} placeholder="Field name, e.g. First name" onChange={(e) => updateField(s._id, f._id, { label: e.target.value })} />
                    <select value={f.type} onChange={(e) => updateField(s._id, f._id, { type: e.target.value })} title={TYPES.find((t) => t.value === f.type)?.hint}>
                      {TYPES.map((t) => (
                        <option key={t.value} value={t.value}>{t.label}</option>
                      ))}
                    </select>
                    <button className="icon-btn" title="Remove field" onClick={() => updateSection(s._id, { fields: s.fields.filter((x) => x._id !== f._id) })}>✕</button>
                  </div>
                  <div className="builder-field-extra">
                    {(f.type === 'select' || f.type === 'multi') && (
                      <input
                        className="grow"
                        value={f.options}
                        placeholder={f.type === 'select' ? 'Options, separated by commas: Low, Medium, High' : 'Suggestions, separated by commas (you can still type others)'}
                        onChange={(e) => updateField(s._id, f._id, { options: e.target.value })}
                      />
                    )}
                    {f.type === 'ref' && (
                      <select className="grow" value={f.refCategory} onChange={(e) => updateField(s._id, f._id, { refCategory: e.target.value })}>
                        <option value="">— Pick entries from which category? —</option>
                        {refCats.map((c) => (
                          <option key={c.id} value={c.id}>{c.icon} {c.name}</option>
                        ))}
                      </select>
                    )}
                    <input
                      className="grow help-input"
                      value={f.help}
                      placeholder="ⓘ Help text (optional): explains this field"
                      onChange={(e) => updateField(s._id, f._id, { help: e.target.value })}
                    />
                  </div>
                </div>
              ))}

              <div className="row wrap">
                <button className="btn btn-small" onClick={() => addField(s._id)}>＋ Add field</button>
                <select
                  className="quick-add"
                  value=""
                  onChange={(e) => {
                    const q = QUICK_FIELDS[Number(e.target.value)];
                    if (q) addField(s._id, { ...q });
                  }}
                >
                  <option value="">⚡ Quick add a common field…</option>
                  {QUICK_FIELDS.map((q, i) => (
                    <option key={q.label} value={i}>{q.label}</option>
                  ))}
                </select>
              </div>
            </div>
          ))}

          <button
            className="btn add-section-btn"
            onClick={() => setSections((ss) => [...ss, { _id: nid(), title: '', icon: '🔹', fields: [{ _id: nid(), label: '', type: 'text', options: '', refCategory: '', help: '' }] }])}
          >
            ＋ Add section
          </button>

          <div className="builder-section">
            <label className="row">
              <input type="checkbox" checked={groupsOn} onChange={(e) => setGroupsOn(e.target.checked)} style={{ width: 'auto' }} />
              <strong>Image sets</strong>
              <InfoTip text="Lets entries keep separate named sets of images, like Outfits for characters. Name them whatever fits, e.g. “Avatar / Avatars” or “Form / Forms”." />
            </label>
            {groupsOn && (
              <div className="row">
                <label className="field grow">
                  <span>One is called</span>
                  <input value={groupSingular} placeholder="e.g. Outfit, Form, Avatar" onChange={(e) => setGroupSingular(e.target.value)} />
                </label>
                <label className="field grow">
                  <span>Several are called</span>
                  <input value={groupPlural} placeholder="e.g. Outfits, Forms, Avatars" onChange={(e) => setGroupPlural(e.target.value)} />
                </label>
              </div>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
