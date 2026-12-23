// Shape check for synced records (src/data/types.ts). A record the app cannot read – an item without `when`, a trip
// without `checked` – would break the packing list on every device, so the server does not store it. Optional fields
// may be missing or null, unknown fields are kept (a newer app may add some).

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown, max: number): boolean => typeof v === 'string' && v.length <= max;
const num = (v: unknown): boolean => typeof v === 'number' && Number.isFinite(v);
const none = (v: unknown): boolean => v === undefined || v === null;
const tags = (v: unknown, max = 50): boolean => Array.isArray(v) && v.length <= max && v.every((t) => str(t, 100));
const flags = (v: unknown): boolean => isObj(v) && Object.values(v).every((x) => typeof x === 'boolean');

/** plain data nested at most `levels` deep (very deep nesting chokes the browser's structured clone) */
function shallow(v: unknown, levels: number): boolean {
  if (!v || typeof v !== 'object') return true;
  if (levels === 0) return false;
  return Object.values(v).every((x) => shallow(x, levels - 1));
}

function item(d: Record<string, unknown>): string {
  if (!str(d.name, 10000) || !(d.name as string).trim()) return 'name';
  if (!str(d.category, 10000)) return 'category';
  if (d.priority !== 1 && d.priority !== 2 && d.priority !== 3) return 'priority';
  if (!Array.isArray(d.when) || d.when.length > 100 || !d.when.every((g) => tags(g))) return 'when';
  if (!tags(d.unless)) return 'unless';
  const q = d.qty;
  if (!none(q) && !(isObj(q) && (q.per === 'day' || q.per === 'night') && ['every', 'add', 'max'].every((k) => none(q[k]) || num(q[k])))) return 'qty';
  if (!none(d.note) && !str(d.note, 20000)) return 'note';
  if (!none(d.trip) && !str(d.trip, 100)) return 'trip';
  if (!none(d.who) && !tags(d.who, 100)) return 'who';
  return '';
}

function trip(d: Record<string, unknown>): string {
  if (!str(d.title, 10000)) return 'title';
  const a = d.answers;
  if (!isObj(a) || !str(a.kind, 100) || !num(a.nights) || !isObj(a.pick) || !Object.values(a.pick).every((p) => tags(p))) return 'answers';
  if (!flags(d.checked)) return 'checked';
  if (!flags(d.skipped)) return 'skipped';
  if (!none(d.start) && !str(d.start, 32)) return 'start';
  if (!none(d.people) && !tags(d.people, 100)) return 'people';
  if (!none(d.done) && typeof d.done !== 'boolean') return 'done';
  if (!none(d.free) && typeof d.free !== 'boolean') return 'free';
  // times of the single changes (src/data/merge.ts)
  if (!none(d.touched) && !(isObj(d.touched) && Object.values(d.touched).every((t) => num(t) && Math.abs(t as number) <= Number.MAX_SAFE_INTEGER))) return 'touched';
  return '';
}

function person(d: Record<string, unknown>): string {
  if (!str(d.name, 10000) || !(d.name as string).trim()) return 'name';
  if (!none(d.kid) && typeof d.kid !== 'boolean') return 'kid';
  return '';
}

/** why the data of a (not deleted) record cannot be stored, or '' if it is fine */
export function invalidRecord(store: string, id: string, data: unknown): string {
  if (!isObj(data)) return 'no object';
  if (!none(data.id) && data.id !== id) return 'id';
  if (!none(data.created) && !num(data.created)) return 'created';
  if (!shallow(data, 6)) return 'nested too deeply';
  return store === 'items' ? item(data) : store === 'trips' ? trip(data) : store === 'people' ? person(data) : 'store';
}
