/** Stand-in for firebase/app, firebase/auth, firebase/firestore and firebase/app-check in the demo. */
import { DEMO_UID, Timestamp, listDocs, matches, onChange, readDoc, removeDoc, writeDoc, type Data, type Filter } from '../store';

export { Timestamp };

// ---------------------------------------------------------------- app + auth

export const initializeApp = () => ({});

const demoUser = {
  uid: DEMO_UID,
  email: 'demo@example.org',
  emailVerified: true,
  displayName: 'Demo',
  photoURL: null,
  providerData: [{ providerId: 'password' }],
  getIdToken: async () => 'demo',
  reload: async () => {},
};
const auth = { currentUser: demoUser };
export const getAuth = () => auth;

export function onAuthStateChanged(_auth: unknown, cb: (user: typeof demoUser) => void) {
  queueMicrotask(() => cb(demoUser));
  return () => {};
}

/** Signing out (or deleting the account) starts the demo from the beginning. */
export async function signOut() {
  setTimeout(() => window.dispatchEvent(new Event('dayflow-demo:reset')));
}

const notInDemo = async (): Promise<never> => {
  throw new Error('Das gibt es nur in der echten App.');
};
export const createUserWithEmailAndPassword = notInDemo;
export const signInWithEmailAndPassword = notInDemo;
export const signInWithPopup = notInDemo;
export const sendPasswordResetEmail = notInDemo;
export const sendEmailVerification = notInDemo;
export const updateProfile = notInDemo;
export class GoogleAuthProvider {
  setCustomParameters() {}
}
export class OAuthProvider {
  addScope() {}
}

// ----------------------------------------------------------------- firestore

interface DocRef { kind: 'doc'; path: string; id: string }
interface Query { kind: 'query'; path: string; filters: Filter[] }

export const initializeFirestore = () => ({});
const docRef = (path: string): DocRef => ({ kind: 'doc', path, id: path.split('/').pop()! });

/** doc(db, 'a/b') or doc(collection(db, 'a')) for a new id */
export const doc = (parent: Query | object, path?: string): DocRef => docRef(path ?? `${(parent as Query).path}/${crypto.randomUUID()}`);
export const collection = (_db: unknown, path: string): Query => ({ kind: 'query', path, filters: [] });
export const where = (field: string, op: string, value: unknown): Filter => [field, op, value];
export const query = (q: Query, ...filters: Filter[]): Query => ({ ...q, filters: [...q.filters, ...filters] });

const docSnapshot = (path: string, data: Data | undefined) => ({
  id: path.split('/').pop()!,
  exists: () => !!data,
  data: () => data,
  metadata: { hasPendingWrites: false },
});
function querySnapshot(q: Query) {
  const docs = listDocs(q.path).filter((d) => matches(d.data, q.filters)).map((d) => docSnapshot(d.path, d.data));
  return { docs, size: docs.length, empty: !docs.length, forEach: (f: (d: (typeof docs)[number]) => void) => docs.forEach(f) };
}

export const getDoc = async (ref: DocRef) => docSnapshot(ref.path, readDoc(ref.path));
export const getDocs = async (q: Query) => querySnapshot(q);
export const setDoc = async (ref: DocRef, data: Data, opts?: { merge?: boolean }) => writeDoc(ref.path, data, opts?.merge);
export const deleteDoc = async (ref: DocRef) => removeDoc(ref.path);
export async function updateDoc(ref: DocRef, patch: Data) {
  if (!readDoc(ref.path)) throw new Error('No document to update');
  writeDoc(ref.path, patch, true);
}

export function onSnapshot(ref: DocRef | Query, cb: (snap: any) => void): () => void {
  let active = true;
  const emit = () => active && cb(ref.kind === 'doc' ? docSnapshot(ref.path, readDoc(ref.path)) : querySnapshot(ref));
  queueMicrotask(emit);
  const stop = onChange((path) => {
    if (ref.kind === 'doc' ? path === ref.path : path.startsWith(`${ref.path}/`)) queueMicrotask(emit);
  });
  return () => {
    active = false;
    stop();
  };
}

// ----------------------------------------------------------------- app check (off in the demo)

export const initializeAppCheck = () => null;
export const getToken = notInDemo;
export class ReCaptchaEnterpriseProvider {}
