/**
 * The demo day always starts at 11:05, whatever time it really is, so there is a task
 * running and a plan ahead. From there the clock ticks normally, also across reloads.
 * After a few hours (a tab left open over night) the demo starts afresh.
 *
 * Must be the first import of the demo: everything after it sees the shifted clock.
 */
const KEY = 'dayflow-demo-clock';
const MAX_AGE_MS = 6 * 3_600_000;
const RealDate = Date;

function startedAt(): { offset: number; fresh: boolean } {
  const now = RealDate.now();
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY) || 'null');
    if (saved && now - saved.at >= 0 && now - saved.at < MAX_AGE_MS) return { offset: saved.offset, fresh: false };
  } catch {
    /* storage blocked: start afresh */
  }
  const start = new RealDate(now);
  start.setHours(11, 5, 0, 0);
  const offset = start.getTime() - now;
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ offset, at: now }));
  } catch {
    /* storage blocked */
  }
  return { offset, fresh: true };
}

const { offset, fresh } = startedAt();

class DemoDate extends RealDate {
  constructor(...args: unknown[]) {
    if (args.length) super(...(args as [number]));
    else super(RealDate.now() + offset);
  }
  static now() {
    return RealDate.now() + offset;
  }
}
globalThis.Date = DemoDate as DateConstructor;

/** true when this tab has not run the demo yet (or it was reset) */
export const isFreshStart = fresh;
