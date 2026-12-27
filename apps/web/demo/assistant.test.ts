import { describe, expect, it } from 'vitest';
import { answer, recognise, type AssistantContext } from './assistant';

const now = new Date(2027, 0, 12, 11, 5); // a Tuesday
const at = (d: number, h: number, m = 0) => new Date(2027, 0, d, h, m).toISOString();
const ctx: AssistantContext = { now };

describe('recognise', () => {
  it('reads a task with its duration in the next sentence part, and an appointment', () => {
    expect(recognise('Morgen Übungsblatt fertig machen, dauert so 1,5 Stunden. Und Donnerstag um 18 Uhr Lerngruppe.', now)).toEqual([
      { kind: 'task', title: 'Übungsblatt fertig machen', duration_min_minutes: 90, duration_max_minutes: 90, importance: 'medium', due_date: '2027-01-13' },
      { kind: 'event', title: 'Lerngruppe', start_at: at(14, 18), end_at: at(14, 19) },
    ]);
  });
  it('understands the example the app itself shows', () => {
    expect(recognise('Muss noch die Steuer machen und Do um 14 Uhr Wohnung anschauen', now)).toMatchObject([
      { kind: 'task', title: 'Steuer machen' },
      { kind: 'event', title: 'Wohnung anschauen', start_at: at(14, 14) },
    ]);
  });
  it('understands the example it suggests', () => {
    expect(recognise('Morgen Referat üben, etwa 45 Minuten, und Freitag um 19 Uhr Kino', now)).toMatchObject([
      { kind: 'task', title: 'Referat üben', duration_min_minutes: 45, due_date: '2027-01-13' },
      { kind: 'event', title: 'Kino', start_at: at(15, 19) },
    ]);
  });
  it('keeps "Butter und Milch" together', () => {
    expect(recognise('Butter und Milch kaufen', now)).toMatchObject([{ kind: 'task', title: 'Butter und Milch kaufen' }]);
  });
  it('reads time ranges, half hours and passed times', () => {
    expect(recognise('Freitag von 14 bis 16:30 Uhr Workshop', now)).toEqual([{ kind: 'event', title: 'Workshop', start_at: at(15, 14), end_at: at(15, 16, 30) }]);
    expect(recognise('heute um halb 8 Laufen gehen', now)).toMatchObject([{ start_at: at(12, 7, 30) }]);
    expect(recognise('um 9 Uhr Zahnarzt', now)).toMatchObject([{ title: 'Zahnarzt', start_at: at(13, 9) }]);
  });
  it('treats "bis" as a deadline, not as an appointment', () => {
    expect(recognise('Bis Freitag unbedingt Bewerbung abschicken', now)).toMatchObject([{ kind: 'task', title: 'Bewerbung abschicken', due_date: '2027-01-15', importance: 'high' }]);
  });
  it('the same weekday means next week', () => {
    expect(recognise('Dienstag um 10 Uhr Seminar', now)).toMatchObject([{ start_at: at(19, 10) }]);
  });
  it('the note field takes anything as a task', () => {
    expect(recognise('Geschenk Mia', now)).toEqual([]);
    expect(recognise('Geschenk Mia', now, false)).toMatchObject([{ kind: 'task', title: 'Geschenk Mia' }]);
  });
});

describe('answer', () => {
  it('says that it is not an AI when it does not understand', async () => {
    const r = await answer('Heut war ein komischer Tag', ctx);
    expect(r.proposals).toEqual([]);
    expect(r.reply).toContain('nicht mit KI');
  });
  it('moves the appointment proposed last', async () => {
    const lastAnswer = 'Ok\n[Vorgeschlagen: Termin "Lerngruppe" Do., 14.01., 18:00–19:00, noch offen]';
    expect((await answer('lieber um 20 Uhr', { now, lastAnswer })).proposals).toEqual([{ kind: 'event', title: 'Lerngruppe', start_at: at(14, 20), end_at: at(14, 21) }]);
  });
  it('remembers facts and notes about known people', async () => {
    expect((await answer('Merk dir, dass ich morgens keinen Sport mag', ctx)).proposals).toEqual([{ kind: 'memory', title: 'Mag morgens keinen Sport' }]);
    expect((await answer('Alex mag keinen Kaffee', { now, people: ['Alex'] })).proposals).toEqual([{ kind: 'person_note', person: 'Alex', title: 'Mag keinen Kaffee' }]);
  });
  it('answers questions from the plan', async () => {
    const dayPlan = async () => [
      { kind: 'event', title: 'Vorlesung', start: at(12, 9), end: at(12, 10) },
      { kind: 'event', title: 'Teammeeting', start: at(12, 15), end: at(12, 16) },
      { kind: 'free', title: 'Frei', start: at(12, 16), end: at(12, 18) },
    ];
    expect((await answer('Was steht heute noch an?', { now, dayPlan })).reply).toBe('Heute steht noch an: 15:00 Teammeeting.');
    expect((await answer('Wann hab ich heute Zeit?', { now, dayPlan })).reply).toBe('Heute hast du frei: 16:00 bis 18:00.');
    expect((await answer('Welche Aufgaben sind offen?', { now, openTasks: ['Wäsche'] })).reply).toContain('Wäsche');
  });
});
