/**
 * AI requests per user and day (one counter document ai_usage/{uid}_{date}, UTC day).
 *
 * - Without an own key, chat, notes and voice share a small free quota on the app's key
 *   (FREE_AI_DAILY_LIMIT, default 20): that is what DayFlow pays for.
 * - With an own key there is no free quota, only the per-kind limits that protect the server
 *   (CHAT_DAILY_LIMIT, EXTRACT_DAILY_LIMIT, TRANSCRIBE_DAILY_LIMIT).
 * - Before the e-mail is confirmed: at most UNVERIFIED_AI_LIMIT in total, own key or not.
 */
import { FieldValue } from 'firebase-admin/firestore';
import { db, HttpError, UNVERIFIED_AI_LIMIT, unverifiedHint } from './firebaseAdmin.js';

export type AiKind = 'chat' | 'extract' | 'transcribe';
export type AiUsage = Partial<Record<AiKind, number>>;

export const FREE_AI_DAILY_LIMIT = () => Number(process.env.FREE_AI_DAILY_LIMIT || 20);
const KIND_LIMIT: Record<AiKind, () => number> = {
  chat: () => Number(process.env.CHAT_DAILY_LIMIT || 150),
  extract: () => Number(process.env.EXTRACT_DAILY_LIMIT || 100),
  transcribe: () => Number(process.env.TRANSCRIBE_DAILY_LIMIT || 60),
};
const KIND_TEXT: Record<AiKind, string> = {
  chat: 'Tageslimit für den Chat erreicht, morgen geht es weiter.',
  extract: 'Tageslimit erreicht, morgen geht es weiter.',
  transcribe: 'Tageslimit für Spracheingabe erreicht, morgen geht es weiter.',
};

export const total = (u: AiUsage) => (u.chat ?? 0) + (u.extract ?? 0) + (u.transcribe ?? 0);

export const freeQuotaText = (limit: number) =>
  `Dein Gratis-Kontingent für heute ist aufgebraucht (${limit} KI-Anfragen). Morgen geht es weiter, oder du trägst unter Einstellungen → KI deinen eigenen Schlüssel ein.`;

/** Why this request (already counted in `usage`) is over a limit, or null. Pure, for tests. */
export function quotaProblem(usage: AiUsage, kind: AiKind, opts: { verified: boolean; ownKey: boolean }): string | null {
  if ((usage[kind] ?? 0) > KIND_LIMIT[kind]()) return KIND_TEXT[kind];
  if (!opts.verified && total(usage) > UNVERIFIED_AI_LIMIT) return unverifiedHint;
  if (!opts.ownKey && total(usage) > FREE_AI_DAILY_LIMIT()) return freeQuotaText(FREE_AI_DAILY_LIMIT());
  return null;
}

const today = () => new Date().toISOString().slice(0, 10);

/** Counts one request and throws 429 when it is over a limit. */
export async function countAiRequest(uid: string, kind: AiKind, opts: { verified: boolean; ownKey: boolean }): Promise<void> {
  const date = today();
  const ref = db().doc(`ai_usage/${uid}_${date}`);
  await ref.set({ uid, date, [kind]: FieldValue.increment(1) }, { merge: true });
  const usage = ((await ref.get()).data() || {}) as AiUsage;
  const problem = quotaProblem(usage, kind, opts);
  if (problem) throw new HttpError(429, problem);
}

/** For the settings: requests today and the free quota */
export async function aiUsageToday(uid: string): Promise<{ used: number; free_limit: number }> {
  const usage = ((await db().doc(`ai_usage/${uid}_${today()}`).get()).data() || {}) as AiUsage;
  return { used: total(usage), free_limit: FREE_AI_DAILY_LIMIT() };
}
