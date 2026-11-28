import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { HELP } from '../help.js';
import { Modal, useDialogs } from './Dialogs.jsx';
import InfoTip from './InfoTip.jsx';

// The card as JSON: copy it into any AI tool, or paste back JSON an AI wrote.
// Pasted changes are always shown for review first.
export default function CardJsonModal({ entry, onClose, onReview }) {
  const dialogs = useDialogs();
  const [text, setText] = useState('');
  const [original, setOriginal] = useState('');

  useEffect(() => {
    api.cardJson(entry.id)
      .then((json) => {
        const t = JSON.stringify(json, null, 2);
        setText(t);
        setOriginal(t);
      })
      .catch(dialogs.error);
  }, [entry.id, dialogs]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      dialogs.toast('Copied');
    } catch (err) {
      dialogs.error(err);
    }
  }

  function download() {
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `${entry.name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Card'}.json` });
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  return (
    <Modal
      title={<>Card as JSON <InfoTip text={HELP.cardJson} /></>}
      onClose={onClose}
      wide
      footer={
        <>
          <button className="btn" onClick={copy}>📋 Copy</button>
          <button className="btn" onClick={download}>⬇ Save .json</button>
          <span className="grow" />
          <button className="btn" onClick={onClose}>Close</button>
          <button className="btn btn-primary" disabled={text === original} onClick={() => onReview(text)}>Check changes…</button>
        </>
      }
    >
      <p className="meta">
        Every field of this card, including empty ones. Copy it into any AI tool, or edit it here or paste a filled-in version back,
        then click <strong>Check changes</strong> to review what will change.
      </p>
      <textarea className="json-box" spellCheck={false} value={text} onChange={(e) => setText(e.target.value)} />
    </Modal>
  );
}
