// Two versions of the same trip become one, so people can pack the same list at the same time (also offline): every tick
// and every field carries the time of its last change (`touched`), and for each the later change wins. Runs on the
// server and on every device. Without it the newer record would win as a whole and swallow the other person's ticks.
import type { Trip } from './types.ts';

/** fields merged one by one; their key in `touched` starts with a dot (item ids never do) */
const FIELDS = ['title', 'answers', 'start', 'done', 'people'] as const;

type Loose = Record<string, unknown>;
const obj = (v: unknown): Loose => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Loose) : {});
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function take(target: Loose, source: Loose, key: string): void {
  if (source[key] === undefined) delete target[key];
  else target[key] = source[key];
}

/** key in `touched` for one person coming along or not; `.people` stays for devices that only know the whole list */
const PERSON = '.people@';

/** who comes along: the later list, then person by person the later change, so people added on two devices all stay */
function mergePeople(a: Loose, b: Loose, limit: number): unknown {
  const time = (t: Loose, key: string) => Math.min(Number(obj(t.touched)[key]) || 0, limit);
  const has = (t: Loose, id: string) => Array.isArray(t.people) && t.people.indexOf(id) >= 0;
  const [base, other] = time(a, '.people') > time(b, '.people') ? [a, b] : [b, a];
  let list = base.people;
  for (const key of Object.keys(obj(other.touched))) {
    if (!key.startsWith(PERSON) || time(other, key) <= time(base, key)) continue;
    const id = key.slice(PERSON.length);
    if (has(other, id) === has(base, id)) continue;
    const now: unknown[] = Array.isArray(list) ? list : [];
    list = has(other, id) ? [...now, id] : now.filter((x) => x !== id);
  }
  return list;
}

/** `newer` is the base (also for data from before `touched`); `limit`: times beyond it do not count as later */
export function mergeTrips(older: Trip, newer: Trip, limit = Infinity): Trip {
  const a = older as unknown as Loose;
  const b = newer as unknown as Loose;
  const out: Loose = { ...b };
  const from = obj(a.touched);
  const touched: Loose = { ...obj(b.touched) };
  const checked: Loose = { ...obj(b.checked) };
  const skipped: Loose = { ...obj(b.skipped) };
  let changed = false;
  for (const key of Object.keys(from)) {
    const t = Math.min(Number(from[key]) || 0, limit);
    if (t <= Math.min(Number(touched[key]) || 0, limit)) continue;
    changed = true;
    touched[key] = t;
    if (key[0] === '.') {
      const field = key.slice(1);
      if ((FIELDS as readonly string[]).indexOf(field) >= 0) take(out, a, field);
    } else {
      take(checked, obj(a.checked), key);
      take(skipped, obj(a.skipped), key);
    }
  }
  if (changed) take(out, { people: mergePeople(a, b, limit) }, 'people');
  return (changed ? { ...out, checked, skipped, touched } : newer) as unknown as Trip;
}

/** notes in `touched` what is different from `before`; later than anything seen so far, even if this clock is slow */
export function stamp(before: Trip, after: Trip, now: number): Trip {
  const keys: string[] = FIELDS.filter((f) => !same(before[f], after[f])).map((f) => '.' + f);
  for (const id of new Set([...Object.keys(before.checked), ...Object.keys(after.checked), ...Object.keys(before.skipped), ...Object.keys(after.skipped)])) {
    if (!!before.checked[id] !== !!after.checked[id] || !!before.skipped[id] !== !!after.skipped[id]) keys.push(id);
  }
  const [was, is] = [before.people || [], after.people || []];
  for (const id of new Set([...was, ...is])) if (was.includes(id) !== is.includes(id)) keys.push(PERSON + id);
  if (!keys.length) return after;
  const touched = { ...before.touched };
  for (const k of keys) touched[k] = Math.max(now, (touched[k] || 0) + 1);
  return { ...after, touched };
}
