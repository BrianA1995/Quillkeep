import { useEffect, useMemo, useRef, useState } from 'react';
import { api, imgUrl } from '../api.js';
import { HELP } from '../help.js';
import { Modal, useDialogs } from './Dialogs.jsx';
import InfoTip from './InfoTip.jsx';

function ContextPicker({ projectId, exclude, onClose, onAdd }) {
  const [items, setItems] = useState(null);
  const [filter, setFilter] = useState('');
  const [picked, setPicked] = useState(new Set());
  useEffect(() => {
    api.listEntries({ projectId }).then(setItems).catch(() => setItems([]));
  }, [projectId]);
  const visible = (items || []).filter((e) => !exclude.includes(e.id) && (!filter || `${e.name} ${e.category_name}`.toLowerCase().includes(filter.toLowerCase())));
  const toggle = (id) => {
    const n = new Set(picked);
    n.has(id) ? n.delete(id) : n.add(id);
    setPicked(n);
  };
  return (
    <Modal
      title="Add to AI context"
      wide
      onClose={onClose}
      footer={
        <>
          <span className="muted grow">The AI can only see and change what you add here.</span>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={!picked.size} onClick={() => onAdd([...picked])}>Add {picked.size || ''}</button>
        </>
      }
    >
      <input className="search" type="search" placeholder="Filter…" autoFocus value={filter} onChange={(e) => setFilter(e.target.value)} />
      <div className="pick-list">
        {visible.map((e) => (
          <label key={e.id} className={`pick-item ${picked.has(e.id) ? 'selected' : ''}`}>
            <input type="checkbox" checked={picked.has(e.id)} onChange={() => toggle(e.id)} />
            <div className="pick-thumb">{e.cover_thumb || e.cover_file ? <img src={imgUrl(e.cover_thumb || e.cover_file)} alt="" /> : e.category_icon}</div>
            <div className="min-w-0">
              <div className="truncate"><strong>{e.name}</strong></div>
              <div className="meta truncate">{e.category_icon} {e.category_name}</div>
            </div>
          </label>
        ))}
        {items && visible.length === 0 && <p className="muted">Nothing else to add.</p>}
      </div>
    </Modal>
  );
}

function Proposal({ p, sel, setSel, disabled }) {
  const isOn = (i) => sel?.has(i);
  const flip = (i) => {
    const n = new Set(sel);
    n.has(i) ? n.delete(i) : n.add(i);
    setSel(n);
  };
  const head =
    p.type === 'create' ? <>✨ New {p.categoryIcon} <strong>{p.name}</strong> <span className="meta">in {p.categoryName}</span></>
    : p.type === 'update' ? <>✎ Update {p.categoryIcon} <strong>{p.name}</strong></>
    : <>🔗 <strong>{p.fromName}</strong> → <strong>{p.toName}</strong>{p.role && <span className="meta"> as {p.role}</span>}</>;
  return (
    <div className="proposal">
      <label className="proposal-head">
        <input type="checkbox" disabled={disabled} checked={isOn('all')} onChange={() => flip('all')} />
        <span>{head}</span>
      </label>
      {p.type !== 'link' && isOn('all') && (
        <div className="proposal-changes">
          {p.type === 'create' && p.summary && <div className="change"><span className="meta">Summary:</span> {p.summary}</div>}
          {p.type === 'update' && p.summary && (
            <label className="change">
              <input type="checkbox" disabled={disabled} checked={isOn('summary')} onChange={() => flip('summary')} />
              <span><span className="meta">Summary:</span> {p.summary}</span>
            </label>
          )}
          {p.changes.map((c, i) => (
            <label key={i} className="change">
              <input type="checkbox" disabled={disabled} checked={isOn(i)} onChange={() => flip(i)} />
              <span>
                <span className="meta">{c.sectionTitle} › {c.label}:</span>{' '}
                {c.before ? <><s className="before">{c.before}</s> → </> : null}
                {Array.isArray(c.value) ? c.value.join(', ') : c.value}
              </span>
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

export default function AiPanel({ projectId, openEntryId, onOpenEntry, onClose }) {
  const dialogs = useDialogs();
  const scopeKey = projectId || 'global';
  const [pinned, setPinned] = useState([]);
  const [follow, setFollow] = useState(true);
  const [names, setNames] = useState({});
  const [notes, setNotes] = useState('');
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
    } catch {
      setPinned([]);
      setNotes('');
    }
    setMessages([]);
  }, [scopeKey]);
  useEffect(() => {
    try {
      localStorage.setItem(`ai-${scopeKey}`, JSON.stringify({ pinned, notes }));
    } catch {
      /* convenience only */
    }
  }, [scopeKey, pinned, notes]);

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
      const res = await api.aiAsk({ projectId, contextIds, notes, instruction, history });
      const sel = Object.fromEntries(
        res.proposals.map((p) => [p.id, new Set(['all', 'summary', ...(p.changes || []).map((_, i) => i)])])
      );
      setMessages((m) => [...m, { role: 'assistant', content: res.reply, proposals: res.proposals, rejected: res.rejected, sel, state: res.proposals.length ? 'pending' : 'done' }]);
    } catch (err) {
      setMessages((m) => [...m, { role: 'assistant', error: err.message }]);
    } finally {
      setBusy(false);
    }
  }

  async function applyMsg(index) {
    const msg = messages[index];
    const selection = {};
    for (const p of msg.proposals) {
      const s = msg.sel[p.id];
      if (!s || !s.has('all')) continue;
      selection[p.id] = [...s].filter((x) => x !== 'all');
    }
    try {
      const result = await api.aiApply(projectId, msg.proposals, selection);
      setPinned((p) => [...new Set([...p, ...result.created])]);
      setMessages((m) => m.map((x, i) => (i === index ? { ...x, state: 'applied', created: result.created } : x)));
      dialogs.toast(`Applied${result.created.length ? `, created ${result.created.length} entr${result.created.length === 1 ? 'y' : 'ies'}` : ''}`);
    } catch (err) {
      dialogs.error(err);
    }
  }

  const setSel = (index, pid, s) => setMessages((m) => m.map((x, i) => (i === index ? { ...x, sel: { ...x.sel, [pid]: s } } : x)));

  return (
    <aside className="ai-panel">
      <div className="ai-head">
        <h3>✨ AI Assistant <InfoTip text={HELP.ai} /></h3>
        <button className="icon-btn" title="Hide panel (AI stays on)" onClick={onClose}>✕</button>
      </div>
      {status && !status.connected && (
        <div className="ai-warning">AI not connected. Install and start Ollama, then pick a model in Preferences → AI.</div>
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
            </ul>
            <p className="meta">Nothing changes until you approve it.</p>
          </div>
        )}
        {messages.map((m, i) => (
          <div key={i} className={`ai-msg ${m.role}`}>
            {m.error ? <div className="ai-error">{m.error}</div> : m.content && <div className="ai-text">{m.content}</div>}
            {m.rejected?.length > 0 && <div className="ai-rejected">🛡 {m.rejected.join(' ')}</div>}
            {m.proposals?.length > 0 && (
              <div className="proposals">
                {m.proposals.map((p) => (
                  <Proposal key={p.id} p={p} sel={m.sel[p.id]} setSel={(s) => setSel(i, p.id, s)} disabled={m.state !== 'pending'} />
                ))}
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
        <ContextPicker
          projectId={projectId}
          exclude={contextIds}
          onClose={() => setPicker(false)}
          onAdd={(ids) => {
            setPinned((p) => [...new Set([...p, ...ids])]);
            setPicker(false);
          }}
        />
      )}
    </aside>
  );
}
