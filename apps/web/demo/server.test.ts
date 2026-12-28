import { beforeEach, describe, expect, it, vi } from 'vitest';
import { handleApi } from './server';
import { loadSampleData } from './sample';
import { clearStore, DEMO_UID, listDocs } from './store';

const now = new Date(2027, 0, 12, 11, 5); // a Tuesday
const at = (h: number, m = 0) => new Date(2027, 0, 12, h, m).toISOString();
const get = async (path: string) => (await handleApi(new URL(`https://demo.test/api/${path}`), 'GET', undefined)).json();
const post = async (path: string, body: unknown = {}) => {
  const res = await handleApi(new URL(`https://demo.test/api/${path}`), 'POST', body);
  return { status: res.status, ...(await res.json()) };
};
const block = async (title: string) => (await get('calendar/today')).items.find((i: any) => i.title === title);

beforeEach(() => {
  vi.useFakeTimers({ now, toFake: ['Date'] });
  clearStore();
  loadSampleData();
});

describe('sample day', () => {
  it('has a running task, no overlaps and a free gap', async () => {
    const { connected, items } = await get('calendar/today');
    expect(connected).toBe(true);
    expect(items.find((i: any) => i.start <= now.toISOString() && i.end > now.toISOString()).title).toBe('Übungsblatt fertig machen');
    for (let i = 1; i < items.length; i++) expect(items[i].start >= items[i - 1].end, `${items[i - 1].title} / ${items[i].title}`).toBe(true);
    expect(items.some((i: any) => i.kind === 'free')).toBe(true);
  });
  it.each([0, 1, 2, 3, 4, 5, 6])('fills three weeks without overlaps, starting on weekday %i', async (offset) => {
    vi.setSystemTime(new Date(2027, 0, 10 + offset, 11, 5));
    clearStore();
    loadSampleData();
    const monday = 4 + (offset === 0 ? 0 : 7);
    for (const start of [monday, monday + 7]) {
      const { days } = await get(`calendar/week?start=2027-01-${String(start).padStart(2, '0')}`);
      for (const { items } of days) {
        expect(items.length).toBeGreaterThan(0);
        for (let i = 1; i < items.length; i++) expect(items[i].start >= items[i - 1].end, `${items[i - 1].title} / ${items[i].title}`).toBe(true);
      }
    }
  });
});

describe('the real planner on demo data', () => {
  it('extends the running task, moves what follows and undoes it', async () => {
    const { task_id } = await block('Übungsblatt fertig machen');
    const r = await post('calendar/extend', { task_id, minutes: 15 });
    expect(r).toMatchObject({ status: 200, end: at(12, 15), added: 15 });
    await post('calendar/undo');
    expect((await block('Übungsblatt fertig machen')).end).toBe(at(12));
  });
  it('plans the rest of the day around the appointments', async () => {
    expect((await post('calendar/plan', { day: 'today' })).blocks.length).toBeGreaterThan(1);
    const { items } = await get('calendar/today');
    expect(items.filter((i: any) => i.conflict)).toEqual([]);
  });
  it('flags a clash with a new appointment and resolves it', async () => {
    await post('calendar/event', { title: 'Anruf', start_at: at(13, 30), end_at: at(14) });
    const clash = await block('Bewerbung überarbeiten');
    expect(clash.conflict).toBe('Anruf');
    expect(await post('calendar/resolve', { task_id: clash.task_id })).toMatchObject({ placed: true });
    expect((await block('Bewerbung überarbeiten')).conflict).toBeUndefined();
  });
  it('puts an open task into the next gap', async () => {
    const task = listDocs(`users/${DEMO_UID}/items`).find((d) => d.data.title === 'Einkaufen')!;
    expect(await post('calendar/place', { task_id: task.id, title: 'Einkaufen', minutes: 30 })).toMatchObject({ placed: true });
  });
  it('plans tomorrow', async () => {
    const r = await post('calendar/plan', { day: 'tomorrow' });
    expect(r.date).toBe('2027-01-13');
    expect(r.blocks.map((b: any) => b.title)).toContain('Referat vorbereiten');
  });
});

describe('what the demo leaves out', () => {
  it.each(['connect', 'links', 'push-subscribe'])('%s says that it needs the real app', async (action) => {
    expect(await post(`calendar/${action}`)).toMatchObject({ status: 400, error: expect.stringContaining('nur in der echten App') });
  });
  it('takes no AI keys', async () => {
    expect((await post('account', { action: 'ai_key_set', provider: 'groq', key: 'x' })).status).toBe(400);
  });
});

describe('assistant and notes', () => {
  it('answers from the plan', async () => {
    const r = await post('chat', { messages: [{ role: 'user', content: 'Was steht heute noch an?' }] });
    expect(r.reply).toContain('15:00 Teammeeting');
  });
  it('turns a note into an appointment', async () => {
    const r = await post('extractFromNote', { noteText: 'Morgen um 17 Uhr Zahnarzt' });
    expect(r.items[0]).toMatchObject({ type: 'event', title: 'Zahnarzt', parsed_fields: { start_at: new Date(2027, 0, 13, 17).toISOString() } });
  });
});
