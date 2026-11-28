import { useState } from 'react';
import { api } from '../api.js';
import { Modal, useDialogs } from './Dialogs.jsx';

// Choose what to export and how it should look, then save a Word document.
// The choices are remembered on this computer.
const SAVED = 'story-export-options';
const DEFAULTS = { scope: 'story', titles: true, actPageBreaks: true, font: 'Georgia', spacing: 'onehalf', firstLineIndent: true };

export default function ExportStoryModal({ projectId, nodes, currentId, projectName, onClose }) {
  const dialogs = useDialogs();
  const [busy, setBusy] = useState(false);
  const [opts, setOpts] = useState(() => {
    try {
      return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(SAVED) || '{}') };
    } catch {
      return DEFAULTS;
    }
  });
  const set = (k, v) => setOpts((o) => ({ ...o, [k]: v }));

  const byId = new Map(nodes.map((n) => [n.id, n]));
  const current = byId.get(currentId);
  let story = current;
  while (story?.parent_id) story = byId.get(story.parent_id);
  const roots = nodes.filter((n) => !n.parent_id).sort((a, b) => a.sort_order - b.sort_order);

  // The whole project (every card and the story) as one JSON file for AI tools.
  async function saveJson() {
    try {
      const json = await api.projectJson(projectId);
      const url = URL.createObjectURL(new Blob([JSON.stringify(json, null, 2)], { type: 'application/json' }));
      const a = Object.assign(document.createElement('a'), { href: url, download: `${projectName.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Project'}.json` });
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (err) {
      dialogs.error(err);
    }
  }

  async function save() {
    try {
      localStorage.setItem(SAVED, JSON.stringify(opts));
    } catch {
      /* convenience only */
    }
    const plan =
      opts.scope === 'section' ? { ids: [current.id], name: current.title }
      : opts.scope === 'all' ? { ids: roots.map((r) => r.id), name: projectName }
      : { ids: [story.id], name: story.title };
    setBusy(true);
    try {
      const { exportStory } = await import('../exportDocx.js'); // loaded only when needed
      await exportStory({ nodes, rootIds: plan.ids, fileName: plan.name, options: { ...opts, title: plan.name } });
      onClose();
    } catch (err) {
      dialogs.error(err);
    } finally {
      setBusy(false);
    }
  }

  const check = (key, label) => (
    <label className="row">
      <input type="checkbox" style={{ width: 'auto' }} checked={!!opts[key]} onChange={(e) => set(key, e.target.checked)} />
      <span>{label}</span>
    </label>
  );

  return (
    <Modal
      title="Export to Word"
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={saveJson} title="Every card and the whole story in one file that AI tools can read">{'{ }'} Project as JSON</button>
          <span className="grow" />
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : '⬇ Save .docx'}</button>
        </>
      }
    >
      <div className="prefs">
        <section>
          <h3>What to export</h3>
          <label className="row">
            <input type="radio" style={{ width: 'auto' }} checked={opts.scope === 'story'} onChange={() => set('scope', 'story')} />
            <span>The whole story: <strong>{story?.title}</strong></span>
          </label>
          {current && current.id !== story?.id && (
            <label className="row">
              <input type="radio" style={{ width: 'auto' }} checked={opts.scope === 'section'} onChange={() => set('scope', 'section')} />
              <span>Only <strong>{current.title}</strong> and everything inside it</span>
            </label>
          )}
          {roots.length > 1 && (
            <label className="row">
              <input type="radio" style={{ width: 'auto' }} checked={opts.scope === 'all'} onChange={() => set('scope', 'all')} />
              <span>All {roots.length} stories in this project</span>
            </label>
          )}
        </section>
        <section>
          <h3>Layout</h3>
          {check('titles', 'Act, chapter and scene names as headings')}
          {check('actPageBreaks', 'Start each act on a new page')}
          {check('firstLineIndent', 'Indent the first line of each paragraph (book style)')}
          <label className="field">
            <span>Font</span>
            <select value={opts.font} onChange={(e) => set('font', e.target.value)}>
              {['Georgia', 'Times New Roman', 'Garamond', 'Book Antiqua', 'Calibri', 'Arial'].map((f) => <option key={f}>{f}</option>)}
            </select>
          </label>
          <label className="field">
            <span>Line spacing</span>
            <select value={opts.spacing} onChange={(e) => set('spacing', e.target.value)}>
              <option value="single">Single</option>
              <option value="onehalf">1.5 lines</option>
              <option value="double">Double (manuscript)</option>
            </select>
          </label>
        </section>
        <p className="meta">Bold, italics, underlining, lists, quotes, alignment and tabs are kept. Opens in Word, Google Docs and LibreOffice.</p>
      </div>
    </Modal>
  );
}
