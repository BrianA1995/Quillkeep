import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { Modal, useDialogs } from './Dialogs.jsx';

// The message the AI gets when it fills in one section. Kept for every card of this category.
export default function SectionPromptModal({ entryId, section, title, onClose }) {
  const dialogs = useDialogs();
  const [info, setInfo] = useState(null);
  const [prompt, setPrompt] = useState('');
  const [usePictures, setUsePictures] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.aiGetSectionPrompt({ entryId, section })
      .then((r) => {
        setInfo(r);
        setPrompt(r.prompt);
        setUsePictures(r.usePictures);
      })
      .catch((err) => {
        dialogs.error(err);
        onClose();
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entryId, section]);

  async function save(reset) {
    setSaving(true);
    try {
      await api.aiSetSectionPrompt(reset ? { entryId, section, prompt: '' } : { entryId, section, prompt, usePictures });
      dialogs.toast(reset ? 'Back to the built-in prompt' : 'AI prompt saved');
      onClose();
    } catch (err) {
      dialogs.error(err);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      title={`Edit AI prompt: ${title}`}
      onClose={onClose}
      wide
      footer={
        <>
          <button className="btn" disabled={saving || !info || info.isDefault} onClick={() => save(true)} title="Go back to the built-in prompt">Reset to default</button>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={saving || !info || !prompt.trim()} onClick={() => save(false)}>Save</button>
        </>
      }
    >
      {!info ? (
        <p className="muted">Loading…</p>
      ) : (
        <>
          <p className="hint">
            This message is sent to the AI by itself, with the card and the story, whenever it fills in the “{title}” section.
            It applies to every {info.categoryName} card. {info.isDefault ? 'It is the built-in prompt now.' : 'You have changed it.'}
          </p>
          <label className="field">
            <span>How the AI should fill in this section</span>
            <textarea rows={8} value={prompt} maxLength={3000} onChange={(e) => setPrompt(e.target.value)} />
          </label>
          <label className="check">
            <input type="checkbox" checked={usePictures} onChange={(e) => setUsePictures(e.target.checked)} />
            {' '}Let the AI look at the card’s pictures for this section
          </label>
          <p className="hint">Leave this off for sections about personality, history or the story, so the AI writes from the story instead of repeating what the picture shows.</p>
        </>
      )}
    </Modal>
  );
}
