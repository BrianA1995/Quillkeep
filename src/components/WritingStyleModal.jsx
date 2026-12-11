import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { Modal, useDialogs } from './Dialogs.jsx';

const DETAILS = [
  ['spare', 'Spare', 'Plain words, short sentences, one adjective at most. “The yellow flower swayed in the wind.”'],
  ['balanced', 'Balanced', 'Plain prose with an occasional vivid image.'],
  ['rich', 'Rich', 'Fuller description and imagery. “The yellow flower swayed in the wind, bright as butter against the grey stone.”'],
];

// How this story should sound: saved with the story and sent with everything the AI writes.
export default function WritingStyleModal({ projectId, onClose }) {
  const dialogs = useDialogs();
  const [style, setStyle] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.getStyle(projectId).then(setStyle).catch(dialogs.error);
  }, [projectId, dialogs]);

  const set = (key) => (e) => setStyle({ ...style, [key]: e.target.value });

  async function save() {
    setSaving(true);
    try {
      await api.setStyle(projectId, style);
      dialogs.toast('Writing style saved');
      onClose();
    } catch (err) {
      dialogs.error(err);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      title="✍ Writing style for this story"
      onClose={onClose}
      wide
      footer={
        <>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={!style || saving} onClick={save}>Save</button>
        </>
      }
    >
      {!style ? (
        <p className="muted">Loading…</p>
      ) : (
        <div className="style-form">
          <p className="hint">This is kept with this story only. Whenever the AI writes, it follows it, and it rewrites a passage once if it uses a word you said to avoid.</p>
          <div className="field">
            <span>How much should it describe?</span>
            {DETAILS.map(([key, label, text]) => (
              <label key={key} className="check" style={{ display: 'block', margin: '4px 0' }}>
                <input type="radio" name="detail" checked={style.detail === key} onChange={() => setStyle({ ...style, detail: key })} />
                {' '}<strong>{label}</strong> <span className="meta">{text}</span>
              </label>
            ))}
          </div>
          <label className="field">
            <span>Length of each scene, in words (when the AI writes several scenes at once)</span>
            <input type="number" min={100} max={2000} step={50} value={style.sceneWords || 500} onChange={(e) => setStyle({ ...style, sceneWords: Number(e.target.value) })} />
            <span className="meta">The AI aims for this and anything much longer is cut back to a whole paragraph. Shorter scenes are also much quicker to write.</span>
          </label>
          <label className="field">
            <span>Tone</span>
            <input value={style.tone} maxLength={300} placeholder="e.g. dry and wry, warm, tense, a dark fairy tale" onChange={set('tone')} />
          </label>
          <label className="field">
            <span>Voice, point of view and tense</span>
            <input value={style.voice} maxLength={300} placeholder="e.g. third person, past tense, close on Elara" onChange={set('voice')} />
          </label>
          <label className="field">
            <span>Words and phrases to use</span>
            <input value={style.use} maxLength={800} placeholder="e.g. swayed, hush, a long while, mind you" onChange={set('use')} />
          </label>
          <label className="field">
            <span>Words and phrases never to use</span>
            <input value={style.avoid} maxLength={800} placeholder="e.g. tapestry, ethereal, symphony, sun-kissed" onChange={set('avoid')} />
          </label>
          <label className="field">
            <span>Any other rules</span>
            <textarea rows={2} value={style.rules} maxLength={1000} placeholder="e.g. No similes. Dialogue tags are only “said”. Keep paragraphs under four sentences." onChange={set('rules')} />
          </label>
          <label className="field">
            <span>A sample of how this story should read (optional)</span>
            <textarea rows={5} value={style.sample} maxLength={2500} placeholder="Paste a paragraph or two of your own writing. The AI copies its rhythm and how much it describes, not its content." onChange={set('sample')} />
          </label>
        </div>
      )}
    </Modal>
  );
}
