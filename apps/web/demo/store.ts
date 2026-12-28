/**
 * The demo's database: documents by path, kept in this browser tab only (sessionStorage).
 * Both sides read and write it: the app through the Firestore stand-in, the server code
 * through the firebase-admin stand-in.
 */
export const DEMO_UID = 'dayflow-demo';
const KEY = 'dayflow-demo-store';

export class Timestamp {
  constructor(private readonly ms: number) {}
  static fromDate(d: Date) { return new Timestamp(d.getTime()); }
  static fromMillis(ms: number) { return new Timestamp(ms); }
  static now() { return new Timestamp(Date.now()); }
  toDate() { return new Date(this.ms); }
  toMillis() { return this.ms; }
  valueOf() { return this.ms; }
}

export type Data = Record<string, any>;

/** What Firestore does with values: dates become timestamps, undefined fields are dropped */
function toStored(v: any): any {
  if (v === null || typeof v !== 'object' || v instanceof Timestamp) return v;
  if (Object.prototype.toString.call(v) === '[object Date]') return new Timestamp(v.getTime());
  if (Array.isArray(v)) return v.map(toStored);
  return Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => [k, toStored(x)]));
}

const pack = (v: any): any =>
  v instanceof Timestamp ? { __ts: v.toMillis() } : Array.isArray(v) ? v.map(pack) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, pack(x)])) : v;
const unpack = (v: any): any =>
  Array.isArray(v) ? v.map(unpack) : v && typeof v === 'object' ? ('__ts' in v ? new Timestamp(v.__ts) : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, unpack(x)]))) : v;

const docs = new Map<string, Data>();
const listeners = new Set<(path: string) => void>();

try {
  for (const [path, data] of Object.entries(JSON.parse(sessionStorage.getItem(KEY) || '{}'))) docs.set(path, unpack(data));
} catch {
  /* storage blocked or damaged: start empty */
}

function changed(path: string) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(pack(Object.fromEntries(docs))));
  } catch {
    /* storage blocked: memory is enough until the next reload */
  }
  listeners.forEach((f) => f(path));
}

export function readDoc(path: string): Data | undefined {
  const d = docs.get(path);
  return d && { ...d };
}

export function writeDoc(path: string, data: Data, merge = false) {
  docs.set(path, { ...(merge ? docs.get(path) : {}), ...toStored(data) });
  changed(path);
}

export function removeDoc(path: string) {
  if (docs.delete(path)) changed(path);
}

/** Documents directly in this collection (not in sub-collections) */
export function listDocs(collection: string): { id: string; path: string; data: Data }[] {
  const prefix = `${collection}/`;
  return [...docs].filter(([p]) => p.startsWith(prefix) && !p.slice(prefix.length).includes('/')).map(([path, data]) => ({ id: path.slice(prefix.length), path, data: { ...data } }));
}

export function onChange(cb: (path: string) => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function clearStore() {
  docs.clear();
  changed('');
}

export type Filter = [field: string, op: string, value: any];
const comparable = (v: any) => (v instanceof Timestamp ? v.toMillis() : v);

export function matches(data: Data, filters: Filter[]): boolean {
  return filters.every(([field, op, value]) => {
    const a = comparable(data[field]);
    const b = comparable(value);
    switch (op) {
      case '==': return a === b;
      case 'in': return b.includes(a);
      case '<': return a < b;
      case '<=': return a <= b;
      case '>': return a > b;
      case '>=': return a >= b;
      default: throw new Error(`Demo store: operator ${op} is not supported`);
    }
  });
}
