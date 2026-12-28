/** Stand-in for firebase-admin in the demo, so the real server code can run in the browser. */
import { DEMO_UID, Timestamp, listDocs, matches, readDoc, removeDoc, writeDoc, type Data, type Filter } from '../store';

export { Timestamp };
export const FieldValue = { serverTimestamp: () => Timestamp.now() };

export type App = object;
export const getApps = (): App[] => [{}];
export const initializeApp = (_options?: unknown): App => ({});
export const cert = (key: unknown) => key;
export const getAuth = (_app?: App) => ({ verifyIdToken: async (_token: string) => ({ uid: DEMO_UID, email_verified: true }) });
export const getAppCheck = (_app?: App) => ({ verifyToken: async (_token: string) => ({}) });

function docRef(path: string) {
  const id = path.split('/').pop()!;
  return {
    id,
    path,
    async get() {
      const data = readDoc(path);
      return { id, exists: !!data, data: () => data };
    },
    async set(data: Data, opts?: { merge?: boolean }) { writeDoc(path, data, opts?.merge); },
    async update(patch: Data) {
      if (!readDoc(path)) throw new Error('No document to update');
      writeDoc(path, patch, true);
    },
    async delete() { removeDoc(path); },
  };
}

interface QueryOptions { filters?: Filter[]; max?: number; sort?: { field: string; desc: boolean } }

function query(collection: string, opts: QueryOptions = {}) {
  const { filters = [], max = Infinity, sort } = opts;
  return {
    where: (field: string, op: string, value: unknown) => query(collection, { ...opts, filters: [...filters, [field, op, value]] }),
    orderBy: (field: string, direction = 'asc') => query(collection, { ...opts, sort: { field, desc: direction === 'desc' } }),
    limit: (n: number) => query(collection, { ...opts, max: n }),
    async get() {
      const found = listDocs(collection).filter((d) => matches(d.data, filters));
      if (sort) found.sort((a, b) => (a.data[sort.field] - b.data[sort.field]) * (sort.desc ? -1 : 1));
      const docs = found.slice(0, max).map((d) => ({ id: d.id, exists: true, data: () => d.data }));
      return { docs, size: docs.length, empty: !docs.length };
    },
  };
}

const firestore = {
  doc: docRef,
  collection: (path: string) => ({
    ...query(path),
    doc: (id: string = crypto.randomUUID()) => docRef(`${path}/${id}`),
    async add(data: Data) {
      const ref = docRef(`${path}/${crypto.randomUUID()}`);
      await ref.set(data);
      return ref;
    },
  }),
};
export const getFirestore = (_app?: App) => firestore;
