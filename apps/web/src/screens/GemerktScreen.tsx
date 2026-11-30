/**
 * Gemerkt: what you saved from Instagram & Co. (or typed here) to do some day.
 * One tap turns an entry into a normal to-do, which DayFlow then plans into a free slot.
 */
import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/authContext';
import { IconArrowLeft, IconCheck, IconPencil, IconX } from '../components/Icons';
import { type SavedItem, SOURCE_LABEL, NOTE_MAX, listSaved, addSaved, updateSaved, deleteSaved, savedToTask } from '../utils/saved';
import w from './WissenScreen.module.css';
import styles from './GemerktScreen.module.css';

const DURATIONS = [15, 30, 60, 120];
const durationText = (m: number) => (m >= 60 ? `${m / 60} h` : `${m} min`);
const dateLabel = (iso: string) => (iso ? new Date(iso).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' }) : '');

export const GemerktScreen: React.FC = () => {
  const { firebaseUser } = useAuth();
  const uid = firebaseUser?.uid || '';
  const [items, setItems] = useState<SavedItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState('');
  const [planning, setPlanning] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id: string; note: string } | null>(null);

  useEffect(() => {
    if (!uid) return;
    let gone = false;
    listSaved(uid)
      .then((list) => !gone && setItems(list))
      .catch(() => !gone && setError('Konnte deine gemerkten Sachen nicht laden. Versuch es gleich nochmal.'));
    return () => {
      gone = true;
    };
  }, [uid]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      await fn();
    } catch (e: any) {
      setError(e?.message && !/firebase|permission/i.test(e.message) ? e.message : 'Hat nicht geklappt, bitte nochmal versuchen.');
    } finally {
      setBusy(false);
    }
  };

  const put = (item: SavedItem) => setItems((list) => [item, ...(list || []).filter((x) => x.id !== item.id)].sort((a, b) => b.created_at.localeCompare(a.created_at)));

  const add = (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    run(async () => {
      put(await addSaved(uid, text));
      setText('');
    });
  };

  const toTask = (item: SavedItem, minutes: number) =>
    run(async () => {
      put(await savedToTask(uid, item, minutes, firebaseUser));
      setPlanning(null);
      setInfo(`„${item.note}“ steht jetzt in deinen Aufgaben (${durationText(minutes)}) und wird in eine freie Lücke geplant.`);
    });

  const setStatus = (item: SavedItem, status: SavedItem['status']) => run(async () => put(await updateSaved(uid, item, { status })));

  const saveEdit = (item: SavedItem) =>
    run(async () => {
      if (!editing?.note.trim()) return;
      put(await updateSaved(uid, item, { note: editing.note }));
      setEditing(null);
    });

  const remove = (item: SavedItem) => {
    if (!window.confirm(`„${item.note}“ löschen?`)) return;
    run(async () => {
      await deleteSaved(uid, item.id);
      setItems((list) => (list || []).filter((x) => x.id !== item.id));
    });
  };

  const open = (items || []).filter((i) => i.status === 'open');
  const done = (items || []).filter((i) => i.status === 'done');

  const title = (i: SavedItem, className?: string) =>
    i.url ? (
      <a className={styles.link} href={i.url} target="_blank" rel="noopener noreferrer" title="Ansehen">
        <p className={`${w.text} ${className || ''}`}>{i.note}</p>
      </a>
    ) : (
      <p className={`${w.text} ${className || ''}`}>{i.note}</p>
    );

  const meta = (i: SavedItem) => (
    <p className={w.meta}>
      {i.url && i.source ? (
        <a className={styles.link} href={i.url} target="_blank" rel="noopener noreferrer">
          <span className={styles.linkLabel}>{SOURCE_LABEL[i.source]} ansehen</span>
        </a>
      ) : (
        'selbst notiert'
      )}
      {i.created_at ? ` · ${dateLabel(i.created_at)}` : ''}
    </p>
  );

  return (
    <div className={w.page}>
      <Link to="/tasks" className={w.back}>
        <IconArrowLeft size={16} /> Aufgaben
      </Link>
      <h1 className={w.h1}>Gemerkt</h1>
      <p className={w.intro}>
        Was du irgendwann machen willst, z. B. aus Instagram. Hast du Zeit, mach mit einem Tipp eine Aufgabe daraus, DayFlow plant sie dann in eine freie Lücke.
      </p>

      {error && <p className={w.error} role="alert">{error}</p>}
      {info && <p className={w.hint} role="status">{info}</p>}

      <section className={w.section} aria-labelledby="add-h">
        <div className={w.sectionHead}>
          <h2 id="add-h">Neu merken</h2>
        </div>
        <form className={styles.addRow} onSubmit={add}>
          <label htmlFor="new-saved" className="visually-hidden">Was willst du daraus machen? Ein Link darf dabei sein.</label>
          <input
            id="new-saved"
            className="input"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="z. B. Pasta nachkochen https://instagram.com/…"
            maxLength={NOTE_MAX + 2000}
          />
          <div className={styles.addActions}>
            <button className="button" type="submit" disabled={busy || !text.trim()}>Merken</button>
          </div>
        </form>
        <p className={w.hint}>
          Direkt aus Instagram geht es mit dem Kurzbefehl: <Link to="/settings#merken">Einstellungen → Merken</Link>.
        </p>
      </section>

      <section className={w.section} aria-labelledby="open-h">
        <div className={w.sectionHead}>
          <h2 id="open-h">Irgendwann machen</h2>
          {!!open.length && <span className={w.count}>{open.length}</span>}
        </div>
        {items === null && !error && <p className={w.muted}>Wird geladen …</p>}
        {items !== null && open.length === 0 && <p className={w.muted}>Gerade nichts offen. Teil ein Reel mit dem Kurzbefehl oder schreib oben etwas rein.</p>}
        {!!open.length && (
          <ul className={w.list}>
            {open.map((i) => (
              <React.Fragment key={i.id}>
                <li className={w.row}>
                  {editing?.id === i.id ? (
                    <form className={w.editForm} onSubmit={(e) => { e.preventDefault(); saveEdit(i); }}>
                      <label htmlFor={`saved-${i.id}`} className="visually-hidden">Text bearbeiten</label>
                      <textarea id={`saved-${i.id}`} className="input" rows={2} value={editing.note} maxLength={NOTE_MAX} onChange={(e) => setEditing({ id: i.id, note: e.target.value })} autoFocus />
                      <div className={w.editActions}>
                        <button type="button" className="button secondary" onClick={() => setEditing(null)}>Abbrechen</button>
                        <button type="submit" className="button" disabled={busy || !editing.note.trim()}>Speichern</button>
                      </div>
                    </form>
                  ) : (
                    <>
                      <div className={w.rowText}>
                        {title(i)}
                        {meta(i)}
                      </div>
                      <button
                        className={w.iconBtn}
                        onClick={() => setPlanning((p) => (p === i.id ? null : i.id))}
                        aria-expanded={planning === i.id}
                        aria-label={`„${i.note}“ als Aufgabe anlegen`}
                        title="Als Aufgabe anlegen"
                      >
                        <IconCheck size={16} />
                      </button>
                      <button className={w.iconBtn} onClick={() => setEditing({ id: i.id, note: i.note })} aria-label={`„${i.note}“ bearbeiten`} title="Bearbeiten">
                        <IconPencil size={16} />
                      </button>
                      <button className={w.iconBtn} onClick={() => remove(i)} disabled={busy} aria-label={`„${i.note}“ löschen`} title="Löschen">
                        <IconX size={16} />
                      </button>
                    </>
                  )}
                </li>
                {planning === i.id && (
                  <li className={styles.toTask} aria-label="Als Aufgabe anlegen">
                    <span>Als Aufgabe, ungefähr:</span>
                    {DURATIONS.map((m) => (
                      <button key={m} className={styles.chip} onClick={() => toTask(i, m)} disabled={busy}>{durationText(m)}</button>
                    ))}
                    <button className={styles.chip} onClick={() => { setPlanning(null); setStatus(i, 'done'); }} disabled={busy}>Schon gemacht</button>
                  </li>
                )}
              </React.Fragment>
            ))}
          </ul>
        )}
      </section>

      {!!done.length && (
        <section className={w.section}>
          <details className={styles.done}>
            <summary>Erledigt ({done.length})</summary>
            <ul className={w.list}>
              {done.map((i) => (
                <li key={i.id} className={w.row}>
                  <div className={w.rowText}>
                    {title(i, styles.doneText)}
                    <p className={w.meta}>{i.task_id ? 'als Aufgabe angelegt' : 'erledigt'}{i.created_at ? ` · gemerkt ${dateLabel(i.created_at)}` : ''}</p>
                  </div>
                  <button className={w.iconBtn} onClick={() => setStatus(i, 'open')} disabled={busy} aria-label={`„${i.note}“ wieder öffnen`} title="Wieder öffnen">
                    <IconArrowLeft size={16} />
                  </button>
                  <button className={w.iconBtn} onClick={() => remove(i)} disabled={busy} aria-label={`„${i.note}“ löschen`} title="Löschen">
                    <IconX size={16} />
                  </button>
                </li>
              ))}
            </ul>
          </details>
        </section>
      )}
    </div>
  );
};
