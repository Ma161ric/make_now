/**
 * Assistent = chat + inbox in one page.
 * Left: talk or dictate. Right: what the assistant recognised, typed as
 * To-do (→ Aufgaben), Termin (→ DayFlow calendar), something to remember about you
 * or a note about a person (→ Wissen). Plain chatting yields no proposal. Each card: take over, edit, drop. On phones the proposals sit
 * right under the assistant's reply and can be swiped (right = take, left = drop).
 */
import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/authContext';
import { saveTask } from '../storage';
import { uuid } from '../utils';
import { API_BASE, authHeaders } from '../utils/apiAuth';
import { MicButton } from '../components/MicButton';
import { IconCheck, IconX, IconPencil, IconArrowUp, IconBook } from '../components/Icons';
import { addMemory, addPersonNote, MEMORY_MAX, NOTE_MAX, NAME_MAX } from '../utils/knowledge';
import {
  type Suggestion,
  loadSuggestions,
  saveSuggestions,
  onSuggestionsChange,
  fromChatProposals,
  addSuggestions,
  suggestionToTask,
  durationLabel,
  isKnowledge,
} from '../utils/suggestions';
import { cloudSave, chatKey, MIRROR_EVENT } from '../sync/cloudMirror';
import styles from './AssistentScreen.module.css';

/** What happened to a proposal of this message (shown as one line under it) */
interface Done {
  id: string;
  title: string;
  kind: 'task' | 'event' | 'memory' | 'person_note';
  /** person_note: who the note is about */
  person?: string;
  taskId?: string;
  minutes?: number;
  placed?: string; // "heute 18:15–19:15" or "morgen"
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  done?: Done[];
  /** proposal ids in the order the assistant gave them: accepted ones stay in place */
  order?: string[];
}

const HISTORY_LIMIT = 60;

/** Open proposals and accepted ones of a message, in the order the assistant gave them */
function inOrder(m: ChatMessage, open: Suggestion[]): (Suggestion | Done)[] {
  const done = m.done || [];
  if (!m.order) return [...open, ...done];
  const byId = new Map<string, Suggestion | Done>([...open.map((s) => [s.id, s] as const), ...done.map((d) => [d.id, d] as const)]);
  const list = m.order.map((id) => byId.get(id)).filter((x): x is Suggestion | Done => !!x);
  const seen = new Set(m.order);
  return [...list, ...open.filter((s) => !seen.has(s.id)), ...done.filter((d) => !seen.has(d.id))];
}
const DURATIONS = [10, 15, 20, 30, 45, 60, 90, 120, 180, 240];

function loadHistory(uid: string): ChatMessage[] {
  try {
    return (JSON.parse(localStorage.getItem(chatKey(uid)) || '[]') as ChatMessage[]).map(({ id, role, content, done, order }) => ({ id, role, content, done, order }));
  } catch {
    return [];
  }
}

const dayLabel = (iso: string) => {
  const d = new Date(iso);
  const today = new Date();
  const diff = Math.round((new Date(d.toDateString()).getTime() - new Date(today.toDateString()).getTime()) / 86_400_000);
  if (diff === 0) return 'heute';
  if (diff === 1) return 'morgen';
  return d.toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short' });
};
const timeLabel = (iso: string) => new Date(iso).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });

/** "2026-11-19T14:00" for <input type=datetime-local>, in local time. */
const toLocalInput = (iso?: string) => {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const kindLabel = (s: Suggestion) =>
  s.kind === 'event' && s.start_at ? 'Termin' : s.kind === 'idea' ? 'Idee' : s.kind === 'memory' ? 'Merken' : s.kind === 'person_note' ? 'Person' : 'To-do';
const cardClass = (s: Suggestion) => (s.kind === 'event' && s.start_at ? styles.cardEvent : isKnowledge(s) ? styles.cardKnow : styles.cardTask);

function summary(s: Suggestion): string[] {
  if (s.kind === 'memory') return ['kommt ins Gedächtnis'];
  if (s.kind === 'person_note') return [`Notiz zu ${s.person || 'einer Person'}`];
  if (s.kind === 'event' && s.start_at) {
    const parts = [`${dayLabel(s.start_at)}, ${timeLabel(s.start_at)}${s.end_at ? `–${timeLabel(s.end_at)}` : ''}`];
    if (s.location) parts.push(s.location);
    return parts;
  }
  const parts = [durationLabel(s.duration_min_minutes, s.duration_max_minutes)];
  parts.push(s.due_at ? `Frist ${dayLabel(s.due_at)}` : 'keine Frist');
  if (s.importance === 'high') parts.push('wichtig');
  return parts.filter(Boolean);
}

const sameTitle = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** What the assistant proposed under a message, so it knows next time ("danach", no repeats) */
function proposalNote(m: ChatMessage, open: Suggestion[]): string {
  const when = (s: Suggestion) =>
    s.kind === 'event' && s.start_at
      ? ` ${new Date(s.start_at).toLocaleString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}${s.end_at ? `–${timeLabel(s.end_at)}` : ''}`
      : '';
  const label = (kind: string, person?: string) => (kind === 'event' ? 'Termin' : kind === 'memory' ? 'Merken' : kind === 'person_note' ? `Notiz zu ${person || '?'}` : 'Aufgabe');
  const items = [
    ...open.filter((s) => s.msg_id === m.id).map((s) => `${label(s.kind, s.person)} "${s.title}"${when(s)}, noch offen`),
    ...(m.done || []).map((d) => `${label(d.kind, d.person)} "${d.title}"${d.placed ? ` ${d.placed}` : ''}, angenommen`),
  ];
  return items.length ? `\n[Vorgeschlagen: ${items.join('; ')}]` : '';
}

export const AssistentScreen: React.FC = () => {
  const { firebaseUser } = useAuth();
  const uid = firebaseUser?.uid || '';
  const [messages, setMessages] = useState<ChatMessage[]>(() => (uid ? loadHistory(uid) : []));
  const [suggestions, setSuggestions] = useState<Suggestion[]>(() => (uid ? loadSuggestions(uid) : []));
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; plan?: { id: string; title: string; minutes: number } } | null>(null);
  const [placing, setPlacing] = useState(false);
  /** phone bottom sheet: list of open proposals, or one proposal being edited */
  const [sheet, setSheet] = useState<null | 'list' | { edit: string }>(null);
  const sendingRef = useRef(false);
  sendingRef.current = sending;
  const bottomRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  // Scroll only the message list (scrollIntoView would also move the whole page on iPhones)
  // while the list glides down on its own, its scroll events must not count as "the user scrolled up"
  const autoUntil = useRef(0);
  const toBottom = (smooth = true) => {
    const el = listRef.current;
    if (!el) return;
    autoUntil.current = Date.now() + (smooth ? 700 : 100);
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
  };
  // Is the list scrolled to the end? Then it stays there when things resize
  // (keyboard opening, input growing, a new answer coming in).
  const stick = useRef(true);
  const [atBottom, setAtBottom] = useState(true);
  const firstScroll = useRef(true);
  const onListScroll = () => {
    const el = listRef.current;
    if (!el) return;
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    if (!near && Date.now() < autoUntil.current) return;
    stick.current = near;
    setAtBottom(near);
  };
  useEffect(() => {
    const el = listRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const pin = () => {
      if (!stick.current) return;
      autoUntil.current = Date.now() + 100;
      el.scrollTop = el.scrollHeight;
    };
    const ro = new ResizeObserver(pin);
    ro.observe(el);
    // new cards and answers grow the content, not the list box
    const mo = new MutationObserver(pin);
    mo.observe(el, { childList: true, subtree: true });
    // keyboard opens or closes (iPhone): the page settles in a few steps
    const kb = new MutationObserver(() => [0, 120, 350].forEach((ms) => setTimeout(pin, ms)));
    kb.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => {
      ro.disconnect();
      mo.disconnect();
      kb.disconnect();
    };
  }, []);
  // The input grows with the text (iPhones don't support field-sizing yet)
  const inputRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const ta = inputRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = `${Math.min(ta.scrollHeight, 160)}px`;
  }, [input]);
  // The page stays put while the chat is open, only the history scrolls (iPhone)
  useEffect(() => {
    document.documentElement.classList.add('no-overscroll');
    return () => document.documentElement.classList.remove('no-overscroll');
  }, []);

  useEffect(() => {
    if (!uid) return;
    setMessages(loadHistory(uid));
    setSuggestions(loadSuggestions(uid));
    // chat changed on another device (only when chat sync is on); not in the middle of an answer
    const reloadChat = () => {
      if (!sendingRef.current) setMessages(loadHistory(uid));
    };
    window.addEventListener(MIRROR_EVENT.chat, reloadChat);
    const stopSuggestions = onSuggestionsChange(() => setSuggestions(loadSuggestions(uid)));
    return () => {
      window.removeEventListener(MIRROR_EVENT.chat, reloadChat);
      stopSuggestions();
    };
  }, [uid]);

  useEffect(() => {
    if (uid) {
      try {
        localStorage.setItem(chatKey(uid), JSON.stringify(messages.slice(-HISTORY_LIMIT)));
      } catch {
        /* storage blocked */
      }
      cloudSave('chat');
    }
    if (!messages.length) return;
    // opening the chat: jump straight to the end instead of animating through the whole history
    if (firstScroll.current) {
      firstScroll.current = false;
      stick.current = true;
      // cards and the composer settle a moment later: land on the real end
      requestAnimationFrame(() => toBottom(false));
      [80, 250, 600].forEach((ms) => setTimeout(() => stick.current && toBottom(false), ms));
      return;
    }
    // new message: follow it, unless you scrolled up to read something (your own message always)
    const last = messages[messages.length - 1];
    if (stick.current || last.role === 'user') {
      stick.current = true;
      toBottom();
    }
  }, [messages, uid]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.plan ? 7000 : 2600);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    if (!sheet) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setSheet(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sheet]);

  const setSugg = (list: Suggestion[]) => {
    setSuggestions(list);
    saveSuggestions(uid, list);
  };
  const patch = (id: string, p: Partial<Suggestion>) => setSugg(suggestions.map((x) => (x.id === id ? { ...x, ...p } : x)));
  const drop = (id: string) => {
    const s = suggestions.find((x) => x.id === id);
    setSugg(suggestions.filter((x) => x.id !== id));
    if (s) keepEnd(s);
  };

  const send = async () => {
    const text = input.trim();
    if (!text || sending) return;
    // the keyboard was open: keep it open for the next message
    if (document.activeElement === inputRef.current || document.activeElement?.closest('form') === inputRef.current?.form) {
      inputRef.current?.focus({ preventScroll: true });
    }
    const next: ChatMessage[] = [...messages, { id: uuid(), role: 'user', content: text }];
    setMessages(next);
    setInput('');
    setSending(true);
    setError(null);
    try {
      const res = await fetch(`${API_BASE}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(await authHeaders()) },
        body: JSON.stringify({
          messages: next.map((m) => ({ role: m.role, content: m.role === 'assistant' ? m.content + proposalNote(m, suggestions) : m.content })),
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || `Fehler ${res.status}`);
      const msgId = uuid();
      const proposals = fromChatProposals(json.proposals || [], text, msgId);
      setMessages((m) => [...m, { id: msgId, role: 'assistant', content: json.reply, ...(proposals.length ? { order: proposals.map((p) => p.id) } : {}) }]);
      // a changed proposal ("lieber um 20 Uhr") replaces its still open card instead of standing next to it
      const before = loadSuggestions(uid);
      const keep = before.filter((o) => !(o.msg_id && proposals.some((p) => p.kind === o.kind && sameTitle(p.title, o.title))));
      if (keep.length !== before.length) saveSuggestions(uid, keep);
      addSuggestions(uid, proposals);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSending(false);
    }
  };

  /** After ✓ or ×: a card near the end shrinks to a line, and the chat should still end at the bottom */
  const keepEnd = (s: Suggestion) => {
    const el = listRef.current;
    const lastAssistant = [...messages].reverse().find((m) => m.role === 'assistant');
    const near = !!el && el.scrollHeight - el.scrollTop - el.clientHeight < 320;
    if (!near && s.msg_id !== lastAssistant?.id) return;
    stick.current = true;
    [0, 60, 250].forEach((ms) => setTimeout(() => stick.current && toBottom(false), ms));
  };

  const accept = async (s: Suggestion) => {
    setBusyId(s.id);
    setError(null);
    try {
      if (s.kind === 'memory') {
        const { existed } = await addMemory(uid, s.title, 'chat');
        if (inChat(s)) addDone(s, { id: s.id, title: s.title, kind: 'memory' });
        else setToast({ text: existed ? 'Steht schon in deinem Wissen' : 'Gemerkt' });
      } else if (s.kind === 'person_note') {
        const person = await addPersonNote(uid, { person: s.person || '', person_id: s.person_id, text: s.title });
        if (inChat(s)) addDone(s, { id: s.id, title: s.title, kind: 'person_note', person: person.name });
        else setToast({ text: `Bei ${person.name} notiert` });
      } else if (s.kind === 'event' && s.start_at) {
        const end = s.end_at || new Date(new Date(s.start_at).getTime() + (s.duration_min_minutes || 60) * 60_000).toISOString();
        const res = await fetch(`${API_BASE}/calendar/event`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...(await authHeaders()) },
          body: JSON.stringify({ title: s.title, start_at: s.start_at, end_at: end, location: s.location }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json.error || `Fehler ${res.status}`);
        if (inChat(s)) addDone(s, { id: s.id, title: s.title, kind: 'event' });
        else setToast({ text: `Termin „${s.title}“ steht im Kalender` });
      } else {
        const task = suggestionToTask(s);
        await saveTask(uid, task, firebaseUser);
        const plan = { id: task.id, title: task.title, minutes: task.duration_max_minutes || task.duration_min_minutes || 30 };
        if (inChat(s)) addDone(s, { id: s.id, title: s.title, kind: 'task', taskId: plan.id, minutes: plan.minutes });
        else setToast({ text: `„${s.title}“ ist in Aufgaben`, plan });
      }
      setSugg(loadSuggestions(uid).filter((x) => x.id !== s.id));
      keepEnd(s);
      if (editing === s.id) setEditing(null);
      setSheet((cur) => (cur && cur !== 'list' && cur.edit === s.id ? null : cur));
    } catch (e: any) {
      setError(`Konnte nicht übernommen werden: ${e.message}`);
    } finally {
      setBusyId(null);
    }
  };

  /** Is this proposal shown under its message in the chat? */
  const inChat = (s: Suggestion) => !!s.msg_id && messages.some((m) => m.id === s.msg_id);
  const addDone = (s: Suggestion, entry: Done) =>
    setMessages((ms) => ms.map((m) => (m.id === s.msg_id ? { ...m, done: [...(m.done || []), entry] } : m)));
  const setPlaced = (doneId: string, placed: string) =>
    setMessages((ms) => ms.map((m) => (m.done?.some((d) => d.id === doneId) ? { ...m, done: m.done!.map((d) => (d.id === doneId ? { ...d, placed } : d)) } : m)));

  // One tap after ✓: put the new to-do into the next free gap today
  const placeToday = async (plan: { id: string; title: string; minutes: number }, doneId?: string) => {
    setPlacing(true);
    try {
      const res = await fetch(`${API_BASE}/calendar/place`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(await authHeaders()) },
        body: JSON.stringify({ task_id: plan.id, title: plan.title, minutes: plan.minutes }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || `Fehler ${res.status}`);
      const placed = json.placed ? `heute ${timeLabel(json.start)}–${timeLabel(json.end)}` : 'morgen';
      if (doneId) setPlaced(doneId, placed);
      else
        setToast({
          text: json.placed ? `Eingeplant: ${placed}` : 'Heute ist keine Lücke mehr frei, kommt morgen dran',
        });
    } catch (e: any) {
      setToast(null);
      setError(`Einplanen hat nicht geklappt: ${e.message}`);
    } finally {
      setPlacing(false);
    }
  };

  const clearChat = () => {
    if (window.confirm('Chatverlauf löschen? Vorschläge und Aufgaben bleiben.')) setMessages([]);
  };

  /** Proposals that are not under a message in the chat (e.g. from the Heute note field) */
  const orphans = suggestions.filter((s) => !inChat(s));

  // last open proposal taken or dropped: close the list instead of leaving an empty sheet
  useEffect(() => {
    if (sheet === 'list' && orphans.length === 0) setSheet(null);
  }, [sheet, orphans.length]);
  const tasks = suggestions.filter((s) => !isKnowledge(s) && (s.kind !== 'event' || !s.start_at));
  const events = suggestions.filter((s) => s.kind === 'event' && s.start_at);
  const knowledge = suggestions.filter(isKnowledge);

  const renderEditor = (s: Suggestion) => {
    const isEvent = s.kind === 'event' && !!s.start_at;
    if (isKnowledge(s)) {
      return (
        <div className={styles.editor}>
          {s.kind === 'person_note' && (
            <label>
              <span>Person</span>
              <input className="input" value={s.person || ''} maxLength={NAME_MAX} onChange={(e) => patch(s.id, { person: e.target.value, person_id: undefined })} />
            </label>
          )}
          <label>
            <span>{s.kind === 'memory' ? 'Was ich mir merke' : 'Notiz'}</span>
            <textarea className="input" rows={3} value={s.title} maxLength={s.kind === 'memory' ? MEMORY_MAX : NOTE_MAX} onChange={(e) => patch(s.id, { title: e.target.value })} />
          </label>
        </div>
      );
    }
    return (
          <div className={styles.editor}>
            <label>
              <span>Titel</span>
              <input className="input" value={s.title} onChange={(e) => patch(s.id, { title: e.target.value })} />
            </label>
            {isEvent ? (
              <div className={styles.editorRow}>
                <label>
                  <span>Beginn</span>
                  <input
                    className="input"
                    type="datetime-local"
                    value={toLocalInput(s.start_at)}
                    onChange={(e) => {
                      if (!e.target.value) return;
                      const start = new Date(e.target.value);
                      const len = s.start_at && s.end_at ? +new Date(s.end_at) - +new Date(s.start_at) : 3_600_000;
                      patch(s.id, { start_at: start.toISOString(), end_at: new Date(start.getTime() + len).toISOString() });
                    }}
                  />
                </label>
                <label>
                  <span>Dauer</span>
                  <select
                    className="input"
                    value={s.start_at && s.end_at ? Math.round((+new Date(s.end_at) - +new Date(s.start_at)) / 60000) : 60}
                    onChange={(e) => {
                      const m = Number(e.target.value);
                      patch(s.id, { end_at: new Date(new Date(s.start_at!).getTime() + m * 60_000).toISOString(), duration_min_minutes: m, duration_max_minutes: m });
                    }}
                  >
                    {[...new Set([...DURATIONS, s.duration_min_minutes])].sort((a, b) => a - b).map((m) => (
                      <option key={m} value={m}>{durationLabel(m, m)}</option>
                    ))}
                  </select>
                </label>
                <label>
                  <span>Ort</span>
                  <input className="input" value={s.location || ''} onChange={(e) => patch(s.id, { location: e.target.value })} />
                </label>
              </div>
            ) : (
              <div className={styles.editorRow}>
                <label>
                  <span>Dauer</span>
                  <select
                    className="input"
                    value={s.duration_max_minutes}
                    onChange={(e) => {
                      const m = Number(e.target.value);
                      patch(s.id, { duration_min_minutes: m, duration_max_minutes: m });
                    }}
                  >
                    {[...new Set([...DURATIONS, s.duration_max_minutes])].sort((a, b) => a - b).map((m) => (
                      <option key={m} value={m}>{durationLabel(m, m)}</option>
                    ))}
                  </select>
                </label>
                <label>
                  <span>Frist</span>
                  <input
                    className="input"
                    type="date"
                    value={s.due_at ? toLocalInput(s.due_at).slice(0, 10) : ''}
                    onChange={(e) => patch(s.id, { due_at: e.target.value ? new Date(`${e.target.value}T12:00:00`).toISOString() : undefined })}
                  />
                </label>
                <label>
                  <span>Wichtigkeit</span>
                  <select className="input" value={s.importance} onChange={(e) => patch(s.id, { importance: e.target.value as Suggestion['importance'] })}>
                    <option value="high">wichtig</option>
                    <option value="medium">normal</option>
                    <option value="low">unwichtig</option>
                  </select>
                </label>
              </div>
            )}
            {!isEvent && (
              <button className={styles.textButton} onClick={() => {
                const start = new Date();
                start.setDate(start.getDate() + 1);
                start.setHours(9, 0, 0, 0);
                patch(s.id, { kind: 'event', start_at: start.toISOString(), end_at: new Date(start.getTime() + 3_600_000).toISOString() });
              }}>
                Doch ein Termin?
              </button>
            )}
            {isEvent && (
              <button className={styles.textButton} onClick={() => patch(s.id, { kind: 'task', start_at: undefined, end_at: undefined })}>
                Doch ein To-do?
              </button>
            )}
          </div>
    );
  };

  const renderCard = (s: Suggestion) => {
    const isEditing = editing === s.id;
    return (
      <li key={s.id} className={`${styles.card} ${cardClass(s)}`}>
        <div className={styles.cardRow}>
          <div className={styles.cardMain}>
            <span className={styles.kind}>{kindLabel(s)}</span>
            <strong className={styles.title}>{s.title}</strong>
            <span className={styles.meta}>{summary(s).join(' · ')}</span>
          </div>
          <div className={styles.actions}>
            <button className={styles.accept} onClick={() => accept(s)} disabled={busyId === s.id} aria-label={`„${s.title}“ übernehmen`} title="Übernehmen">
              <IconCheck size={16} />
            </button>
            <button className={styles.icon} onClick={() => (sheet ? setSheet({ edit: s.id }) : setEditing(isEditing ? null : s.id))} aria-label={`„${s.title}“ bearbeiten`} aria-expanded={isEditing} title="Bearbeiten">
              <IconPencil size={16} />
            </button>
            <button className={styles.icon} onClick={() => drop(s.id)} aria-label={`„${s.title}“ verwerfen`} title="Verwerfen">
              <IconX size={16} />
            </button>
          </div>
        </div>

        {isEditing && renderEditor(s)}
      </li>
    );
  };

  return (
    <div className={styles.page}>
      <section className={styles.chat} aria-label="Chat">
        <div className={styles.head}>
          <h1>Assistent</h1>
          <div className={styles.headActions}>
            {messages.length > 0 && (
              <button className={styles.textButton} onClick={clearChat}>Verlauf löschen</button>
            )}
            <Link to="/wissen" className={styles.headLink} aria-label="Wissen: was ich mir merke und deine Personen" title="Wissen">
              <IconBook size={18} />
              <span>Wissen</span>
            </Link>
          </div>
        </div>

        <div className={styles.messages} ref={listRef} onScroll={onListScroll}>
          {messages.length === 0 && (
            <div className={styles.empty}>
              <p>Erzähl einfach, was ansteht.</p>
              <p className={styles.emptyHint}>„Muss noch die Steuer machen und Do um 14 Uhr Wohnung anschauen“ wird zu einem To-do und einem Termin. Einfach reden geht auch, dann schlage ich nichts vor. Was ich mir über dich oder andere merken soll, schlage ich dir ebenfalls vor.</p>
            </div>
          )}
          {messages.map((m) => {
            const open = m.role === 'assistant' ? suggestions.filter((s) => s.msg_id === m.id) : [];
            return (
              <div key={m.id} className={m.role === 'user' ? styles.userRow : styles.botRow}>
                <div className={m.role === 'user' ? styles.userBubble : styles.botBubble}>{m.content}</div>
                {(open.length > 0 || (m.done?.length ?? 0) > 0) && (
                  <div className={styles.inline}>
                    {inOrder(m, open).map((x) =>
                      'source' in x ? (
                      <InlineCard
                        key={x.id}
                        s={x}
                        busy={busyId === x.id}
                        onAccept={() => accept(x)}
                        onDrop={() => drop(x.id)}
                        onEdit={() => setSheet({ edit: x.id })}
                      />
                    ) : (() => { const d = x; return (
                      <div key={d.id} className={styles.doneLine}>
                        <IconCheck size={14} />
                        <span className={styles.doneText}>
                          <strong>{d.title}</strong>
                          {d.kind === 'event' ? ' im Kalender' : d.kind === 'memory' ? ' gemerkt' : d.kind === 'person_note' ? ` bei ${d.person || 'der Person'} notiert` : d.placed ? ` eingeplant ${d.placed}` : ' in Aufgaben'}
                        </span>
                        {d.kind === 'task' && !d.placed && d.taskId && (
                          <button className={styles.doneAction} disabled={placing} onClick={() => placeToday({ id: d.taskId!, title: d.title, minutes: d.minutes || 30 }, d.id)}>
                            Heute einplanen
                          </button>
                        )}
                      </div>
                    ); })())}
                  </div>
                )}
              </div>
            );
          })}
          {sending && (
            <div className={styles.botRow}>
              <div className={`${styles.botBubble} ${styles.typing}`} aria-label="Assistent schreibt">
                <span /><span /><span />
              </div>
            </div>
          )}
          <div ref={bottomRef} />
        </div>
        <div className={styles.jumpWrap}>
          {!atBottom && messages.length > 0 && (
            <button className={styles.jump} onClick={() => { stick.current = true; toBottom(); }} aria-label="Zum Ende des Verlaufs">
              <IconArrowUp size={16} />
            </button>
          )}
        </div>

        {error && <p className={styles.error} role="alert">{error}</p>}

        {orphans.length > 0 && (
          <button className={styles.pill} onClick={() => setSheet('list')}>
            {orphans.length} {orphans.length === 1 ? 'offener Vorschlag' : 'offene Vorschläge'}
          </button>
        )}

        <form
          className={styles.composer}
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                send();
              }
            }}
            ref={inputRef}
            placeholder="Was steht an?"
            rows={1}
            maxLength={4000}
            aria-label="Nachricht"
          />
          <MicButton onText={(t) => setInput((cur) => (cur ? `${cur} ${t}` : t))} onError={setError} />
          <button
            className={styles.send}
            type="submit"
            disabled={sending || !input.trim()}
            aria-label="Senden"
            // keep the keyboard open: tapping the button must not take the focus away from the input
            onMouseDown={(e) => e.preventDefault()}
          >
            <IconArrowUp size={18} />
          </button>
        </form>
      </section>

      <aside className={styles.panel} aria-label="Vorschläge">
        <div className={styles.panelHead}>
          <h2>Vorschläge</h2>
          {suggestions.length > 0 && <span className={styles.count}>{suggestions.length}</span>}
        </div>

        {suggestions.length === 0 ? (
          <p className={styles.panelEmpty}>
            Was ich aus dem Gespräch erkenne, landet hier. Übernommene To-dos gehen in <Link to="/tasks">Aufgaben</Link>, ein Termin in deinen Kalender und was ich mir merken soll in <Link to="/wissen">Wissen</Link>.
          </p>
        ) : (
          <>
            {tasks.length > 0 && (
              <>
                <h3 className={styles.group}>To-dos</h3>
                <ul className={styles.list}>{tasks.map(renderCard)}</ul>
              </>
            )}
            {events.length > 0 && (
              <>
                <h3 className={styles.group}>Termine</h3>
                <ul className={styles.list}>{events.map(renderCard)}</ul>
              </>
            )}
            {knowledge.length > 0 && (
              <>
                <h3 className={styles.group}>Merken</h3>
                <ul className={styles.list}>{knowledge.map(renderCard)}</ul>
              </>
            )}
            {suggestions.length > 1 && (
              <button className={styles.textButton} onClick={() => window.confirm('Alle Vorschläge verwerfen?') && setSugg([])}>
                Alle verwerfen
              </button>
            )}
          </>
        )}
      </aside>

      {sheet && (
        <div className={styles.sheetBackdrop} onClick={() => setSheet(null)}>
          <div className={styles.sheet} role="dialog" aria-modal="true" aria-label="Vorschläge" onClick={(e) => e.stopPropagation()}>
            <div className={styles.sheetGrip} aria-hidden="true" />
            {sheet === 'list' ? (
              <>
                <h2 className={styles.sheetTitle}>Offene Vorschläge</h2>
                <ul className={styles.list}>{orphans.map(renderCard)}</ul>
              </>
            ) : (
              (() => {
                const s = suggestions.find((x) => x.id === sheet.edit);
                if (!s) return <p className={styles.panelEmpty}>Der Vorschlag ist schon erledigt.</p>;
                return (
                  <>
                    <h2 className={styles.sheetTitle}>{s.kind === 'event' && s.start_at ? 'Termin bearbeiten' : s.kind === 'memory' ? 'Merken bearbeiten' : s.kind === 'person_note' ? 'Notiz bearbeiten' : 'To-do bearbeiten'}</h2>
                    {renderEditor(s)}
                    <div className={styles.sheetActions}>
                      <button className={styles.sheetSecondary} onClick={() => { drop(s.id); setSheet(null); }}>Verwerfen</button>
                      <button className={styles.sheetPrimary} onClick={() => accept(s)} disabled={busyId === s.id}>Übernehmen</button>
                    </div>
                  </>
                );
              })()
            )}
          </div>
        </div>
      )}

      {toast && (
        <div className={styles.toast} role="status">
          <span>{toast.text}</span>
          {toast.plan && (
            <button className={styles.toastAction} onClick={() => placeToday(toast.plan!)} disabled={placing}>
              {placing ? 'Plane …' : 'Heute einplanen'}
            </button>
          )}
        </div>
      )}
    </div>
  );
};

/**
 * A proposal right under the assistant's reply. Tap = edit, buttons or swipe:
 * right takes it over, left drops it.
 */
const InlineCard: React.FC<{ s: Suggestion; busy: boolean; onAccept: () => void; onDrop: () => void; onEdit: () => void }> = ({ s, busy, onAccept, onDrop, onEdit }) => {
  const [dx, setDx] = useState(0);
  const start = useRef<{ x: number; y: number; id: number } | null>(null);
  const moved = useRef(false);
  const LIMIT = 90;

  const onPointerDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('button')) return;
    start.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
    moved.current = false;
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!start.current || start.current.id !== e.pointerId) return;
    const x = e.clientX - start.current.x;
    const y = e.clientY - start.current.y;
    if (!moved.current && Math.abs(x) > 10 && Math.abs(x) > Math.abs(y)) {
      moved.current = true;
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    }
    if (moved.current) setDx(Math.max(-140, Math.min(140, x)));
  };
  const onPointerUp = () => {
    if (!start.current) return;
    const d = dx;
    start.current = null;
    setDx(0);
    if (!moved.current) return onEdit();
    if (d > LIMIT) onAccept();
    else if (d < -LIMIT) onDrop();
  };

  return (
    <div className={styles.swipeWrap}>
      <div className={`${styles.swipeHint} ${dx > 0 ? styles.swipeYes : styles.swipeNo}`} aria-hidden="true" style={{ opacity: Math.min(1, Math.abs(dx) / LIMIT) }}>
        {dx > 0 ? <><IconCheck size={16} /> Übernehmen</> : <>Verwerfen <IconX size={16} /></>}
      </div>
      <div
        className={`${styles.inlineCard} ${cardClass(s)}`}
        style={{ transform: dx ? `translateX(${dx}px)` : undefined, transition: dx ? 'none' : undefined }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => { start.current = null; setDx(0); }}
      >
        <div
          className={styles.inlineMain}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onEdit())}
          aria-label={`„${s.title}“ bearbeiten`}
        >
          <span className={styles.kind}>{kindLabel(s)}</span>
          <strong className={styles.title}>{s.title}</strong>
          <span className={styles.meta}>{summary(s).join(' · ')}</span>
        </div>
        <button className={styles.inlineDrop} onClick={onDrop} aria-label={`„${s.title}“ verwerfen`}>
          <IconX size={18} />
        </button>
        <button className={styles.inlineAccept} onClick={onAccept} disabled={busy} aria-label={`„${s.title}“ übernehmen`}>
          <IconCheck size={18} />
        </button>
      </div>
    </div>
  );
};
