import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, onEvent } from '../api.js';
import { HELP } from '../help.js';
import { useDialogs } from './Dialogs.jsx';
import EntryPickerModal from './EntryPickerModal.jsx';
import InfoTip from './InfoTip.jsx';
import ProposalList, { selectEverything, toSelection } from './ProposalList.jsx';
import StoryPartsModal from './StoryPartsModal.jsx';
import FullStoryModal from './FullStoryModal.jsx';
import WritingStyleModal from './WritingStyleModal.jsx';
import { chatSize, historyOf, tagChoices, useChat } from './aiChat.js';
import { recall, remember } from '../storage.js';

const Compacted = ({ summary }) => (
  <details className="ai-compacted meta">
    <summary>Messages above were compacted</summary>
    <div className="ai-text">{summary}</div>
  </details>
);

export default function AiPanel({ projectId, openEntryId, onOpenEntry, onClose, reviewOn = true, cardsAccess = 'edit', storyAccess = 'none', storyNodeId = null }) {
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
  const [fullOpen, setFullOpen] = useState(false);
  const [progress, setProgress] = useState(''); // e.g. "Writing Scene 2 (2 of 3)…"
  const [compacting, setCompacting] = useState(false);
  const [status, setStatus] = useState(null);
  const [picker, setPicker] = useState(false);
  const [storyParts, setStoryParts] = useState([]); // [{id, edit}]; id 'all' = whole story
  const [sections, setSections] = useState(null);
  const [storyPicker, setStoryPicker] = useState(false);
  const [styleOpen, setStyleOpen] = useState(false);
  const [task, setTask] = useState('auto'); // auto | story | cards
  const [wearing, setWearing] = useState({}); // card id -> tagged outfit (image group) id
  const [cards, setCards] = useState([]); // every card, for @ tags and outfit lists
  const [caret, setCaret] = useState(0);
  const [highlight, setHighlight] = useState(0);
  const [noTags, setNoTags] = useState(false); // list closed with Esc
  const inputRef = useRef(null);
  const endRef = useRef(null);
  const chat = useChat(projectId, setMessages, messages, dialogs);
  const [showHistory, setShowHistory] = useState(false);
  const [contextOpen, setContextOpen] = useState(false);

  useEffect(() => {
    api.aiStatus().then(setStatus).catch(() => setStatus({ connected: false, models: [] }));
  }, []);

  // Context and notes are remembered per project.
  useEffect(() => {
    const saved = recall(`ai-${scopeKey}`, {}) || {};
    setPinned(saved.pinned || []);
    setNotes(saved.notes || '');
    setWithPictures(!!saved.withPictures);
    setStoryParts(saved.storyParts || []);
    setWearing(saved.wearing || {});
    setSections(null);
  }, [scopeKey]);
  useEffect(() => {
    remember(`ai-${scopeKey}`, { pinned, notes, withPictures, storyParts, wearing });
  }, [scopeKey, pinned, notes, withPictures, storyParts, wearing]);

  // Section names for the story chips, refreshed when the story may have changed.
  // (Also carries each section's pictures, and the project's cards.)
  const loadSections = useCallback(() => {
    if (!projectId) return;
    api.storyData(projectId)
      .then((d) => {
        setSections(d.nodes);
        setCards(d.entries);
      })
      .catch(() => setSections([]));
  }, [projectId]);
  useEffect(() => {
    loadSections();
    window.addEventListener('story:pictures-changed', loadSections);
    const offProgress = onEvent('ai:progress', setProgress);
    const off = onEvent('data:changed', loadSections);
    return () => {
      window.removeEventListener('story:pictures-changed', loadSections);
      offProgress();
      off();
    };
  }, [loadSections, storyNodeId, storyPicker, openEntryId]);

  const title = (id) => (id === 'all' ? 'Whole story' : sections?.find((n) => n.id === id)?.title);
  // deleted sections drop out
  const chosenParts = sections ? storyParts.filter((p) => title(p.id)) : storyParts;
  const canEditStory = storyAccess === 'edit';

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

  const cardById = useMemo(() => new Map(cards.map((c) => [c.id, c])), [cards]);
  const tags = !noTags && cardsAccess !== 'none' ? tagChoices(input, caret, cards) : null;

  const wear = (entryId, groupId) =>
    setWearing((w) => {
      const next = { ...w };
      if (groupId) next[entryId] = groupId;
      else delete next[entryId];
      return next;
    });

  // Put the chosen card (and outfit) into the message and the context.
  function tag({ entry, group, label }) {
    const next = `${input.slice(0, tags.start)}@${label} ${input.slice(caret)}`;
    const at = tags.start + label.length + 2;
    setInput(next);
    setCaret(at);
    setNoTags(true);
    setPinned((p) => (p.includes(entry.id) ? p : [...p, entry.id]));
    if (group) wear(entry.id, group.id);
    setTimeout(() => inputRef.current?.setSelectionRange(at, at));
    inputRef.current?.focus();
  }

  useEffect(() => {
    if (messages.length) endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages]);

  const openSection = sections?.find((n) => n.id === storyNodeId);
  const openPictures = canEditStory ? openSection?.pictures?.length || 0 : 0;

  // fromPictures: write the open section from its pictures, one moment at a time
  async function send(fromPictures = false) {
    const instruction = input.trim();
    if ((!instruction && !fromPictures) || busy) return;
    const shown = instruction || `Write “${openSection.title}” from its pictures.`;
    setInput('');
    setBusy(true);
    try {
      let { summary, summarized } = chat;
      // like Claude: a full chat is summarised before carrying on
      if (memory && chatSize(summary, messages.slice(summarized)) > memory.budget) {
        ({ summary, summarized } = await compact().catch(() => ({ summary, summarized })));
      }
      const history = historyOf(messages.slice(summarized));
      setMessages((m) => [...m, { role: 'user', content: shown }]);
      window.dispatchEvent(new Event('story:flush')); // save the latest typing first
      const res = fromPictures
        ? await api.aiWriteFromPictures({ projectId, nodeId: storyNodeId, contextIds, wearing, notes, instruction })
        : await api.aiAsk({ projectId, contextIds, wearing, notes, instruction, history, summary, withPictures, nodeId: storyNodeId, storyParts: chosenParts, focus: task });
      const state = res.applied ? 'applied' : res.proposals.length ? 'pending' : 'done';
      if (res.applied) setPinned((p) => [...new Set([...p, ...res.applied.created])]);
      if (res.missing) setPinned((p) => p.filter((x) => !res.missing.includes(x)));
      setMessages((m) => [...m, { role: 'assistant', content: res.reply, proposals: res.proposals, rejected: res.rejected, note: res.note, sel: selectEverything(res.proposals), state, created: res.applied?.created }]);
    } catch (err) {
      setMessages((m) => [...m, { role: 'assistant', error: err.message }]);
    } finally {
      setBusy(false);
      setProgress('');
      window.dispatchEvent(new Event('story:pictures')); // some may just have been read
      loadSections();
    }
  }

  const memory = status?.memory;
  const unsummarized = messages.slice(chat.summarized);
  const used = memory ? Math.round((chatSize(chat.summary, unsummarized) / memory.budget) * 100) : 0;

  // Summarise all but the newest messages.
  async function compact(keep = memory.keep) {
    const upTo = Math.max(chat.summarized, messages.length - keep);
    if (upTo === chat.summarized) return { summary: chat.summary, summarized: chat.summarized };
    setCompacting(true);
    try {
      const { summary } = await api.aiCompact({ summary: chat.summary, history: historyOf(messages.slice(chat.summarized, upTo)) });
      chat.setCompacted(summary, upTo);
      return { summary, summarized: upTo };
    } finally {
      setCompacting(false);
    }
  }

  async function compactNow() {
    setBusy(true);
    try {
      await compact(messages.length - chat.summarized > memory.keep ? memory.keep : 0);
    } catch (err) {
      dialogs.error(err);
    } finally {
      setBusy(false);
    }
  }

  async function clearChat() {
    const ok = await dialogs.confirm({ title: 'Clear Conversation', danger: true, okLabel: 'Clear', message: 'Delete this conversation? Changes you already applied stay.' });
    if (ok) chat.remove(chat.id);
  }

  async function applyMsg(index) {
    const msg = messages[index];
    const selection = toSelection(msg.proposals, msg.sel);
    try {
      window.dispatchEvent(new Event('story:flush'));
      const result = await api.aiApply(projectId, msg.proposals, selection);
      setPinned((p) => [...new Set([...p, ...result.created])]);
      setMessages((m) => m.map((x, i) => (i === index ? { ...x, state: 'applied', created: result.created } : x)));
      dialogs.toast(`Applied${result.created.length ? `, created ${result.created.length} entr${result.created.length === 1 ? 'y' : 'ies'}` : ''}`);
    } catch (err) {
      dialogs.error(err);
    }
  }

  // one line saying what the AI has, shown while the context is folded away
  const partNames = chosenParts.length ? chosenParts.map((p) => title(p.id)) : openSection && storyAccess !== 'none' ? [openSection.title] : [];
  const cardNames = contextIds.map((id) => {
    const worn = cardById.get(id)?.groups.find((g) => g.id === wearing[id]);
    return `${names[id]?.name || '…'}${worn ? ` (${worn.name})` : ''}`;
  });
  const contextSummary = [withPictures && '🖼 Picture chat only', partNames.length && `📖 ${partNames.join(', ')}`, cardNames.length && `🗂 ${cardNames.join(', ')}`].filter(Boolean).join('  ') || 'nothing yet';
  const showContext = contextOpen;

  const setSel = (index, sel) => setMessages((m) => m.map((x, i) => (i === index ? { ...x, sel } : x)));

  return (
    <aside className="ai-panel" data-tour="ai-panel">
      <div className="ai-head">
        <h3>✨ AI <InfoTip text={HELP.ai} /></h3>
        <button className="btn btn-small" disabled={busy || !messages.length} title="Keep this chat in History and start another" onClick={chat.start}>＋</button>
        <button className={`btn btn-small ${showHistory ? 'active' : ''}`} disabled={busy || !chat.list.length} title="Earlier chats" onClick={() => setShowHistory((v) => !v)}>🕘</button>
        <button className="btn btn-small" disabled={busy || !messages.length} title="Clear: delete this chat" onClick={clearChat}>🗑</button>
        <button className="icon-btn" title="Hide panel (AI stays on)" onClick={onClose}>✕</button>
      </div>
      {showHistory && chat.list.length > 0 && (
        <div className="ai-history">
          {chat.list.map((c) => (
            <button
              key={c.id}
              className={c.id === chat.id ? 'active' : ''}
              disabled={busy}
              onClick={() => {
                chat.open(c.id);
                setShowHistory(false);
              }}
            >
              <span className="truncate grow">{c.title || 'Chat'}</span>
              <span className="meta">{new Date(c.updated_at).toLocaleDateString()}</span>
            </button>
          ))}
        </div>
      )}
      {status && !status.connected && (
        <div className="ai-warning">AI not connected: {(status.error || 'check Preferences → AI').replace(/\.$/, '')}. The User Guide (Help) shows how to set it up.</div>
      )}

      <div className="ai-messages">
        {messages.length === 0 && (
          <div className="ai-empty">
            <p>Tell the AI what you want. Examples:</p>
            <ul>
              <li>“Create a grumpy dwarf blacksmith named Borin.”</li>
              <li>“Make Borin the uncle of Kael.” (put both in context)</li>
              <li>“Fill in Kael’s fears and flaws.”</li>
              <li>“How would Lyra react if Kael lied to her?”</li>
              <li>“Describe this picture.” (tick “Only chat about card pictures”)</li>
            </ul>
            <p className="meta">{reviewOn ? 'Nothing changes until you approve it.' : 'Review is off: card changes are saved straight away. Story changes still wait for you.'}</p>
          </div>
        )}
        {messages.map((m, i) => (
          <Fragment key={i}>
          {i === chat.summarized && i > 0 && <Compacted summary={chat.summary} />}
          <div className={`ai-msg ${m.role}`}>
            {m.error ? <div className="ai-error">{m.error}</div> : m.content && <div className="ai-text">{m.content}</div>}
            {m.rejected?.length > 0 && <div className="ai-rejected">🛡 {[...new Set(m.rejected)].join(' ')}</div>}
            {m.note && <div className="meta">{m.note}</div>}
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
          </Fragment>
        ))}
        {chat.summarized > 0 && chat.summarized >= messages.length && <Compacted summary={chat.summary} />}
        {busy && <div className="ai-msg assistant"><div className="ai-text muted">{compacting ? 'Compacting the chat…' : progress || 'Thinking…'}</div></div>}
        <div ref={endRef} />
      </div>

      <div className="ai-dock">
        {memory && used >= 75 && (
          <div className="ai-full">{used >= 100 ? 'This chat is full: it will be compacted before your next message.' : 'This chat is getting big. Compact it, or start a new one.'}</div>
        )}
      {showContext && (
      <div className="ai-section">
        {projectId && storyAccess !== 'none' && (
          <>
            <div className="ai-label">
              Story context <InfoTip text={HELP.aiStoryContext} />
            </div>
            <div className="ai-chips">
              {chosenParts.map((p) => (
                <span key={p.id} className="ai-chip">
                  <span title={p.only || p.id === 'all' ? 'Just this section' : 'This section and the sections inside it'}>📖 {title(p.id) || '…'}{p.id !== 'all' && !p.only && sections?.some((n) => n.parent_id === p.id) ? ' + inside' : ''}</span>
                  <button
                    disabled={!canEditStory}
                    title={canEditStory ? 'Click to switch between see and edit' : 'The Story setting allows seeing only'}
                    onClick={() => setStoryParts((all) => all.map((x) => (x.id === p.id ? { ...x, edit: !x.edit } : x)))}
                  >
                    {p.edit && canEditStory ? '✎ edit' : '👁 see'}
                  </button>
                  <button title="Remove from context" onClick={() => setStoryParts((all) => all.filter((x) => x.id !== p.id))}>×</button>
                </span>
              ))}
              {chosenParts.length === 0 &&
                (storyNodeId && title(storyNodeId) ? (
                  <span className="ai-chip auto" title="The section you have open (used while you have not added any story parts)">
                    <span>📖 {title(storyNodeId)}</span>
                    <span className="meta">{canEditStory ? '✎ edit' : '👁 see'}</span>
                  </span>
                ) : (
                  <span className="meta">Nothing yet. Add parts, or open a section on the Story tab.</span>
                ))}
            </div>
            <div className="row wrap">
              <button className="btn btn-small" onClick={() => setStoryPicker(true)}>＋ Add story parts</button>
            </div>
            {canEditStory && (
              <label className="row meta">
                Task
                <select style={{ width: 'auto' }} value={task} onChange={(e) => setTask(e.target.value)}>
                  <option value="auto">Auto</option>
                  <option value="story">Write the story</option>
                  <option value="cards">Work on cards</option>
                </select>
                <InfoTip text={HELP.aiTask} />
              </label>
            )}
          </>
        )}
        <div className="ai-label">
          Cards in context <InfoTip text={HELP.aiContext} />
        </div>
        <div className="ai-chips">
          {contextIds.length === 0 && <span className="meta">Nothing yet.{cardsAccess === 'edit' ? ' The AI can only create new entries.' : ''}</span>}
          {contextIds.map((id) => {
            const auto = id === openEntryId && !pinned.includes(id);
            return (
              <span key={id} className={`ai-chip ${auto ? 'auto' : ''}`} title={auto ? 'The entry you have open (added automatically)' : 'In context'}>
                <button className="link-like" onClick={() => onOpenEntry(id)}>{names[id]?.icon} {names[id]?.name || '…'}</button>
                {cardById.get(id)?.groups.length > 0 && (
                  <select
                    className="ai-wear"
                    title={`Which ${(cardById.get(id).groupLabel || 'outfit').toLowerCase()} the AI should use`}
                    value={cardById.get(id).groups.some((g) => g.id === wearing[id]) ? wearing[id] : ''}
                    onChange={(e) => wear(id, e.target.value)}
                  >
                    <option value="">any {(cardById.get(id).groupLabel || 'outfit').toLowerCase()}</option>
                    {cardById.get(id).groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                  </select>
                )}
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
            Open entry
          </label>
          <label className="row meta" title="Ticked: the AI looks at up to 6 pictures from the cards above and answers in chat. It writes no story and changes no cards. Untick to write. Needs a model that can see pictures. With an online AI, the pictures are sent to that company.">
            <input type="checkbox" style={{ width: 'auto' }} checked={withPictures} onChange={(e) => setWithPictures(e.target.checked)} />
            Only chat about card pictures
          </label>
        </div>
        {withPictures && <div className="meta">The AI will look at the cards’ pictures and answer in chat. No story is written and no cards change until you untick this.</div>}
        <details className="ai-notes">
          <summary>Extra context / instructions {notes ? '•' : ''}</summary>
          <textarea rows={3} value={notes} placeholder="e.g. Tone: dark fairy tale. Keep names Celtic-sounding." onChange={(e) => setNotes(e.target.value)} />
        </details>
      </div>
      )}

        <div className="ai-bar">
          <button
            className="ai-context-bar"
            title={`What the AI gets. Story: ${storyAccess === 'none' ? 'hidden' : storyAccess === 'read' ? 'see only' : 'see and edit'}. Cards: ${cardsAccess === 'none' ? 'hidden' : cardsAccess === 'read' ? 'see only' : 'see and edit'}. Change in Preferences → AI.`}
            onClick={() => setContextOpen(!showContext)}
          >
            <span>{showContext ? '▾' : '▸'} Context</span>
            {!showContext && <span className="meta truncate">{contextSummary}</span>}
          </button>
          {memory && messages.length > 0 && (
            <button
              className={`ai-memory ${used >= 75 ? 'full' : ''}`}
              disabled={busy || !unsummarized.length}
              title="How full this chat is. Click to compact: older messages are summarised to free up room. Small models hold little, and what still does not fit is left out, oldest first."
              onClick={compactNow}
            >
              <progress max="100" value={Math.min(used, 100)} /> {Math.min(used, 100)}%
            </button>
          )}
        </div>
        {projectId && (
          <div className="row wrap ai-actions" data-tour="ai-actions">
            {openPictures > 0 && (
              <button className="btn btn-small ai-write" disabled={busy} title="Writes one moment per picture, in order, and waits for your approval. Anything typed in the box is passed on." onClick={() => send(true)}>
                🖼 Write from {openPictures} picture{openPictures === 1 ? '' : 's'}
              </button>
            )}
            {storyAccess === 'edit' && (
              <button className="btn btn-small" disabled={busy} onClick={() => setFullOpen(true)} title="Plan chapters, with pictures if you like, and have the AI write a whole story scene by scene for you to edit">
                📚 Create full story…
              </button>
            )}
            <button className="btn btn-small" onClick={() => setStyleOpen(true)} title="How this story should sound: how much it describes, the tone, words to use and avoid. Kept with this story.">
              ✍ Writing style
            </button>
          </div>
        )}
      </div>

      <div className="ai-input">
        {tags && (
          <div className="ai-tags">
            {tags.found.map((c, i) => (
              <button
                key={`${c.entry.id}-${c.group?.id || ''}`}
                className={i === Math.min(highlight, tags.found.length - 1) ? 'active' : ''}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => tag(c)}
              >
                {c.group ? c.entry.groupIcon || '👕' : c.entry.icon} {c.label}
              </button>
            ))}
          </div>
        )}
        <textarea
          ref={inputRef}
          rows={3}
          value={input}
          placeholder={`${contextIds.length ? `Ask about or change: ${contextIds.map((id) => names[id]?.name || '…').join(', ')}` : 'Describe what to create…'} (@ tags a card or outfit)`}
          onChange={(e) => {
            setInput(e.target.value);
            setCaret(e.target.selectionStart);
            setHighlight(0);
            setNoTags(false);
          }}
          onSelect={(e) => setCaret(e.target.selectionStart)}
          onKeyDown={(e) => {
            if (tags && ['ArrowDown', 'ArrowUp', 'Enter', 'Tab', 'Escape'].includes(e.key) && !e.shiftKey) {
              e.preventDefault();
              const n = tags.found.length;
              const at = Math.min(highlight, n - 1);
              if (e.key === 'ArrowDown') setHighlight((at + 1) % n);
              else if (e.key === 'ArrowUp') setHighlight((at + n - 1) % n);
              else if (e.key === 'Escape') setNoTags(true);
              else tag(tags.found[at]);
            } else if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              send();
            }
          }}
        />
        <button className="btn btn-primary" disabled={busy || !input.trim()} onClick={() => send()}>Send</button>
      </div>

      {fullOpen && (
        <FullStoryModal
          projectId={projectId}
          contextIds={contextIds}
          wearing={wearing}
          cardNames={cardNames}
          onClose={() => setFullOpen(false)}
          onDone={() => {
            setFullOpen(false);
            loadSections();
          }}
        />
      )}
      {styleOpen && <WritingStyleModal projectId={projectId} onClose={() => setStyleOpen(false)} />}

      {storyPicker && sections && (
        <StoryPartsModal
          nodes={sections}
          parts={chosenParts}
          canEdit={canEditStory}
          onClose={() => setStoryPicker(false)}
          onSave={(next) => {
            setStoryParts(next);
            setStoryPicker(false);
          }}
        />
      )}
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
