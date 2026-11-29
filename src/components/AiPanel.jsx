import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api.js';
import { HELP } from '../help.js';
import { useDialogs } from './Dialogs.jsx';
import EntryPickerModal from './EntryPickerModal.jsx';
import InfoTip from './InfoTip.jsx';
import ProposalList, { selectEverything, toSelection } from './ProposalList.jsx';

export default function AiPanel({ projectId, openEntryId, onOpenEntry, onClose, reviewOn = true }) {
  const dialogs = useDialogs();
  const scopeKey = projectId || 'global';
  const [pinned, setPinned] = useState([]);
  const [follow, setFollow] = useState(true);
  const [names, setNames] = useState({});
  const [notes, setNotes] = useState('');
  const [withPictures, setWithPictures] = useState(false);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(null);
  const [picker, setPicker] = useState(false);
  const endRef = useRef(null);

  useEffect(() => {
    api.aiStatus().then(setStatus).catch(() => setStatus({ connected: false, models: [] }));
  }, []);

  // Context and notes are remembered per project.
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(`ai-${scopeKey}`) || '{}');
      setPinned(saved.pinned || []);
      setNotes(saved.notes || '');
      setWithPictures(!!saved.withPictures);
    } catch {
      setPinned([]);
      setNotes('');
    }
    setMessages([]);
  }, [scopeKey]);
  useEffect(() => {
    try {
      localStorage.setItem(`ai-${scopeKey}`, JSON.stringify({ pinned, notes, withPictures }));
    } catch {
      /* convenience only */
    }
  }, [scopeKey, pinned, notes, withPictures]);

  const contextIds = useMemo(() => {
    const ids = [...pinned];
    if (follow && openEntryId && !ids.includes(openEntryId)) ids.unshift(openEntryId);
    return ids;
  }, [pinned, follow, openEntryId]);

  useEffect(() => {
    for (const id of contextIds) {
      if (names[id]) continue;
      api.getEntry(id)
        .then((e) => setNames((n) => ({ ...n, [id]: { name: e.name, icon: e.category_icon } })))
        .catch(() => setPinned((p) => p.filter((x) => x !== id))); // deleted entry
    }
  }, [contextIds, names]);

  useEffect(() => {
    if (messages.length) endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages]);

  async function send() {
    const instruction = input.trim();
    if (!instruction || busy) return;
    const history = messages.filter((m) => m.content).map((m) => ({ role: m.role, content: m.content }));
    setMessages((m) => [...m, { role: 'user', content: instruction }]);
    setInput('');
    setBusy(true);
    try {
      const res = await api.aiAsk({ projectId, contextIds, notes, instruction, history, withPictures });
      const state = res.applied ? 'applied' : res.proposals.length ? 'pending' : 'done';
      if (res.applied) setPinned((p) => [...new Set([...p, ...res.applied.created])]);
      setMessages((m) => [...m, { role: 'assistant', content: res.reply, proposals: res.proposals, rejected: res.rejected, sel: selectEverything(res.proposals), state, created: res.applied?.created }]);
    } catch (err) {
      setMessages((m) => [...m, { role: 'assistant', error: err.message }]);
    } finally {
      setBusy(false);
    }
  }

  async function applyMsg(index) {
    const msg = messages[index];
    const selection = toSelection(msg.proposals, msg.sel);
    try {
      const result = await api.aiApply(projectId, msg.proposals, selection);
      setPinned((p) => [...new Set([...p, ...result.created])]);
      setMessages((m) => m.map((x, i) => (i === index ? { ...x, state: 'applied', created: result.created } : x)));
      dialogs.toast(`Applied${result.created.length ? `, created ${result.created.length} entr${result.created.length === 1 ? 'y' : 'ies'}` : ''}`);
    } catch (err) {
      dialogs.error(err);
    }
  }

  const setSel = (index, sel) => setMessages((m) => m.map((x, i) => (i === index ? { ...x, sel } : x)));

  return (
    <aside className="ai-panel">
      <div className="ai-head">
        <h3>✨ AI Assistant <InfoTip text={HELP.ai} /></h3>
        <button className="icon-btn" title="Hide panel (AI stays on)" onClick={onClose}>✕</button>
      </div>
      {status && !status.connected && (
        <div className="ai-warning">AI not connected: {(status.error || 'check Preferences → AI').replace(/\.$/, '')}. The User Guide (Help) shows how to set it up.</div>
      )}

      <div className="ai-section">
        <div className="ai-label">
          Context <InfoTip text={HELP.aiContext} />
        </div>
        <div className="ai-chips">
          {contextIds.length === 0 && <span className="meta">Nothing yet. The AI can only create new entries.</span>}
          {contextIds.map((id) => {
            const auto = id === openEntryId && !pinned.includes(id);
            return (
              <span key={id} className={`ai-chip ${auto ? 'auto' : ''}`} title={auto ? 'The entry you have open (added automatically)' : 'In context'}>
                <button className="link-like" onClick={() => onOpenEntry(id)}>{names[id]?.icon} {names[id]?.name || '…'}</button>
                {auto ? (
                  <button title="Keep in context" onClick={() => setPinned((p) => [...p, id])}>📌</button>
                ) : (
                  <button title="Remove from context" onClick={() => setPinned((p) => p.filter((x) => x !== id))}>×</button>
                )}
              </span>
            );
          })}
        </div>
        <div className="row wrap">
          <button className="btn btn-small" onClick={() => setPicker(true)}>＋ Add entries</button>
          <label className="row meta">
            <input type="checkbox" style={{ width: 'auto' }} checked={follow} onChange={(e) => setFollow(e.target.checked)} />
            Include the open entry
          </label>
          <label className="row meta" title="A plain chat about up to 6 pictures from the cards above; no cards are changed while this is ticked. Needs a model that can see pictures. With an online AI, the pictures are sent to that company.">
            <input type="checkbox" style={{ width: 'auto' }} checked={withPictures} onChange={(e) => setWithPictures(e.target.checked)} />
            Chat about their pictures
          </label>
        </div>
        <details className="ai-notes">
          <summary>Extra context / instructions {notes ? '•' : ''}</summary>
          <textarea rows={3} value={notes} placeholder="e.g. Tone: dark fairy tale. Keep names Celtic-sounding." onChange={(e) => setNotes(e.target.value)} />
        </details>
      </div>

      <div className="ai-messages">
        {messages.length === 0 && (
          <div className="ai-empty">
            <p>Tell the AI what you want. Examples:</p>
            <ul>
              <li>“Create a grumpy dwarf blacksmith named Borin.”</li>
              <li>“Make Borin the uncle of Kael.” (put both in context)</li>
              <li>“Fill in Kael’s fears and flaws.”</li>
              <li>“How would Lyra react if Kael lied to her?”</li>
              <li>“Describe this picture.” (tick “Chat about their pictures”)</li>
            </ul>
            <p className="meta">{reviewOn ? 'Nothing changes until you approve it.' : 'Review is off: changes are saved straight away.'}</p>
          </div>
        )}
        {messages.map((m, i) => (
          <div key={i} className={`ai-msg ${m.role}`}>
            {m.error ? <div className="ai-error">{m.error}</div> : m.content && <div className="ai-text">{m.content}</div>}
            {m.rejected?.length > 0 && <div className="ai-rejected">🛡 {m.rejected.join(' ')}</div>}
            {m.proposals?.length > 0 && (
              <div className="proposals">
                <ProposalList proposals={m.proposals} sel={m.sel} onSel={(sel) => setSel(i, sel)} disabled={m.state !== 'pending'} />
                {m.state === 'pending' ? (
                  <div className="row">
                    <button className="btn btn-primary btn-small" onClick={() => applyMsg(i)}>✓ Apply selected</button>
                    <button className="btn btn-small" onClick={() => setMessages((x) => x.map((y, j) => (j === i ? { ...y, state: 'dismissed' } : y)))}>Dismiss</button>
                  </div>
                ) : (
                  <div className="meta">
                    {m.state === 'applied' ? '✓ Applied' : 'Dismissed'}
                    {m.created?.map((id) => (
                      <button key={id} className="btn btn-small" style={{ marginLeft: 6 }} onClick={() => onOpenEntry(id)}>Open new entry</button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        ))}
        {busy && <div className="ai-msg assistant"><div className="ai-text muted">Thinking…</div></div>}
        <div ref={endRef} />
      </div>

      <div className="ai-input">
        <textarea
          rows={3}
          value={input}
          placeholder={contextIds.length ? `Ask about or change: ${contextIds.map((id) => names[id]?.name || '…').join(', ')}` : 'Describe what to create…'}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              send();
            }
          }}
        />
        <button className="btn btn-primary" disabled={busy || !input.trim()} onClick={send}>Send</button>
      </div>

      {picker && (
        <EntryPickerModal
          title="Add to AI context"
          hint="The AI can only see and change what you add here."
          projectId={projectId}
          exclude={contextIds}
          onClose={() => setPicker(false)}
          onPick={(ids) => {
            setPinned((p) => [...new Set([...p, ...ids])]);
            setPicker(false);
          }}
        />
      )}
    </aside>
  );
}
