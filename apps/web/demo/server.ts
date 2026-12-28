/**
 * The demo's server: answers the app's /api requests inside the browser.
 * Calendar and planning run the real code from api/calendar.ts on the demo's store.
 * Only what needs the outside world (AI, Google, push messages, keys) is replaced.
 */
import calendar from '../../../api/calendar';
import { loadLearning } from '../../../api/_lib/learning';
import { getWeek } from '../../../api/_lib/planner';
import { toSchemaResponse } from '../../../api/_lib/extractionFormat';
import { answer, recognise, type PlanItem } from './assistant';
import { DEMO_UID, listDocs, removeDoc } from './store';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const onlyInApp = (what: string) => json({ error: `${what} gibt es nur in der echten App.` }, 400);

/** Calls a Vercel function the way Vercel does */
async function callFunction(handler: typeof calendar, req: { method: string; query: Record<string, string>; body: unknown }): Promise<Response> {
  let status = 200;
  let result: unknown = null;
  const res = {
    setHeader: () => res,
    status: (code: number) => ((status = code), res),
    json: (body: unknown) => ((result = body), res),
    send: (body: unknown) => ((result = body), res),
  };
  await handler({ ...req, headers: { authorization: 'Bearer demo' }, cookies: {} } as never, res as never);
  return json(result, status);
}

const NEEDS_THE_APP: Record<string, string> = {
  connect: 'Google Kalender',
  links: 'Eigene Kalender-Links',
  'feed-rotate': 'Den Abo-Link',
  push: 'Erinnerungen',
  'push-subscribe': 'Erinnerungen',
  'push-test': 'Erinnerungen',
};

async function calendarRequest(action: string, method: string, params: URLSearchParams, body: unknown): Promise<Response> {
  if (NEEDS_THE_APP[action]) return onlyInApp(NEEDS_THE_APP[action]);
  const res = await callFunction(calendar, { method, query: { ...Object.fromEntries(params), action }, body });
  // no server behind the demo, so nothing another calendar could subscribe to
  if (action === 'status' && res.ok) return json({ ...(await res.json()), feed_url: null });
  return res;
}

const openTasks = () => listDocs(`users/${DEMO_UID}/items`).filter((d) => ['open', 'scheduled', 'in_progress'].includes(d.data.status)).map((d) => String(d.data.title));

async function dayPlan(date: string): Promise<PlanItem[]> {
  if (date === new Date().toLocaleDateString('en-CA')) {
    const today = await callFunction(calendar, { method: 'GET', query: { action: 'today' }, body: undefined });
    return (await today.json()).items;
  }
  return (await getWeek(DEMO_UID, date)).days[0]?.items ?? [];
}

async function chat(body: any): Promise<Response> {
  const messages: { role: string; content: string }[] = body?.messages || [];
  const message = messages[messages.length - 1]?.content || '';
  return json(
    await answer(message, {
      now: new Date(),
      lastAnswer: messages.filter((m) => m.role === 'assistant').pop()?.content,
      people: listDocs(`users/${DEMO_UID}/people`).map((d) => d.data.name),
      openTasks: openTasks(),
      dayPlan,
    })
  );
}

function extract(body: any): Response {
  const items = recognise(String(body?.noteText || ''), new Date(), false).map((p) => ({ ...p, type: p.kind, due_at: p.due_date }));
  return json(toSchemaResponse(items, 0, 'demo'));
}

async function account(method: string, body: any): Promise<Response> {
  const log = `users/${DEMO_UID}/time_log`;
  if (method === 'GET') {
    return json({ learned_entries: listDocs(log).length, learning: await loadLearning(DEMO_UID), ai: { own_key: null, used: 0, free_limit: 20 }, capture: null });
  }
  switch (body?.action) {
    case 'forget_learning': {
      const entries = listDocs(log);
      entries.forEach((d) => removeDoc(d.path));
      return json({ deleted: entries.length });
    }
    case 'delete_all':
      return json({ deleted: true }); // the app signs out next, which restarts the demo
    case 'ai_key_set':
      return onlyInApp('Eigene KI-Schlüssel');
    case 'capture_token_create':
      return onlyInApp('Den Kurzbefehl');
    default:
      return onlyInApp('Das');
  }
}

export async function handleApi(url: URL, method: string, body: unknown): Promise<Response> {
  const path = url.pathname.replace(/^\/api\//, '');
  if (path.startsWith('calendar/')) return calendarRequest(path.slice('calendar/'.length), method, url.searchParams, body);
  if (path === 'chat') return chat(body);
  if (path === 'extractFromNote') return extract(body);
  if (path === 'account') return account(method, body);
  if (path === 'transcribe') return onlyInApp('Spracheingabe');
  return json({ error: 'Not found' }, 404);
}

/** Answers /api requests here; everything else goes out as usual */
export function installServer() {
  const realFetch = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), location.origin);
    if (url.origin !== location.origin || !url.pathname.startsWith('/api/')) return realFetch(input, init);
    const path = url.pathname;
    if (path === '/api/chat' || path === '/api/extractFromNote') await new Promise((r) => setTimeout(r, 500)); // long enough to see "schreibt …"
    return handleApi(url, init?.method || 'GET', init?.body ? JSON.parse(String(init.body)) : undefined);
  };
}
