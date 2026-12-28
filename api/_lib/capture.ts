/**
 * "Gemerkt": things you save from Instagram, TikTok, YouTube or any website to do later.
 *
 * The iPhone share sheet runs a Kurzbefehl (Shortcut) that asks "Was willst du daraus machen?"
 * and posts the link plus that sentence to /api/capture. The Shortcut cannot sign in with
 * Firebase, so it carries a personal capture token instead (like the calendar feed link):
 * random, shown once in the settings, stored only as SHA-256 hash, revocable at any time.
 *
 * Items live in users/{uid}/saved/{id}; the app reads and edits them directly.
 * Nothing is sent to an AI here, the video or picture is never downloaded.
 */
import { createHash, randomBytes } from 'node:crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { db, HttpError } from './firebaseAdmin.js';

export const NOTE_MAX = 300;
export const URL_MAX = 2000;
const DAILY_LIMIT = () => Number(process.env.CAPTURE_DAILY_LIMIT || 50);

export type SavedSource = 'instagram' | 'tiktok' | 'youtube' | 'pinterest' | 'web';
export interface SavedItem {
  note: string;
  url?: string;
  source?: SavedSource;
  status: 'open' | 'done';
  via: 'shortcut' | 'app';
  created_at: string;
}

export const newCaptureToken = () => `dfc_${randomBytes(24).toString('base64url')}`;
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export function sourceOf(url: string): SavedSource {
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase().replace(/^www\.|^m\./, '');
  } catch {
    return 'web';
  }
  if (host === 'instagram.com' || host === 'instagr.am') return 'instagram';
  if (host === 'tiktok.com' || host.endsWith('.tiktok.com')) return 'tiktok';
  if (host === 'youtube.com' || host === 'youtu.be' || host.endsWith('.youtube.com')) return 'youtube';
  if (host.startsWith('pinterest.') || host === 'pin.it') return 'pinterest';
  return 'web';
}

/**
 * First http(s) link in what the share sheet sent (some apps send "Schau mal: https://…"),
 * without the tracking part that Instagram/TikTok/YouTube Shorts append (it identifies who shared it).
 */
export function cleanUrl(input: unknown): string | undefined {
  if (typeof input !== 'string') return undefined;
  const m = input.match(/https?:\/\/[^\s<>"']+/i);
  if (!m) return undefined;
  let u: URL;
  try {
    u = new URL(m[0]);
  } catch {
    return undefined;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return undefined;
  const src = sourceOf(u.href);
  if (src === 'instagram' || src === 'tiktok') u.search = '';
  if (src === 'youtube') u.searchParams.delete('si');
  u.hash = '';
  const out = u.href;
  return out.length <= URL_MAX ? out : undefined;
}

export function cleanNote(input: unknown): string {
  return typeof input === 'string' ? input.replace(/\s+/g, ' ').trim().slice(0, NOTE_MAX) : '';
}

/** Validated item from a capture request; 400 when there is neither a link nor a sentence. */
export function captureFrom(body: unknown, via: SavedItem['via'], now = new Date()): SavedItem {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const url = cleanUrl(b.url) ?? cleanUrl(b.note);
  let note = cleanNote(b.note);
  if (url && note && note.includes(url)) note = cleanNote(note.replace(url, ''));
  if (!url && !note) throw new HttpError(400, 'Nichts zum Merken: Link oder ein Satz fehlt.');
  const source = url ? sourceOf(url) : undefined;
  return {
    note: note || (source && source !== 'web' ? `Von ${label(source)} ansehen` : 'Link ansehen'),
    ...(url ? { url, source } : {}),
    status: 'open',
    via,
    created_at: now.toISOString(),
  };
}

const label = (s: SavedSource) => ({ instagram: 'Instagram', tiktok: 'TikTok', youtube: 'YouTube', pinterest: 'Pinterest', web: 'Web' })[s];

/** Token in "Authorization: Bearer dfc_…" → user id, or 401 */
export async function uidForToken(header: unknown): Promise<string> {
  const raw = Array.isArray(header) ? header[0] : header;
  const token = typeof raw === 'string' ? raw.replace(/^Bearer\s+/i, '').trim() : '';
  if (!/^dfc_[A-Za-z0-9_-]{20,64}$/.test(token)) throw new HttpError(401, 'Zugang fehlt. Trag im Kurzbefehl deinen Merken-Schlüssel aus den DayFlow-Einstellungen ein.');
  const ref = db().doc(`capture_tokens/${hashToken(token)}`);
  const d = (await ref.get()).data() as { uid?: string } | undefined;
  if (!d?.uid) throw new HttpError(401, 'Dieser Merken-Schlüssel gilt nicht mehr. Erzeug in den DayFlow-Einstellungen einen neuen.');
  await ref.set({ last_used_at: new Date().toISOString() }, { merge: true });
  return d.uid;
}

export async function saveCaptured(uid: string, item: SavedItem): Promise<string> {
  const date = item.created_at.slice(0, 10);
  const usage = db().doc(`ai_usage/${uid}_${date}`); // same per-day document, own counter (no AI involved)
  await usage.set({ uid, date, capture: FieldValue.increment(1) }, { merge: true });
  if ((((await usage.get()).data() || {}).capture ?? 0) > DAILY_LIMIT()) throw new HttpError(429, 'Für heute ist genug gemerkt, morgen geht es weiter.');
  const ref = db().collection(`users/${uid}/saved`).doc();
  await ref.set(item);
  return ref.id;
}

async function tokensOf(uid: string) {
  return (await db().collection('capture_tokens').where('uid', '==', uid).get()).docs;
}

/** New token for the Kurzbefehl; every older one stops working. Returned once, stored only as hash. */
export async function createCaptureToken(uid: string): Promise<{ token: string; created_at: string }> {
  await deleteCaptureTokens(uid);
  const token = newCaptureToken();
  const created_at = new Date().toISOString();
  await db().doc(`capture_tokens/${hashToken(token)}`).set({ uid, created_at });
  return { token, created_at };
}

export async function deleteCaptureTokens(uid: string): Promise<void> {
  await Promise.all((await tokensOf(uid)).map((d: any) => db().doc(`capture_tokens/${d.id}`).delete()));
}

export async function captureTokenInfo(uid: string): Promise<{ created_at: string; last_used_at: string | null } | null> {
  const [d] = await tokensOf(uid);
  if (!d) return null;
  const x = d.data() as { created_at?: string; last_used_at?: string };
  return { created_at: x.created_at || '', last_used_at: x.last_used_at || null };
}
