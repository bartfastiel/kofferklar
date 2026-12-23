// The configurator without DOM: which screens a trip asks, answers that follow the kind of trip until chosen by hand,
// what is kept when saving, and the draft that survives leaving the configurator (src/views/wizard.ts).
import { QUESTIONS, tagLabel } from './data/questions.ts';
import type { Answers, Trip } from './data/types.ts';
import { defaultTitle, tagsOf } from './plan.ts';

/** what the configurator edits; for a new trip kept as a draft on the device until it is saved */
export interface Draft {
  answers: Answers;
  /** as typed; only used once `titleTouched` (otherwise the title follows the answers) */
  title: string;
  titleTouched: boolean;
  /** first day (YYYY-MM-DD) or '' */
  start: string;
  /** answers chosen by hand (`nights` or a question id): presets never change them */
  touched: string[];
  /** a new trip: the screen to resume on */
  step?: string;
}

export const MAX_NIGHTS = 60;

/** every screen in order: the kind, the nights, the questions, the overview with the name */
const ORDER = ['kind', 'nights', ...QUESTIONS.map((q) => q.id), 'done'];

/** the screens these answers ask for (the accommodation only with a night) */
export function steps(a: Answers): string[] {
  const tags = tagsOf(a);
  return ['kind', 'nights', ...QUESTIONS.filter((q) => !q.when || q.when(tags)).map((q) => q.id), 'done'];
}

/** an unknown screen starts at the beginning; one that is not asked (any more) gives way to the next */
export function resolveStep(a: Answers, id: string | null | undefined): string {
  const all = steps(a);
  if (id && all.indexOf(id) >= 0) return id;
  const i = id ? ORDER.indexOf(id) : -1;
  if (i < 0) return 'kind';
  for (const s of ORDER.slice(i + 1)) if (all.indexOf(s) >= 0) return s;
  return 'done';
}

export function newDraft(): Draft {
  return { answers: { kind: '', nights: 1, pick: {} }, title: '', titleTouched: false, start: '', touched: [] };
}

const copy = (a: Answers): Answers => JSON.parse(JSON.stringify(a)) as Answers;

/** what an existing trip's answers start from; its title follows the answers only if it was never changed by hand */
export function draftOf(t: Trip): Draft {
  return {
    answers: copy(t.answers),
    title: t.title,
    titleTouched: t.title !== defaultTitle(t.answers, tagLabel),
    start: t.start || '',
    touched: ['nights', ...Object.keys(t.answers.pick)],
  };
}

/** nothing chosen yet: not worth resuming */
export function isEmpty(d: Draft): boolean {
  return !d.answers.kind && !d.touched.length && !d.start && !(d.titleTouched && d.title.trim());
}

/** a draft read back from storage, or undefined if it is not one (old format, damaged) */
export function parseDraft(x: unknown): Draft | undefined {
  const d = x as Draft | null | undefined;
  if (!d || typeof d !== 'object' || !d.answers || typeof d.answers !== 'object') return undefined;
  const a = d.answers;
  if (typeof a.kind !== 'string' || typeof a.nights !== 'number' || !a.pick || typeof a.pick !== 'object') return undefined;
  const pick: Record<string, string[]> = {};
  for (const k of Object.keys(a.pick)) if (Array.isArray(a.pick[k])) pick[k] = a.pick[k].filter((t) => typeof t === 'string');
  return {
    answers: { kind: a.kind, nights: clampNights(a.nights), pick },
    title: typeof d.title === 'string' ? d.title : '',
    titleTouched: d.titleTouched === true,
    start: typeof d.start === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.start) ? d.start : '',
    touched: Array.isArray(d.touched) ? d.touched.filter((t) => typeof t === 'string') : [],
    ...(typeof d.step === 'string' ? { step: d.step } : {}),
  };
}

export function clampNights(n: number): number {
  return Number.isFinite(n) ? Math.max(0, Math.min(MAX_NIGHTS, Math.round(n))) : 1;
}

const touch = (d: Draft, key: string): void => {
  if (d.touched.indexOf(key) < 0) d.touched.push(key);
};

/**
 * Chooses the kind of trip. Until chosen by hand, the nights and activities follow it: a day trip has no night, a
 * business trip means working; changing the kind again takes such a preset back.
 */
export function setKind(d: Draft, kind: string): void {
  d.answers.kind = kind;
  if (d.touched.indexOf('nights') < 0) d.answers.nights = kind === 'ausflug' ? 0 : 1;
  if (d.touched.indexOf('activities') < 0) {
    if (kind === 'dienstreise') d.answers.pick.activities = ['arbeit'];
    else delete d.answers.pick.activities;
  }
}

export function setNights(d: Draft, n: number): void {
  d.answers.nights = clampNights(n);
  touch(d, 'nights');
}

export function setPick(d: Draft, question: string, sel: string[]): void {
  d.answers.pick[question] = sel.slice();
  touch(d, question);
}

/** the name as it will be saved: typed by hand, or else made from the answers */
export function titleOf(d: Draft): string {
  return (d.titleTouched && d.title.trim()) || defaultTitle(cleanAnswers(d.answers), tagLabel);
}

/** the answers as saved: only the questions that are asked (no accommodation without a night), no empty choices */
export function cleanAnswers(a: Answers): Answers {
  const asked = new Set(steps(a));
  const pick: Record<string, string[]> = {};
  for (const k of Object.keys(a.pick)) if (asked.has(k) && a.pick[k] && a.pick[k].length) pick[k] = a.pick[k].slice();
  return { kind: a.kind, nights: clampNights(a.nights), pick };
}
