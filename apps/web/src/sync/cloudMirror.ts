/**
 * Keeps a few localStorage entries the same on every device of a user.
 *
 * localStorage stays the fast copy the screens read and write synchronously (and works offline);
 * each entry is mirrored to one Firestore document users/{uid}/sync/{name}. The newer side wins:
 * every local change gets a timestamp, the document carries the timestamp of the last upload.
 *
 * Screens write localStorage as before and then call cloudSave(name). When another device
 * changed an entry, the new value lands in localStorage and the entry's event fires, so the
 * screen reloads it.
 */
import { getDb } from '../firebase/firebaseConfig';

export type MirrorName = 'prefs' | 'suggestions' | 'reviews' | 'onboarding' | 'chat';

interface Spec {
  name: MirrorName;
  localKey: (uid: string) => string;
  /** fired on window after a remote value was written to localStorage */
  event: string;
  /** upload only while this is true (the chat is opt-in) */
  enabled?: (uid: string) => boolean;
}

export const prefsKey = (uid: string) => `prefs-${uid}`;
export const chatKey = (uid: string) => `dayflow_chat_${uid}`;
export const suggestionsKey = (uid: string) => `dayflow_suggestions_${uid}`;
export const reviewsKey = (uid: string) => `dayflow_reviews_${uid}`;
export const onboardingKey = (uid: string) => `dayflow_onboarded_${uid}`;

export const MIRROR_EVENT: Record<MirrorName, string> = {
  prefs: 'dayflow:prefs',
  suggestions: 'dayflow:suggestions',
  reviews: 'dayflow:reviews',
  onboarding: 'dayflow:onboarding',
  chat: 'dayflow:chat',
};

/** Is the chat history kept in the account (setting in Einstellungen, part of the synced prefs)? */
export function chatSyncEnabled(uid: string): boolean {
  try {
    return JSON.parse(localStorage.getItem(prefsKey(uid)) || '{}').chatSync === true;
  } catch {
    return false;
  }
}

const SPECS: Spec[] = [
  { name: 'prefs', localKey: prefsKey, event: MIRROR_EVENT.prefs },
  { name: 'onboarding', localKey: onboardingKey, event: MIRROR_EVENT.onboarding },
  { name: 'suggestions', localKey: suggestionsKey, event: MIRROR_EVENT.suggestions },
  { name: 'reviews', localKey: reviewsKey, event: MIRROR_EVENT.reviews },
  { name: 'chat', localKey: chatKey, event: MIRROR_EVENT.chat, enabled: chatSyncEnabled },
];

const UPLOAD_DELAY_MS = 1500;
const tsKey = (uid: string, name: MirrorName) => `dayflow_sync_ts_${uid}_${name}`;

function readLocal(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function writeLocal(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* storage blocked */
  }
}
const localTs = (uid: string, name: MirrorName) => Number(readLocal(tsKey(uid, name)) || 0);

interface Mirror {
  uid: string;
  stop: Array<() => void>;
  timers: Map<MirrorName, ReturnType<typeof setTimeout>>;
  /** what Firestore holds right now, so unchanged values are not uploaded again */
  remote: Map<MirrorName, string | null>;
  /** last value seen in localStorage, so rewriting the same value is not counted as a change */
  local: Map<MirrorName, string | null>;
  loaded: Set<MirrorName>;
  waiting: Map<MirrorName, Array<() => void>>;
}
let current: Mirror | null = null;

async function upload(m: Mirror, spec: Spec) {
  const { uid } = m;
  if (spec.enabled && !spec.enabled(uid)) return;
  const value = readLocal(spec.localKey(uid));
  if (value === null || value === m.remote.get(spec.name)) return;
  const updated_at = localTs(uid, spec.name) || Date.now();
  try {
    const db = await getDb();
    const { doc, setDoc } = await import('firebase/firestore');
    await setDoc(doc(db, `users/${uid}/sync/${spec.name}`), { data: value, updated_at });
    m.remote.set(spec.name, value);
  } catch (e) {
    // offline or blocked: the local copy is still there, the next change tries again
    console.warn(`[cloudMirror] upload of ${spec.name} failed`, e);
  }
}

/** Call after writing the entry to localStorage: uploads it shortly after (changes in between are combined). */
export function cloudSave(name: MirrorName, opts: { force?: boolean } = {}) {
  if (!current) return;
  const m = current;
  const spec = SPECS.find((s) => s.name === name)!;
  const value = readLocal(spec.localKey(m.uid));
  if (value === m.local.get(name) && !opts.force) return;
  m.local.set(name, value);
  writeLocal(tsKey(m.uid, name), String(Date.now()));
  clearTimeout(m.timers.get(name));
  m.timers.set(name, setTimeout(() => { m.timers.delete(name); upload(m, spec); }, UPLOAD_DELAY_MS));
}

/** Remove the copy in the account (e.g. chat sync switched off). The local copy stays. */
export async function cloudDelete(name: MirrorName) {
  if (!current) return;
  const m = current;
  const { uid } = m;
  clearTimeout(m.timers.get(name));
  m.timers.delete(name);
  try {
    const db = await getDb();
    const { doc, deleteDoc } = await import('firebase/firestore');
    await deleteDoc(doc(db, `users/${uid}/sync/${name}`));
    m.remote.set(name, null);
  } catch (e) {
    console.warn(`[cloudMirror] delete of ${name} failed`, e);
  }
}

/** Resolves once the account's copy of the entry was read (or after timeoutMs, e.g. offline). */
export function cloudLoaded(name: MirrorName, timeoutMs = 4000): Promise<void> {
  if (current?.loaded.has(name)) return Promise.resolve();
  const c = current;
  return new Promise((resolve) => {
    const done = () => resolve();
    // the mirror may start a moment later (it starts in a parent component's effect)
    if (c) c.waiting.set(name, [...(c.waiting.get(name) || []), done]);
    else beforeStart.push({ name, done });
    setTimeout(done, timeoutMs);
  });
}
let beforeStart: Array<{ name: MirrorName; done: () => void }> = [];

function markLoaded(name: MirrorName) {
  if (!current) return;
  current.loaded.add(name);
  (current.waiting.get(name) || []).forEach((f) => f());
  current.waiting.delete(name);
}

/** Start mirroring for the signed-in user. Returns a stop function (sign-out, user switch). */
export function startCloudMirror(uid: string): () => void {
  stopCloudMirror();
  const me: Mirror = {
    uid,
    stop: [],
    timers: new Map<MirrorName, ReturnType<typeof setTimeout>>(),
    remote: new Map<MirrorName, string | null>(),
    local: new Map(SPECS.map((s) => [s.name, readLocal(s.localKey(uid))])),
    loaded: new Set<MirrorName>(),
    waiting: new Map<MirrorName, Array<() => void>>(),
  };
  current = me;
  beforeStart.forEach(({ name, done }) => me.waiting.set(name, [...(me.waiting.get(name) || []), done]));
  beforeStart = [];
  let cancelled = false;

  (async () => {
    try {
      const db = await getDb();
      const { doc, onSnapshot } = await import('firebase/firestore');
      for (const spec of SPECS) {
        if (cancelled) return;
        const unsub = onSnapshot(
          doc(db, `users/${uid}/sync/${spec.name}`),
          (snap: any) => {
            if (current !== me || snap.metadata?.hasPendingWrites) return;
            const key = spec.localKey(uid);
            if (!snap.exists()) {
              me.remote.set(spec.name, null);
              // first time on this account: bring up what this device already has.
              // Not for opt-in entries: missing there can mean "switched off on another device".
              if (!spec.enabled && readLocal(key) !== null) {
                if (!localTs(uid, spec.name)) writeLocal(tsKey(uid, spec.name), String(Date.now()));
                upload(me, spec);
              }
            } else {
              const d = snap.data() as { data?: unknown; updated_at?: unknown };
              const value = typeof d.data === 'string' ? d.data : null;
              const ts = typeof d.updated_at === 'number' ? d.updated_at : 0;
              me.remote.set(spec.name, value);
              if (value !== null && ts > localTs(uid, spec.name) && value !== readLocal(key)) {
                writeLocal(key, value);
                writeLocal(tsKey(uid, spec.name), String(ts));
                me.local.set(spec.name, value);
                window.dispatchEvent(new CustomEvent(spec.event));
              } else if (ts < localTs(uid, spec.name)) {
                upload(me, spec); // changed here while offline
              }
            }
            markLoaded(spec.name);
          },
          (e: unknown) => {
            console.warn(`[cloudMirror] cannot read ${spec.name}`, e);
            markLoaded(spec.name);
          }
        );
        me.stop.push(unsub);
      }
    } catch (e) {
      console.warn('[cloudMirror] not available', e);
      SPECS.forEach((s) => markLoaded(s.name));
    }
  })();

  return () => {
    cancelled = true;
    if (current === me) stopCloudMirror();
  };
}

export function stopCloudMirror() {
  if (!current) return;
  const c = current;
  current = null;
  // pending uploads are sent right away, so nothing typed just before signing out is lost
  c.timers.forEach((t, name) => {
    clearTimeout(t);
    upload(c, SPECS.find((s) => s.name === name)!);
  });
  c.timers.clear();
  c.stop.forEach((f) => f());
  c.waiting.forEach((fs) => fs.forEach((f) => f()));
}
