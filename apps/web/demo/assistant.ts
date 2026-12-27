/**
 * The demo's assistant. No AI: fixed rules that pick times, days, durations and a title out of
 * German sentences. It answers in the same format as api/chat.ts, so the app treats both alike.
 */
export interface Proposal {
  kind: 'task' | 'event' | 'memory' | 'person_note';
  title: string;
  duration_min_minutes?: number;
  duration_max_minutes?: number;
  importance?: 'high' | 'medium' | 'low';
  due_date?: string;
  start_at?: string;
  end_at?: string;
  person?: string;
}
export interface PlanItem { kind: string; title: string; start: string; end: string }
export interface AssistantContext {
  now: Date;
  /** the last answer in the chat, with the note about what was proposed */
  lastAnswer?: string;
  /** names of the people in "Wissen" */
  people?: string[];
  openTasks?: string[];
  /** the plan of a day (YYYY-MM-DD) */
  dayPlan?: (date: string) => Promise<PlanItem[]>;
}

const MIN = 60_000;
const DAYS = ['sonntag', 'montag', 'dienstag', 'mittwoch', 'donnerstag', 'freitag', 'samstag'];
const SHORT_DAYS = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const EXAMPLE = '„Morgen Referat üben, etwa 45 Minuten, und Freitag um 19 Uhr Kino“';
const RULES = `In dieser Demo antworte ich nach festen Regeln, nicht mit KI. Schreib mir zum Beispiel: ${EXAMPLE}.`;

const pad = (n: number) => String(n).padStart(2, '0');
export const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hhmm = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const plusDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
/** whole words, also next to umlauts (\b only knows a-z) */
const word = (pattern: string, flags = 'iu') => new RegExp(`(?<![\\p{L}\\p{N}])(?:${pattern})(?![\\p{L}\\p{N}])`, flags);

interface Parts { title: string; day?: Date; deadline: boolean; time?: { h: number; m: number }; until?: { h: number; m: number }; minutes?: number; high: boolean; must: boolean }

const CLOCK = '(\\d{1,2})(?:[:.](\\d{2}))?';
const DAY_WORD = `heute(?: abend)?|übermorgen|morgen(?: früh| abend)?|${DAYS.join('|')}`;

function dayFrom(text: string, now: Date): Date {
  const t = text.toLowerCase();
  if (t.startsWith('heute')) return plusDays(now, 0);
  if (t.startsWith('übermorgen')) return plusDays(now, 2);
  if (t.startsWith('morgen')) return plusDays(now, 1);
  const wanted = DAYS.findIndex((d) => d.startsWith(t));
  return plusDays(now, ((wanted - now.getDay() + 6) % 7) + 1); // the next one, not today
}

/** Takes a sentence apart: what is left after removing times, days and filler words is the title */
function parse(input: string, now: Date): Parts {
  let rest = ` ${input} `;
  const p: Parts = { title: '', deadline: false, high: false, must: false };
  const take = (re: RegExp): RegExpMatchArray | null => {
    const m = rest.match(re);
    if (m) rest = `${rest.slice(0, m.index)} ${rest.slice(m.index! + m[0].length)}`;
    return m;
  };
  const time = (h?: string, m?: string) => (h !== undefined && Number(h) < 24 && Number(m || 0) < 60 ? { h: Number(h), m: Number(m || 0) } : undefined);

  // how long
  const filler = '(?:(?:das |es )?dauert |dauer |für )?(?:so |ca\\.? |circa |etwa |ungefähr |rund )*';
  const long = take(word(`${filler}(\\d+(?:[.,]\\d+)?) ?(?:stunden?|std\\.?|h)`));
  const short = take(word(`${filler}(\\d+) ?(?:minuten?|min\\.?)`));
  if (long || short) p.minutes = Math.round((long ? Number(long[1].replace(',', '.')) * 60 : 0) + (short ? Number(short[1]) : 0));
  else if (take(word(`${filler}(?:anderthalb|eineinhalb) stunden`))) p.minutes = 90;
  else if (take(word(`${filler}(?:eine[rn]? )?halbe[nr]? stunde`))) p.minutes = 30;
  else if (take(word(`${filler}(?:eine|1) stunde`))) p.minutes = 60;

  // when: day (with "bis" it is a deadline), then time
  const day = take(word(`(bis |am |diesen |nächsten )*(?:zum )?(${DAY_WORD})`));
  if (day) {
    p.day = dayFrom(day[2], now);
    p.deadline = /bis/i.test(day[0]);
  } else {
    const abbreviated = take(new RegExp(`(?<![\\p{L}\\p{N}])(bis |am )?(${SHORT_DAYS.join('|')})\\.?(?= (?:um|ab|gegen|\\d))`, 'u')) || take(new RegExp(`(?<![\\p{L}\\p{N}])([Bb]is |[Aa]m )(${SHORT_DAYS.join('|')})(?![\\p{L}\\p{N}])`, 'u'));
    if (abbreviated) {
      p.day = dayFrom(abbreviated[2], now);
      p.deadline = /bis/i.test(abbreviated[1] || '');
    }
  }
  const range = take(word(`(?:von )?${CLOCK}(?: uhr)? ?(?:bis|-|–) ?${CLOCK} uhr`));
  if (range) {
    p.time = time(range[1], range[2]);
    p.until = time(range[3], range[4]);
  } else {
    const half = take(word('(?:um |gegen |ab )?halb (\\d{1,2})'));
    if (half) p.time = time(String((Number(half[1]) + 23) % 24), '30');
    const at = half ? null : take(word(`(?:um |gegen |ab )?${CLOCK} uhr(?: (\\d{2}))?`)) || take(word(`(?:um|gegen|ab) ${CLOCK}`)) || take(word('(\\d{1,2}):(\\d{2})'));
    if (at) p.time = time(at[1], at[2] || at[3]);
  }

  p.high = !!take(word('(?:sehr |ganz )?(?:wichtig|dringend)|unbedingt'));
  p.must = word('muss|müsste|müssen|sollte|soll|will|möchte|erledigen|aufgabe').test(rest);

  // filler words at the start, e.g. "ich muss noch die"
  rest = rest.replace(/\s+/g, ' ').replace(/^[\s,.:;!–-]+|[\s,.:;!–-]+$/g, '');
  const start = word('und|dann|danach|auch|außerdem|bitte|noch|ich|wir|muss|müsste|müssen|sollte|soll|will|möchte|habe|hab|haben|ist|mal|da|der|die|das|den|dem|einen|eine|ein|mein|meine|meinen', 'iu');
  for (let m = rest.match(start); m?.index === 0 && rest.length > m[0].length; m = rest.match(start)) rest = rest.slice(m[0].length).replace(/^[\s,.:]+/, '');
  if (word('und|dann|danach|auch|noch|bitte|ich|ist|das|es|lieber|doch|besser|oder').test(rest) && !rest.includes(' ')) rest = '';
  p.title = rest ? rest[0].toUpperCase() + rest.slice(1) : '';
  return p;
}

/** Sentences, and parts joined with "und" or a comma when each part has its own time or duration */
function segments(text: string): string[] {
  const hasOwn = (s: string) => word(`muss|müsste|soll|dauert|dann|${DAY_WORD}|\\d+ ?(?:uhr|min\\.?|minuten?|std\\.?|h|stunden?)|um \\d+|halbe stunde|eine stunde`).test(s) || new RegExp(`(?<!\\p{L})(?:${SHORT_DAYS.join('|')}) um`, 'u').test(s);
  return text
    .split(/(?<=\p{L}{3}|\d{3})[.!?]+\s+|[;\n]+/u)
    .flatMap((sentence) => sentence.split(/,\s+|\s+und\s+/i).reduce<string[]>((parts, part) => {
      const last = parts[parts.length - 1];
      if (last !== undefined && !(hasOwn(part) && hasOwn(last)) && !/^(?:dauert|etwa|ca|ungefähr)/i.test(part)) {
        const joint = sentence.slice(sentence.indexOf(last) + last.length).match(/^(?:,\s+|\s+und\s+)/i)?.[0] ?? ' ';
        parts[parts.length - 1] = `${last}${joint}${part}`;
      } else parts.push(part);
      return parts;
    }, []))
    .map((s) => s.trim())
    .filter(Boolean);
}

function toEvent(title: string, p: Parts, now: Date): Proposal {
  const base = p.day ?? plusDays(now, 0);
  let start = new Date(base.getFullYear(), base.getMonth(), base.getDate(), p.time!.h, p.time!.m);
  if (!p.day && start <= now) start = new Date(base.getFullYear(), base.getMonth(), base.getDate() + 1, p.time!.h, p.time!.m);
  let end = new Date(start.getTime() + (p.minutes || 60) * MIN);
  if (p.until) {
    end = new Date(start.getFullYear(), start.getMonth(), start.getDate(), p.until.h, p.until.m);
    if (end <= start) end = new Date(end.getTime() + 24 * 60 * MIN);
  }
  return { kind: 'event', title, start_at: start.toISOString(), end_at: end.toISOString() };
}

/** A guess when no duration was given */
function usualMinutes(title: string): [number, number] {
  if (word('anrufen|abholen|mail|mails|antworten|müll|überweisen').test(title)) return [10, 20];
  if (word('lernen|schreiben|vorbereiten|steuer|referat|hausarbeit|bewerbung|übungsblatt|putzen').test(title)) return [60, 90];
  return [30, 30];
}

function toTask(title: string, p: Parts): Proposal {
  const [min, max] = p.minutes ? [p.minutes, p.minutes] : usualMinutes(title);
  const clamp = (n: number) => Math.min(480, Math.max(5, n));
  return { kind: 'task', title, duration_min_minutes: clamp(min), duration_max_minutes: clamp(max), importance: p.high ? 'high' : 'medium', ...(p.day ? { due_date: ymd(p.day) } : {}) };
}

/** Tasks and appointments in a text. `strict`: only what clearly is one (chat); otherwise everything (note field). */
export function recognise(text: string, now: Date, strict = true): Proposal[] {
  const found: { p: Parts; title: string }[] = [];
  for (const s of segments(text)) {
    const p = parse(s, now);
    const last = found[found.length - 1];
    if (!p.title) {
      // "dauert 1,5 Stunden" on its own belongs to what came before
      if (last) Object.assign(last.p, { minutes: p.minutes ?? last.p.minutes, day: p.day ?? last.p.day, time: p.time ?? last.p.time, until: p.until ?? last.p.until, high: p.high || last.p.high });
      continue;
    }
    const doing = /\p{L}{2,}(?:en|ern|eln)$/u.test(p.title);
    if (strict && !p.time && !p.day && !p.minutes && !p.must && !p.high && !doing) continue;
    found.push({ p, title: p.title.slice(0, 200) });
  }
  return found.slice(0, 5).map(({ p, title }) => (p.time && !p.deadline ? toEvent(title, p, now) : toTask(title, p)));
}

const isQuestion = (t: string) => /\?\s*$/.test(t) || /^(?:was|wann|wie|wer|wo|welche|kannst|hab(?:e)? ich)\s/i.test(t);
const dayName = (d: Date, now: Date) => {
  const diff = Math.round((plusDays(d, 0).getTime() - plusDays(now, 0).getTime()) / 86_400_000);
  return diff === 0 ? 'Heute' : diff === 1 ? 'Morgen' : d.toLocaleDateString('de-DE', { weekday: 'long' });
};

async function answerQuestion(text: string, ctx: AssistantContext): Promise<string> {
  if (word('aufgaben?|to-?dos?').test(text)) {
    const open = ctx.openTasks || [];
    return open.length ? `Offen sind gerade ${open.length}: ${open.join(', ')}.` : 'Gerade ist nichts offen.';
  }
  const day = parse(text, ctx.now).day ?? plusDays(ctx.now, 0);
  const today = ymd(day) === ymd(ctx.now);
  if (!ctx.dayPlan || !word(`steht|ansteht|an|vor|frei|zeit|plan|geplant|termine?|${DAY_WORD}`).test(text)) return RULES;
  const items = (await ctx.dayPlan(ymd(day))).filter((i) => !today || new Date(i.end) > ctx.now);
  if (word('frei|zeit').test(text)) {
    const free = items.filter((i) => i.kind === 'free');
    if (free.length) return `${dayName(day, ctx.now)} hast du frei: ${free.map((i) => `${hhmm(new Date(i.start))} bis ${hhmm(new Date(i.end))}`).join(' und ')}.`;
    if (today) return 'Heute ist keine größere Lücke mehr frei.';
  }
  const list = items.filter((i) => i.kind !== 'free');
  if (!list.length) return `${dayName(day, ctx.now)} steht ${today ? 'nichts mehr' : 'noch nichts'} an.`;
  return `${dayName(day, ctx.now)} steht ${today ? 'noch ' : ''}an: ${list.map((i) => `${hhmm(new Date(i.start))} ${i.title}`).join(', ')}.`;
}

/** "lieber um 20 Uhr": new time for the appointment proposed last */
function changedEvent(text: string, ctx: AssistantContext): Proposal | null {
  const last = [...(ctx.lastAnswer || '').matchAll(/Termin "([^"]+)"([^;\]]*), noch offen/g)].pop();
  if (!last) return null;
  const p = parse(text, ctx.now);
  if (p.title || (!p.time && !p.day)) return null;
  const old = last[2].match(/(\d{2})\.(\d{2})\.,? (\d{2}):(\d{2})/);
  if (!old) return null;
  const month = Number(old[2]) - 1;
  const year = ctx.now.getFullYear() + (month < ctx.now.getMonth() ? 1 : 0);
  return toEvent(last[1], { ...p, day: p.day ?? new Date(year, month, Number(old[1])), time: p.time ?? { h: Number(old[3]), m: Number(old[4]) } }, ctx.now);
}

export async function answer(message: string, ctx: AssistantContext): Promise<{ reply: string; proposals: Proposal[] }> {
  const text = message.trim();
  const say = (reply: string, proposals: Proposal[] = []) => ({ reply, proposals });

  if (/^(?:hallo|hi|hey|moin|servus|guten (?:morgen|tag|abend))[\s!.,]*$/i.test(text)) return say(`Hi! ${RULES}`);
  if (/^(?:danke|vielen dank|super|perfekt|ok|okay|passt|cool|ja|nein)[\s\p{L}]{0,12}[!.]*$/iu.test(text)) return say('Gern. Sag Bescheid, wenn noch etwas ansteht.');

  const changed = changedEvent(text, ctx);
  if (changed) return say('Klar, ich habe den Vorschlag angepasst.', [changed]);
  if (isQuestion(text)) return say(await answerQuestion(text, ctx));

  const remember = text.match(/^(?:bitte )?merk(?:e)? dir(?: bitte)?[,:]?\s+(?:dass )?(.+)$/isu);
  if (remember) {
    let fact = remember[1].replace(/[.!]+$/, '');
    // "dass ich morgens keinen Sport mag" -> "mag morgens keinen Sport"
    const clause = /\sdass\s/i.test(text) ? fact.match(/^ich (.+) (\p{L}+)$/iu) : null;
    if (clause) fact = `${clause[2]} ${clause[1]}`;
    return say('Soll ich mir das merken?', [{ kind: 'memory', title: fact[0].toUpperCase() + fact.slice(1) }]);
  }

  const proposals = recognise(text, ctx.now);
  const person = (ctx.people || []).find((name) => new RegExp(`^${name.replace(/[^\p{L}\p{N} ]/gu, '.')} (?:mag|hat|ist|liebt|hasst|isst|trinkt|arbeitet|wohnt) `, 'iu').test(text));
  if (person && !proposals.some((p) => p.kind === 'event')) {
    const note = text.slice(person.length).trim().replace(/[.!]+$/, '');
    return say(`Soll ich das bei ${person} notieren?`, [{ kind: 'person_note', person, title: note[0].toUpperCase() + note.slice(1) }]);
  }
  if (!proposals.length) return say(RULES);

  const events = proposals.filter((p) => p.kind === 'event').length;
  const tasks = proposals.length - events;
  const parts = [tasks && (tasks === 1 ? 'eine Aufgabe' : `${tasks} Aufgaben`), events && (events === 1 ? 'einen Termin' : `${events} Termine`)].filter(Boolean);
  return say(`Ich habe ${parts.join(' und ')} erkannt. Passt das so?`, proposals);
}
