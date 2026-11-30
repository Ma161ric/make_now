// Own AI key: encryption, validation, quota and that a failing own key never falls back to the app key
process.env.AI_KEY_SECRET = 's'.repeat(40);
process.env.GROQ_API_KEY = 'gsk_APPKEY';
delete process.env.ANTHROPIC_API_KEY;
delete process.env.FREE_AI_DAILY_LIMIT;

const keys = await import('../../api/_lib/aiKeys.ts');
const quota = await import('../../api/_lib/aiQuota.ts');
const llm = await import('../../api/_lib/llm.ts');
const { store } = await import('firebase-admin/firestore');

let pass = 0, fail = 0;
const ok = (name: string, c: boolean) => { c ? pass++ : fail++; if (!c) console.log('FAIL', name); };
const throws = async (fn: () => unknown, status?: number) => {
  try { await fn(); return false; } catch (e: any) { return status === undefined || e.status === status; }
};

// encryption
const groqKey = 'gsk_' + 'A1b2C3d4'.repeat(6);
const sealed = keys.encryptKey(groqKey);
ok('sealed does not contain the key', !sealed.includes(groqKey) && !sealed.includes(groqKey.slice(4, 20)));
ok('roundtrip', keys.decryptKey(sealed) === groqKey);
ok('fresh iv each time', keys.encryptKey(groqKey) !== sealed);
const [iv, tag, data] = sealed.split('.');
const flipped = data.slice(0, -2) + (data.endsWith('AA') ? 'AB' : 'AA');
ok('tampered data rejected', await throws(() => keys.decryptKey([iv, tag, flipped].join('.'))));
process.env.AI_KEY_SECRET = 't'.repeat(40);
ok('other secret cannot decrypt', await throws(() => keys.decryptKey(sealed)));
process.env.AI_KEY_SECRET = 'short';
ok('missing/short secret -> 503', await throws(() => keys.encryptKey(groqKey), 503));
process.env.AI_KEY_SECRET = 's'.repeat(40);

// validation
ok('groq key accepted', keys.normalizeKey('groq', `  ${groqKey} `).key === groqKey);
ok('anthropic key accepted', keys.normalizeKey('anthropic', 'sk-ant-api03-' + 'x_Y-z'.repeat(10)).provider === 'anthropic');
ok('wrong provider -> 400', await throws(() => keys.normalizeKey('openai', groqKey), 400));
ok('anthropic key as groq -> 400', await throws(() => keys.normalizeKey('groq', 'sk-ant-api03-' + 'x'.repeat(40)), 400));
ok('garbage -> 400', await throws(() => keys.normalizeKey('groq', 'gsk_ab cd'), 400));

// storage: info never contains the key, deleting removes it
const info = await keys.saveUserKey('u1', { provider: 'groq', key: groqKey });
ok('info last4', info.last4 === groqKey.slice(-4));
ok('stored doc has no plain key', !JSON.stringify(store.get('ai_keys/u1')).includes(groqKey));
ok('load returns key', (await keys.loadUserKey('u1'))?.key === groqKey);
ok('info has no key', !JSON.stringify(await keys.userKeyInfo('u1')).includes(groqKey));
process.env.AI_KEY_SECRET = 'r'.repeat(40);
ok('secret rotated -> treated as no key', (await keys.loadUserKey('u1')) === null);
process.env.AI_KEY_SECRET = 's'.repeat(40);
await keys.deleteUserKey('u1');
ok('deleted', (await keys.loadUserKey('u1')) === null && (await keys.userKeyInfo('u1')) === null);

// quota
const p = quota.quotaProblem;
ok('free: 20 ok', p({ chat: 20 }, 'chat', { verified: true, ownKey: false }) === null);
ok('free: 21 blocked, mentions own key', (p({ chat: 15, extract: 5, transcribe: 1 }, 'chat', { verified: true, ownKey: false }) || '').includes('eigenen Schlüssel'));
ok('own key: 21 ok', p({ chat: 21 }, 'chat', { verified: true, ownKey: true }) === null);
ok('own key: kind limit still applies', p({ chat: 151 }, 'chat', { verified: true, ownKey: true }) !== null);
ok('unverified: 16 blocked even with own key', (p({ chat: 16 }, 'chat', { verified: false, ownKey: true }) || '').includes('E-Mail'));
process.env.FREE_AI_DAILY_LIMIT = '5';
ok('free limit from env', p({ extract: 6 }, 'extract', { verified: true, ownKey: false }) !== null && p({ extract: 5 }, 'extract', { verified: true, ownKey: false }) === null);
delete process.env.FREE_AI_DAILY_LIMIT;
await quota.countAiRequest('u2', 'chat', { verified: true, ownKey: false });
ok('usage counted', (await quota.aiUsageToday('u2')).used === 1);

// llm: own key is used, and a failure does not fall back to the app key
const calls: string[] = [];
const realFetch = globalThis.fetch;
globalThis.fetch = (async (url: any, init: any) => {
  const auth = init?.headers?.Authorization || init?.headers?.['x-api-key'] || '';
  calls.push(`${String(url).includes('anthropic') ? 'anthropic' : 'groq'}:${auth.replace('Bearer ', '')}`);
  if (auth.includes('BROKEN')) return new Response(JSON.stringify({ error: { message: 'invalid' } }), { status: 401 });
  const body = String(url).includes('anthropic') ? { content: [{ type: 'text', text: 'hi' }] } : { choices: [{ message: { content: 'hi' } }] };
  return new Response(JSON.stringify(body), { status: 200 });
}) as typeof fetch;
const req = { messages: [{ role: 'user' as const, content: 'x' }] };
calls.length = 0;
await llm.complete(req, { allowClaude: true, userKey: { provider: 'groq', key: 'gsk_USER' } });
ok('own groq key used', calls.length === 1 && calls[0] === 'groq:gsk_USER');
calls.length = 0;
await llm.complete(req, { allowClaude: true, userKey: { provider: 'anthropic', key: 'sk-ant-USER' } });
ok('own anthropic key used', calls.length === 1 && calls[0] === 'anthropic:sk-ant-USER');
calls.length = 0;
let err: any = null;
try { await llm.complete(req, { allowClaude: true, userKey: { provider: 'groq', key: 'gsk_BROKEN' } }); } catch (e) { err = e; }
ok('broken own key -> UserKeyError', err instanceof llm.UserKeyError && /nicht mehr akzeptiert/.test(err.message));
ok('no fallback to app key', calls.length === 1 && !calls.some((c) => c.includes('APPKEY')));
calls.length = 0;
await llm.complete(req, { allowClaude: true });
ok('without own key: app key', calls.length === 1 && calls[0] === 'groq:gsk_APPKEY');
globalThis.fetch = realFetch;

console.log(`${pass} passed ${fail} failed`);
