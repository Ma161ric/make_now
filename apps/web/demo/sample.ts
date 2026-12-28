/** Sample data: a student's week around today. Every person and appointment is made up. */
import { DEMO_UID, writeDoc } from './store';

type Slot = [start: string, end: string, title: string, location?: string];

/** Appointments by weekday, Sunday first */
const APPOINTMENTS: Slot[][] = [
  [['15:00', '17:00', 'Kaffee bei Oma']],
  [['10:15', '11:45', 'Vorlesung', 'Hauptgebäude'], ['14:00', '15:30', 'Übung', 'Raum 204']],
  [['09:00', '10:30', 'Vorlesung', 'Hauptgebäude'], ['18:30', '20:00', 'Kochen mit Alex']],
  [['10:15', '11:45', 'Seminar', 'Raum 118'], ['16:00', '17:30', 'Lerngruppe', 'Bibliothek']],
  [['12:15', '13:45', 'Vorlesung', 'Hauptgebäude'], ['16:00', '17:00', 'Teammeeting', 'Online']],
  [['09:00', '10:30', 'Übung', 'Raum 204'], ['16:00', '17:00', 'Café mit Mia']],
  [['11:00', '13:30', 'Wanderung mit Mia']],
];
/** What was planned (and done) on past days, in the gaps of the appointments above */
const DONE: Slot[][] = [
  [['11:00', '11:30', 'Woche planen']],
  [['12:15', '13:15', 'Folien durchgehen'], ['16:00', '16:20', 'Wäsche']],
  [['11:00', '12:00', 'Zusammenfassung schreiben'], ['14:00', '14:30', 'Einkaufen']],
  [['12:30', '14:00', 'Literatur suchen']],
  [['10:00', '11:30', 'Übungsblatt anfangen'], ['14:30', '14:50', 'Miete überweisen']],
  [['11:00', '12:30', 'Projekt aufräumen']],
  [['15:00', '16:00', 'Wohnung putzen']],
];

export function loadSampleData(now = new Date()) {
  const user = `users/${DEMO_UID}`;
  const blocks = `dayflow_blocks/${DEMO_UID}/items`;
  const day = (offset: number, time = '00:00') => {
    const [h, m] = time.split(':').map(Number);
    return new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, h, m);
  };
  const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  let count = 0;
  const id = (prefix: string) => `${prefix}-${++count}`;

  const appointment = (offset: number, [start, end, title, location]: Slot) =>
    writeDoc(`${blocks}/${id('termin')}`, { title, kind: 'appointment', start: day(offset, start), end: day(offset, end), location });

  const task = (title: string, minutes: number, more: Record<string, unknown> = {}) => {
    const taskId = id('aufgabe');
    writeDoc(`${user}/items/${taskId}`, {
      id: taskId, title, status: 'open', importance: 'medium', estimation_source: 'ai',
      duration_min_minutes: minutes, duration_max_minutes: minutes,
      created_at: day(-3, '18:00'), updated_at: day(-3, '18:00'), user_id: DEMO_UID, ...more,
    });
    return taskId;
  };
  const planned = (offset: number, start: string, end: string, title: string, taskId: string, kind: 'task' | 'sport' = 'task') =>
    writeDoc(`${blocks}/${id('block')}`, {
      title, kind, task_id: taskId, plan_date: ymd(day(offset)), start: day(offset, start), end: day(offset, end),
      planned_start: day(offset, start).toISOString(), planned_end: day(offset, end).toISOString(),
    });
  const minutesOf = (start: string, end: string) => (day(0, end).getTime() - day(0, start).getTime()) / 60_000;

  // the days around today
  for (let offset = -7; offset <= 13; offset++) {
    if (offset === 0) continue;
    const weekday = day(offset).getDay();
    APPOINTMENTS[weekday].forEach((slot) => appointment(offset, slot));
    if (offset > 0) continue;
    for (const [start, end, title] of DONE[weekday]) {
      planned(offset, start, end, title, task(title, minutesOf(start, end), { status: 'done', completed_at: day(offset, end) }));
    }
  }

  // today: it is 11:05, the exercise sheet is running
  const weekend = [0, 6].includes(now.getDay());
  appointment(0, weekend ? ['09:00', '10:30', 'Frühstück mit Mia'] : ['09:00', '10:30', 'Vorlesung', 'Hauptgebäude']);
  appointment(0, ['12:30', '13:15', 'Mittagessen mit Alex', 'Mensa']);
  appointment(0, weekend ? ['15:00', '16:00', 'Flohmarkt', 'Stadtpark'] : ['15:00', '16:00', 'Teammeeting', 'Online']);
  planned(0, '08:30', '08:50', 'Mails beantworten', task('Mails beantworten', 20, { status: 'done', completed_at: day(0, '08:48') }));
  planned(0, '10:45', '12:00', 'Übungsblatt fertig machen', task('Übungsblatt fertig machen', 75, { importance: 'high', due_at: day(1, '12:00') }));
  planned(0, '13:30', '14:15', 'Bewerbung überarbeiten', task('Bewerbung überarbeiten', 45, { importance: 'high' }));
  planned(0, '16:15', '16:35', 'Paket abholen', task('Paket abholen', 20));
  planned(0, '18:00', '19:30', 'Sport', 'sport', 'sport');

  // open, not planned yet
  task('Referat vorbereiten', 90, { importance: 'high', due_at: day(4, '12:00') });
  task('Einkaufen', 30);
  task('Oma anrufen', 15);
  task('Fahrrad reparieren', 45, { importance: 'low' });
  task('Blumen gießen', 10, { importance: 'low', repeat: 'weekly' });

  writeDoc(`calendar_connections/${DEMO_UID}`, {
    provider: 'local',
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    status: 'ok',
    ics_urls: [],
    feed_token: 'demo',
    last_sport_date: ymd(day(0)),
    settings: { windowStartHour: 9, windowEndHour: 20, maxBlocks: 4, maxPlannedMinutes: 480, sportLabel: 'Sport', sportMinutes: 90, bufferBeforeEventsMinutes: 15 },
  });

  // what the assistant knows
  const created_at = day(-10, '19:00').toISOString();
  ['Mag morgens keinen Sport', 'Braucht 15 Minuten bis zur Uni'].forEach((text) => writeDoc(`${user}/memories/${id('wissen')}`, { text, created_at, source: 'chat' }));
  const person = (name: string, about: string, note: string) =>
    writeDoc(`${user}/people/${id('person')}`, { name, about, notes: [{ id: id('notiz'), text: note, created_at }], created_at, updated_at: created_at });
  person('Alex', 'Aus dem Studium', 'Isst kein Fleisch');
  person('Mia', 'Schwester', 'Wünscht sich ein Kochbuch');
  writeDoc(`${user}/saved/${id('gemerkt')}`, { note: 'Rezept für Ramen ausprobieren', status: 'open', via: 'app', created_at });

  // a chat that has just begun, with two proposals to accept
  const local = (key: string, value: unknown) => {
    try {
      localStorage.setItem(`${key}_${DEMO_UID}`, typeof value === 'string' ? value : JSON.stringify(value));
    } catch {
      /* storage blocked: the chat starts empty */
    }
  };
  const proposal = { source: 'chat', msg_id: 'chat-2', created_at: now.toISOString() };
  local('dayflow_onboarded', 'true');
  local('dayflow_chat', [
    { id: 'chat-1', role: 'user', content: 'Morgen Vortrag üben, dauert so eine Stunde. Und übermorgen um 20 Uhr Spieleabend.' },
    { id: 'chat-2', role: 'assistant', content: 'Ich habe eine Aufgabe und einen Termin erkannt. Passt das so?', order: ['vorschlag-1', 'vorschlag-2'] },
  ]);
  local('dayflow_suggestions', [
    { ...proposal, id: 'vorschlag-1', kind: 'task', title: 'Vortrag üben', duration_min_minutes: 60, duration_max_minutes: 60, importance: 'medium', due_at: day(1, '12:00').toISOString() },
    { ...proposal, id: 'vorschlag-2', kind: 'event', title: 'Spieleabend', duration_min_minutes: 60, duration_max_minutes: 60, importance: 'high', start_at: day(2, '20:00').toISOString(), end_at: day(2, '21:00').toISOString() },
  ]);
}
