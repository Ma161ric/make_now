// Gemerkt: links from the Kurzbefehl, personal capture token
const cap = await import('../../api/_lib/capture.ts');
const { store } = await import('firebase-admin/firestore');

let pass = 0, fail = 0;
const ok = (name: string, c: boolean) => { c ? pass++ : fail++; if (!c) console.log('FAIL', name); };
const status = async (fn: () => unknown) => { try { await fn(); return 0; } catch (e: any) { return e.status ?? -1; } };

// links
ok('instagram tracking removed', cap.cleanUrl('https://www.instagram.com/reel/ABC123/?igsh=xyz123') === 'https://www.instagram.com/reel/ABC123/');
ok('tiktok tracking removed', cap.cleanUrl('https://vm.tiktok.com/ZMabc/?_r=1&_t=8') === 'https://vm.tiktok.com/ZMabc/');
ok('youtube keeps v, drops si', cap.cleanUrl('https://youtu.be/abc?si=TRACK&t=30') === 'https://youtu.be/abc?t=30');
ok('link inside shared text', cap.cleanUrl('Schau mal: https://example.com/rezept?id=3 lecker') === 'https://example.com/rezept?id=3');
ok('no javascript: links', cap.cleanUrl('javascript:alert(1)') === undefined);
ok('no link', cap.cleanUrl('nur Text') === undefined);
ok('source instagram', cap.sourceOf('https://instagram.com/p/x') === 'instagram');
ok('source pin.it', cap.sourceOf('https://pin.it/abc') === 'pinterest');
ok('source web', cap.sourceOf('https://chefkoch.de/x') === 'web');

// items
const a = cap.captureFrom({ url: 'https://www.instagram.com/reel/R1/?igsh=1', note: '  Pasta   nachkochen ' }, 'shortcut', new Date('2026-12-01T10:00:00Z'));
ok('note cleaned', a.note === 'Pasta nachkochen');
ok('url and source', a.url === 'https://www.instagram.com/reel/R1/' && a.source === 'instagram');
ok('open, via shortcut, date', a.status === 'open' && a.via === 'shortcut' && a.created_at.startsWith('2026-12-01'));
const b = cap.captureFrom({ url: 'https://www.instagram.com/reel/R2/' }, 'shortcut');
ok('no sentence -> readable default', b.note === 'Von Instagram ansehen');
const c = cap.captureFrom({ note: 'Übung fürs Gym https://youtu.be/xyz' }, 'shortcut');
ok('link only in note: split', c.url === 'https://youtu.be/xyz' && c.note === 'Übung fürs Gym');
ok('only text is fine', cap.captureFrom({ note: 'Fahrrad flicken' }, 'app').url === undefined);
ok('nothing -> 400', (await status(() => cap.captureFrom({ note: '   ' }, 'app'))) === 400);
ok('note capped', cap.captureFrom({ note: 'x'.repeat(500) }, 'app').note.length === cap.NOTE_MAX);

// token: shown once, stored only as hash, rotation invalidates the old one
const t1 = await cap.createCaptureToken('u1');
ok('token format', /^dfc_[A-Za-z0-9_-]{32}$/.test(t1.token));
ok('stored as hash only', ![...store.keys()].some((k) => k.includes(t1.token)) && store.has(`capture_tokens/${cap.hashToken(t1.token)}`));
ok('bearer -> uid', (await cap.uidForToken(`Bearer ${t1.token}`)) === 'u1');
ok('last use recorded', !!(await cap.captureTokenInfo('u1'))?.last_used_at);
const t2 = await cap.createCaptureToken('u1');
ok('old token dead after new one', (await status(() => cap.uidForToken(`Bearer ${t1.token}`))) === 401);
ok('new token works', (await cap.uidForToken(t2.token)) === 'u1');
ok('garbage -> 401', (await status(() => cap.uidForToken('Bearer nope'))) === 401);
ok('missing -> 401', (await status(() => cap.uidForToken(undefined))) === 401);
await cap.createCaptureToken('u2');
await cap.deleteCaptureTokens('u1');
ok('deleted', (await status(() => cap.uidForToken(t2.token))) === 401 && (await cap.captureTokenInfo('u1')) === null);
ok('other user untouched', (await cap.captureTokenInfo('u2')) !== null);

// saving and daily limit
process.env.CAPTURE_DAILY_LIMIT = '2';
const id = await cap.saveCaptured('u3', a);
ok('saved under the user', store.get(`users/u3/saved/${id}`)?.note === 'Pasta nachkochen');
await cap.saveCaptured('u3', a);
ok('limit -> 429', (await status(() => cap.saveCaptured('u3', a))) === 429);

// endpoint as the Kurzbefehl calls it
delete process.env.CAPTURE_DAILY_LIMIT;
const handler = (await import('../../api/capture.ts')).default;
const call = async (headers: Record<string, string>, body: unknown, method = 'POST') => {
  const out: { status?: number; text?: string } = {};
  const res: any = { setHeader() {}, status(s: number) { out.status = s; return res; }, send(t: string) { out.text = t; return res; } };
  await handler({ method, headers, body } as any, res);
  return out;
};
const t3 = await cap.createCaptureToken('u4');
const r1 = await call({ authorization: `Bearer ${t3.token}` }, { url: 'https://www.instagram.com/p/Q/?igsh=a', note: 'Kuchen backen' });
ok('endpoint saves and answers plain text', r1.status === 200 && r1.text === 'Gemerkt: Kuchen backen' && [...store.keys()].some((k) => k.startsWith('users/u4/saved/')));
const r2 = await call({ authorization: `Bearer ${t3.token}` }, '{"url":"https://youtu.be/a","note":"Dehnen"}');
ok('endpoint accepts JSON as text', r2.status === 200 && r2.text === 'Gemerkt: Dehnen');
ok('endpoint without key -> 401', (await call({}, { note: 'x' })).status === 401);
ok('endpoint GET -> 405', (await call({}, {}, 'GET')).status === 405);

console.log(`${pass} passed ${fail} failed`);
