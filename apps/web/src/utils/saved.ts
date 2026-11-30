/**
 * Gemerkt (users/{uid}/saved): links and ideas to do later.
 * Mostly saved from Instagram & Co. by the Kurzbefehl (api/capture.ts), or typed in the app.
 * Stored in Firestore only, like Wissen.
 */
import type { Task } from '@make-now/core';
import type { User as FirebaseUser } from 'firebase/auth';
import { getDb } from '../firebase/firebaseConfig';
import { saveTask } from '../storage';
import { uuid } from '../utils';

export const NOTE_MAX = 300;
export type SavedSource = 'instagram' | 'tiktok' | 'youtube' | 'pinterest' | 'web';

export interface SavedItem {
  id: string;
  note: string;
  url?: string;
  source?: SavedSource;
  status: 'open' | 'done';
  via: 'shortcut' | 'app';
  created_at: string;
  task_id?: string;
}

export const SOURCE_LABEL: Record<SavedSource, string> = {
  instagram: 'Instagram',
  tiktok: 'TikTok',
  youtube: 'YouTube',
  pinterest: 'Pinterest',
  web: 'Link',
};

async function fs() {
  const db = await getDb();
  const m = await import('firebase/firestore');
  return { db, ...m };
}

const byNewest = (a: SavedItem, b: SavedItem) => b.created_at.localeCompare(a.created_at);

/** Only http(s) links are ever opened (never javascript: or data:, even from old or hand-edited entries) */
export const safeHref = (url?: string) => (url && /^https?:\/\//i.test(url) ? url : undefined);

export async function listSaved(uid: string): Promise<SavedItem[]> {
  const { db, collection, getDocs } = await fs();
  const snap = await getDocs(collection(db, `users/${uid}/saved`));
  const list: SavedItem[] = [];
  snap.forEach((d: any) => {
    const x = d.data();
    if (typeof x?.note !== 'string') return;
    list.push({
      id: d.id,
      note: x.note,
      url: typeof x.url === 'string' ? safeHref(x.url) : undefined,
      source: x.source,
      status: x.status === 'done' ? 'done' : 'open',
      via: x.via === 'shortcut' ? 'shortcut' : 'app',
      created_at: typeof x.created_at === 'string' ? x.created_at : '',
      task_id: typeof x.task_id === 'string' ? x.task_id : undefined,
    });
  });
  return list.sort(byNewest);
}

/** Same rules as the server: first http(s) link, without the tracking part Instagram/TikTok add */
export function splitInput(text: string): { note: string; url?: string } {
  const m = text.match(/https?:\/\/[^\s<>"']+/i);
  let url: string | undefined;
  if (m) {
    try {
      const u = new URL(m[0]);
      const host = u.hostname.replace(/^www\.|^m\./, '');
      if (host === 'instagram.com' || host.endsWith('tiktok.com')) u.search = '';
      u.hash = '';
      url = u.href;
    } catch {
      url = undefined;
    }
  }
  const note = (m ? text.replace(m[0], '') : text).replace(/\s+/g, ' ').trim().slice(0, NOTE_MAX);
  return { note, url };
}

export function sourceOf(url: string): SavedSource {
  try {
    const host = new URL(url).hostname.replace(/^www\.|^m\./, '');
    if (host === 'instagram.com' || host === 'instagr.am') return 'instagram';
    if (host.endsWith('tiktok.com')) return 'tiktok';
    if (host === 'youtu.be' || host.endsWith('youtube.com')) return 'youtube';
    if (host.startsWith('pinterest.') || host === 'pin.it') return 'pinterest';
  } catch {
    /* not a link */
  }
  return 'web';
}

export async function addSaved(uid: string, text: string, link?: string): Promise<SavedItem> {
  const parsed = splitInput(`${text} ${link || ''}`);
  const url = parsed.url;
  const note = parsed.note || (url ? 'Link ansehen' : '');
  if (!note) throw new Error('Schreib kurz, was du daraus machen willst.');
  const item: SavedItem = {
    id: uuid(),
    note,
    ...(url ? { url, source: sourceOf(url) } : {}),
    status: 'open',
    via: 'app',
    created_at: new Date().toISOString(),
  };
  await writeSaved(uid, item);
  return item;
}

async function writeSaved(uid: string, item: SavedItem) {
  const { db, doc, setDoc } = await fs();
  const { id, ...data } = item;
  await setDoc(doc(db, `users/${uid}/saved/${id}`), Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined)));
}

export async function updateSaved(uid: string, item: SavedItem, patch: Partial<Pick<SavedItem, 'note' | 'status' | 'task_id'>>): Promise<SavedItem> {
  const next = { ...item, ...patch, note: (patch.note ?? item.note).replace(/\s+/g, ' ').trim().slice(0, NOTE_MAX) };
  if (!next.note) throw new Error('Der Text darf nicht leer sein.');
  await writeSaved(uid, next);
  return next;
}

export async function deleteSaved(uid: string, id: string): Promise<void> {
  const { db, doc, deleteDoc } = await fs();
  await deleteDoc(doc(db, `users/${uid}/saved/${id}`));
}

/** Becomes a normal to-do (planned into a free slot like every task); the item is marked done and remembers the task. */
export async function savedToTask(uid: string, item: SavedItem, minutes: number, firebaseUser: FirebaseUser | null): Promise<SavedItem> {
  const now = new Date();
  const task: Task = {
    id: uuid(),
    title: item.note.slice(0, 200),
    status: 'open',
    created_at: now,
    updated_at: now,
    duration_min_minutes: minutes,
    duration_max_minutes: minutes,
    estimation_source: 'user_override',
    importance: 'low',
    ...(item.url ? { notes: item.url } : {}),
  };
  await saveTask(uid, task, firebaseUser);
  return updateSaved(uid, item, { status: 'done', task_id: task.id });
}
