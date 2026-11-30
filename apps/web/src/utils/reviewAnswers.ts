/**
 * Evening review: which planned items the user already answered ("geschafft?"), per day.
 * One entry per user, mirrored to the account; only the last two weeks are kept.
 */
import { cloudSave, reviewsKey } from '../sync/cloudMirror';

type Answers = Record<string, string[]>; // date (YYYY-MM-DD) -> item ids
const KEEP_DAYS = 14;
const LEGACY_PREFIX = 'dayflow-review-'; // older app versions: one key per day, not per user

export function loadReviewAnswers(uid: string): Answers {
  let answers: Answers = {};
  try {
    const parsed = JSON.parse(localStorage.getItem(reviewsKey(uid)) || '{}');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) answers = parsed;
  } catch {
    /* broken entry: start empty */
  }
  return { ...readLegacy(), ...answers };
}

export function saveReviewAnswers(uid: string, date: string, ids: string[]) {
  const all = { ...loadReviewAnswers(uid), [date]: ids };
  const cutoff = new Date(Date.now() - KEEP_DAYS * 24 * 60 * 60_000).toLocaleDateString('en-CA');
  const kept = Object.fromEntries(Object.entries(all).filter(([d]) => d >= cutoff));
  try {
    localStorage.setItem(reviewsKey(uid), JSON.stringify(kept));
    dropLegacy();
  } catch {
    /* storage blocked */
  }
  cloudSave('reviews');
}

function legacyKeys(): string[] {
  const keys: string[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k?.startsWith(LEGACY_PREFIX)) keys.push(k);
    }
  } catch {
    /* storage blocked */
  }
  return keys;
}

function readLegacy(): Answers {
  const out: Answers = {};
  for (const k of legacyKeys()) {
    try {
      const ids = JSON.parse(localStorage.getItem(k) || '[]');
      if (Array.isArray(ids)) out[k.slice(LEGACY_PREFIX.length)] = ids;
    } catch {
      /* skip */
    }
  }
  return out;
}

function dropLegacy() {
  legacyKeys().forEach((k) => localStorage.removeItem(k));
}
