// The AI panel's conversations: saved in the library, one list per project.
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api.js';

// What the model is told was said: a reply carries the story text it suggested,
// so "make it darker" works before (or without) applying it.
function said(m, latest) {
  const text = (m.proposals || []).filter((p) => p.type.startsWith('story') && p.value);
  if (!text.length) return m.content;
  const state = m.state === 'applied' ? 'now in the story' : m.state === 'dismissed' ? 'turned down' : 'not applied yet';
  const detail = latest && m.state !== 'applied' ? `:\n${text.map((p) => p.value).join('\n').slice(0, 2000)}` : '';
  return `${m.content}\n(Suggested story text, ${state}${detail})`;
}

export const historyOf = (messages) =>
  messages.map((m, i) => ({ role: m.role, content: said(m, i === messages.length - 1) })).filter((m) => m.content);

export const chatSize = (summary, messages) => summary.length + historyOf(messages).reduce((n, m) => n + m.content.length, 0);

// "@Name" or "@Name (Outfit)" typed at the cursor: what can be tagged for it.
// Returns null when the cursor is not on a tag being typed.
export function tagChoices(text, caret, entries) {
  const m = /(^|\s)@([^@\n]{0,40})$/.exec(text.slice(0, caret));
  if (!m) return null;
  const query = m[2].toLowerCase();
  const all = entries.flatMap((e) => [
    { entry: e, group: null, label: e.name },
    ...e.groups.map((g) => ({ entry: e, group: g, label: `${e.name} (${g.name})` })),
  ]);
  const found = all.filter((c) => c.label.toLowerCase().includes(query)).slice(0, 8);
  return found.length ? { start: caret - m[2].length - 1, found } : null;
}

// Ticked boxes are Sets, which don't survive saving as they are.
const mapSel = (m, fn) => (m.sel ? { ...m, sel: Object.fromEntries(Object.entries(m.sel).map(([k, v]) => [k, fn(v)])) } : m);

const EMPTY = { id: null, summary: '', summarized: 0 };

export function useChat(projectId, setMessages, messages, dialogs) {
  const [current, setCurrent] = useState(EMPTY);
  const [list, setList] = useState([]);
  const saved = useRef({ messages: null, summary: '' }); // what is on disk already
  const id = useRef(null); // set as soon as a new chat is first saved
  const shown = useRef(0); // counts chats shown, so a slow save cannot name a different chat
  const queue = useRef(Promise.resolve()); // one save at a time

  const refresh = useCallback(() => api.listChats(projectId || null).then(setList), [projectId]);

  const show = useCallback(
    (chat) => {
      const loaded = (chat?.messages || []).map((m) => mapSel(m, (v) => new Set(v)));
      id.current = chat?.id ?? null;
      shown.current += 1;
      saved.current = { messages: loaded, summary: chat?.summary || '' };
      setMessages(loaded);
      setCurrent(chat ? { id: chat.id, summary: chat.summary, summarized: chat.summarized } : EMPTY);
    },
    [setMessages]
  );

  const open = useCallback((chatId) => queue.current.then(() => api.getChat(chatId)).then(show).catch(dialogs.error), [show, dialogs]);

  // Carry on with the latest conversation.
  useEffect(() => {
    show(null);
    api.listChats(projectId || null)
      .then((chats) => {
        setList(chats);
        if (chats[0]) open(chats[0].id);
      })
      .catch(dialogs.error);
  }, [projectId, show, open, dialogs]);

  useEffect(() => {
    if (!messages.length || (messages === saved.current.messages && current.summary === saved.current.summary)) return;
    saved.current = { messages, summary: current.summary };
    const chat = {
      projectId: projectId || null,
      title: messages.find((m) => m.role === 'user')?.content.slice(0, 60) || 'Chat',
      messages: messages.map((m) => mapSel(m, (v) => [...v])),
      summary: current.summary,
      summarized: current.summarized,
    };
    const target = id.current;
    const generation = shown.current;
    queue.current = queue.current
      .then(() => api.saveChat({ ...chat, id: target || id.current }))
      .then((savedId) => {
        if (generation === shown.current) {
          id.current = savedId;
          setCurrent((c) => (c.id ? c : { ...c, id: savedId }));
        }
        return refresh();
      })
      .catch(dialogs.error);
  }, [messages, current.summary, current.summarized, projectId, refresh, dialogs]);

  const remove = (chatId) => {
    show(null);
    if (!chatId) return;
    queue.current = queue.current.then(() => api.deleteChat(chatId)).then(refresh).catch(dialogs.error);
  };

  return {
    ...current,
    list,
    open,
    start: () => show(null),
    remove,
    setCompacted: (summary, summarized) => setCurrent((c) => ({ ...c, summary, summarized })),
  };
}
