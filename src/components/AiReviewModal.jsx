import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { Modal, useDialogs } from './Dialogs.jsx';
import ProposalList, { selectEverything, toSelection } from './ProposalList.jsx';

// Waits for AI (or pasted JSON) changes to one card, then lets the writer tick
// what to keep. If review is switched off, the changes arrive already saved
// and this only reports what was done.
//   pending: a promise of { reply, proposals, rejected, applied? }
export default function AiReviewModal({ title, pending, projectId, busyText = 'The AI is looking…', onClose, onApplied }) {
  const dialogs = useDialogs();
  const [res, setRes] = useState(null);
  const [error, setError] = useState(null);
  const [sel, setSel] = useState({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let live = true;
    pending
      .then((r) => {
        if (!live) return;
        setRes(r);
        setSel(selectEverything(r.proposals));
        if (r.applied) onApplied?.();
      })
      .catch((err) => live && setError(err.message));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending]);

  async function apply() {
    setSaving(true);
    try {
      await api.aiApply(projectId, res.proposals, toSelection(res.proposals, sel));
      dialogs.toast('Saved to the card');
      onApplied?.();
      onClose();
    } catch (err) {
      dialogs.error(err);
    } finally {
      setSaving(false);
    }
  }

  const pendingChanges = res && !res.applied && res.proposals.length > 0;
  return (
    <Modal
      title={title}
      onClose={onClose}
      wide
      footer={
        pendingChanges ? (
          <>
            <button className="btn" onClick={onClose}>Discard</button>
            <button className="btn btn-primary" disabled={saving} onClick={apply}>✓ Save selected</button>
          </>
        ) : (
          <button className="btn btn-primary" onClick={onClose}>Close</button>
        )
      }
    >
      {!res && !error && <p className="muted"><span className="spinner" /> {busyText}</p>}
      {error && <p className="ai-error">{error}</p>}
      {res && (
        <div className="review">
          {res.reply && <p>{res.reply}</p>}
          {res.applied && <p className="ok">✓ Saved straight away (review is switched off in Preferences → AI).</p>}
          {res.proposals.length > 0 ? (
            <>
              {!res.applied && <p className="meta">Untick anything you don’t want, then save.</p>}
              <ProposalList proposals={res.proposals} sel={sel} onSel={setSel} disabled={!!res.applied} />
            </>
          ) : (
            !res.reply && <p className="muted">No changes to suggest.</p>
          )}
          {res.rejected?.length > 0 && <div className="ai-rejected">🛡 Ignored: {res.rejected.join(' · ')}</div>}
        </div>
      )}
    </Modal>
  );
}
