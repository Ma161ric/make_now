/**
 * Your own AI key ("bring your own key").
 *
 * Users can add their own Groq or Anthropic key in the settings. DayFlow then sends their
 * requests with that key (their account, their limits, their costs) instead of the app's key,
 * which only covers a small free quota per day.
 *
 * The key is stored only on the server, in ai_keys/{uid} (no client access, see firestore.rules),
 * encrypted with AES-256-GCM. The encryption key comes from AI_KEY_SECRET and never sits next
 * to the data, so a leaked database copy alone does not reveal any key.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { db, HttpError } from './firebaseAdmin.js';

export type AiProvider = 'groq' | 'anthropic';
export interface UserKey {
  provider: AiProvider;
  key: string;
}
export interface UserKeyInfo {
  provider: AiProvider;
  last4: string;
  added_at: string;
}

export const PROVIDERS: Record<AiProvider, { label: string; pattern: RegExp }> = {
  groq: { label: 'Groq', pattern: /^gsk_[A-Za-z0-9]{20,200}$/ },
  anthropic: { label: 'Anthropic', pattern: /^sk-ant-[A-Za-z0-9_-]{20,250}$/ },
};

const docPath = (uid: string) => `ai_keys/${uid}`;

function secretKey(): Buffer {
  const secret = process.env.AI_KEY_SECRET;
  if (!secret || secret.length < 32) throw new HttpError(503, 'Eigene KI-Schlüssel sind auf diesem Server noch nicht eingerichtet.');
  return createHash('sha256').update(secret).digest();
}

/** iv.tag.ciphertext, each base64url */
export function encryptKey(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', secretKey(), iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((b) => b.toString('base64url')).join('.');
}

export function decryptKey(sealed: string): string {
  const [iv, tag, data] = sealed.split('.').map((p) => Buffer.from(p, 'base64url'));
  if (!iv || !tag || !data) throw new Error('broken key record');
  const decipher = createDecipheriv('aes-256-gcm', secretKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
}

/** Trims and checks the shape of a pasted key; throws 400 with a readable message. */
export function normalizeKey(provider: unknown, key: unknown): UserKey {
  if (provider !== 'groq' && provider !== 'anthropic') throw new HttpError(400, 'Anbieter: Groq oder Anthropic');
  const k = typeof key === 'string' ? key.trim() : '';
  if (!PROVIDERS[provider].pattern.test(k)) {
    throw new HttpError(400, provider === 'groq' ? 'Das sieht nicht nach einem Groq-Schlüssel aus (beginnt mit gsk_).' : 'Das sieht nicht nach einem Anthropic-Schlüssel aus (beginnt mit sk-ant-).');
  }
  return { provider, key: k };
}

/** Asks the provider whether the key works (lists models, costs nothing). */
export async function testKey({ provider, key }: UserKey): Promise<void> {
  const res =
    provider === 'groq'
      ? await fetch('https://api.groq.com/openai/v1/models', { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(10_000) })
      : await fetch('https://api.anthropic.com/v1/models?limit=1', {
          headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' },
          signal: AbortSignal.timeout(10_000),
        });
  if (res.ok) return;
  if (res.status === 401 || res.status === 403) throw new HttpError(400, `${PROVIDERS[provider].label} kennt diesen Schlüssel nicht. Prüf, ob du ihn vollständig kopiert hast.`);
  throw new HttpError(502, `${PROVIDERS[provider].label} ist gerade nicht erreichbar. Versuch es gleich nochmal.`);
}

export async function saveUserKey(uid: string, userKey: UserKey): Promise<UserKeyInfo> {
  const info: UserKeyInfo = { provider: userKey.provider, last4: userKey.key.slice(-4), added_at: new Date().toISOString() };
  await db().doc(docPath(uid)).set({ ...info, sealed: encryptKey(userKey.key) });
  return info;
}

export async function deleteUserKey(uid: string): Promise<void> {
  await db().doc(docPath(uid)).delete();
}

/** What the settings may show: provider and the last 4 characters, never the key */
export async function userKeyInfo(uid: string): Promise<UserKeyInfo | null> {
  const d = (await db().doc(docPath(uid)).get()).data() as (UserKeyInfo & { sealed?: string }) | undefined;
  return d?.provider ? { provider: d.provider, last4: d.last4, added_at: d.added_at } : null;
}

/** The user's own key for an AI call, or null (then the app key with the free quota is used). */
export async function loadUserKey(uid: string): Promise<UserKey | null> {
  const d = (await db().doc(docPath(uid)).get()).data() as { provider?: AiProvider; sealed?: string } | undefined;
  if (!d?.provider || !d.sealed) return null;
  try {
    return { provider: d.provider, key: decryptKey(d.sealed) };
  } catch (e) {
    // AI_KEY_SECRET changed or missing: behave as if there was no key, the user can add it again
    console.warn('[aiKeys] cannot decrypt key of', uid, (e as Error).message);
    return null;
  }
}
