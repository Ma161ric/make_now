/**
 * One entry point for all AI calls: Claude first, Groq as backup.
 *
 * - Claude (paid) is only used when `allowClaude` is true. Endpoints pass
 *   that only for signed-in users, so strangers cannot spend your API budget.
 * - If Claude fails (outage, rate limit, timeout, no key), the same request
 *   goes to Groq (free tier).
 *
 * - With the user's own key (see aiKeys.ts) only that key is used, with no fallback to the
 *   app's keys: a broken or exhausted own key must not quietly spend the app's budget.
 *
 * Env: ANTHROPIC_API_KEY, ANTHROPIC_MODEL (optional),
 *      GROQ_API_KEY, GROQ_MODEL (optional)
 */
import type { UserKey } from './aiKeys.js';

/** The user's own key failed; the message is meant for the user. */
export class UserKeyError extends Error {
  constructor(message: string, readonly status = 502) {
    super(message);
  }
}

export interface LlmMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface LlmRequest {
  system?: string;
  messages: LlmMessage[];
  maxTokens?: number;
  temperature?: number;
}

export interface LlmResult {
  text: string;
  provider: 'claude' | 'groq';
  model: string;
}

const CLAUDE_MODEL = () => process.env.ANTHROPIC_MODEL || 'claude-haiku-5-5';
const GROQ_MODEL = () => process.env.GROQ_MODEL || 'openai/gpt-oss-120b';
const TIMEOUT_MS = 25_000;

async function withTimeout<T>(fn: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    return await fn(ctrl.signal);
  } finally {
    clearTimeout(timer);
  }
}

async function callClaude(req: LlmRequest, key = process.env.ANTHROPIC_API_KEY): Promise<LlmResult> {
  if (!key) throw new Error('ANTHROPIC_API_KEY not set');
  const model = CLAUDE_MODEL();
  const json = await withTimeout(async (signal) => {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      signal,
      headers: {
        'x-api-key': key,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model,
        max_tokens: req.maxTokens ?? 1024,
        temperature: req.temperature ?? 0.3,
        ...(req.system ? { system: req.system } : {}),
        messages: req.messages,
      }),
    });
    const body = (await res.json().catch(() => ({}))) as any;
    if (!res.ok) throw Object.assign(new Error(`Claude ${res.status}: ${body?.error?.message || 'request failed'}`), { status: res.status });
    return body;
  });
  const text = (json.content || [])
    .filter((b: any) => b.type === 'text')
    .map((b: any) => b.text)
    .join('');
  if (!text) throw new Error('Claude returned no text');
  return { text, provider: 'claude', model };
}

async function callGroq(req: LlmRequest, key = process.env.GROQ_API_KEY): Promise<LlmResult> {
  if (!key) throw new Error('GROQ_API_KEY not set');
  const model = GROQ_MODEL();
  const reasoning = model.includes('gpt-oss');
  const json = await withTimeout(async (signal) => {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      signal,
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        // gpt-oss models think before answering and those tokens count
        // against the limit: keep thinking short and leave enough room
        ...(reasoning ? { reasoning_effort: 'low' } : {}),
        max_tokens: reasoning ? Math.max(req.maxTokens ?? 1024, 1024) : req.maxTokens ?? 1024,
        temperature: req.temperature ?? 0.3,
        messages: [...(req.system ? [{ role: 'system', content: req.system }] : []), ...req.messages],
      }),
    });
    const body = (await res.json().catch(() => ({}))) as any;
    if (!res.ok) throw Object.assign(new Error(`Groq ${res.status}: ${body?.error?.message || 'request failed'}`), { status: res.status });
    return body;
  });
  const text = json.choices?.[0]?.message?.content;
  if (!text) throw new Error('Groq returned no text');
  return { text, provider: 'groq', model };
}

/** Readable message for a failed call with the user's own key */
export function ownKeyProblem(provider: UserKey['provider'], status: number | undefined): string {
  const name = provider === 'groq' ? 'Groq' : 'Anthropic';
  if (status === 401 || status === 403) return `Dein ${name}-Schlüssel wird nicht mehr akzeptiert. Trag unter Einstellungen → KI einen neuen ein oder entferne ihn.`;
  if (status === 429) return `Dein ${name}-Konto hat gerade sein Limit erreicht. Warte kurz oder schau in dein ${name}-Konto.`;
  if (status === 402 || status === 400) return `${name} lehnt die Anfrage ab (Guthaben oder Einstellungen deines Kontos?). Schau in dein ${name}-Konto.`;
  return `${name} ist gerade nicht erreichbar. Versuch es gleich nochmal.`;
}

export async function complete(req: LlmRequest, opts: { allowClaude: boolean; userKey?: UserKey | null }): Promise<LlmResult> {
  if (opts.userKey) {
    const { provider, key } = opts.userKey;
    try {
      return provider === 'anthropic' ? await callClaude(req, key) : await callGroq(req, key);
    } catch (e) {
      const status = (e as { status?: number }).status;
      console.warn(`[llm] own ${provider} key failed:`, (e as Error).message);
      throw new UserKeyError(ownKeyProblem(provider, status), status === 429 ? 429 : 502);
    }
  }
  if (opts.allowClaude && process.env.ANTHROPIC_API_KEY) {
    try {
      return await callClaude(req);
    } catch (e) {
      console.warn('[llm] Claude failed, falling back to Groq:', (e as Error).message);
    }
  }
  return callGroq(req);
}

/** First {...} block in a model answer, parsed; null if there is none. */
export function extractJson<T = any>(text: string): T | null {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(candidate.slice(start, end + 1)) as T;
  } catch {
    return null;
  }
}

/** Shorthand for single-prompt calls. */
export function prompt(text: string, opts: { allowClaude: boolean; userKey?: UserKey | null; system?: string; maxTokens?: number; temperature?: number }) {
  return complete(
    { system: opts.system, messages: [{ role: 'user', content: text }], maxTokens: opts.maxTokens, temperature: opts.temperature },
    { allowClaude: opts.allowClaude, userKey: opts.userKey }
  );
}
