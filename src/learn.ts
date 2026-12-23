// „Etwas fehlt?“: what is stored when something was missing on a trip. A name is only there once: what the collection
// or this trip already knows is extended instead of added a second time. No DOM, no storage.
import type { Item, Priority, Quantity, Trip } from './data/types.ts';
import { matches, tagsOf } from './plan.ts';

export interface Wish {
  name: string;
  /** match: on trips with all of `group`; always: on every trip; once: only on this one */
  mode: 'match' | 'always' | 'once';
  group: string[];
  unless: string[];
  /** undefined: not chosen by hand – a known item keeps what it has */
  category?: string;
  priority?: Priority;
  qty?: Quantity;
}

export const foldName = (s: string): string => s.trim().toLowerCase();

/** the item of this name in the collection; `not`: the item being edited */
export function knownItem(items: Item[], name: string, not?: string): Item | undefined {
  const n = foldName(name);
  return items.find((i) => !i.trip && i.id !== not && foldName(i.name) === n);
}

const sameGroup = (a: string[], b: string[]): boolean => a.length === b.length && a.every((x) => b.indexOf(x) >= 0);

export interface Learned {
  /** an item of the list passed in (nothing to store), or a new version or a new one */
  item: Item;
  /** an entry of this trip only that `item` replaces now */
  replaces?: Item;
}

/**
 * What to store for a wish; `fresh` makes a new item (with id and time). The result is always on the list of this trip –
 * that is what it was entered for.
 */
export function learn(items: Item[], trip: Trip, wish: Wish, fresh: (fields: Omit<Item, 'id' | 'created'>) => Item): Learned {
  const name = wish.name.trim();
  const tags = tagsOf(trip.answers);
  const chosen = {
    ...(wish.category === undefined ? {} : { category: wish.category.trim() || 'Sonstiges' }),
    ...(wish.priority === undefined ? {} : { priority: wish.priority }),
    ...(wish.qty === undefined ? {} : { qty: wish.qty }),
  };
  const when = wish.mode === 'match' ? [wish.group] : [];
  const unless = wish.mode === 'match' ? wish.unless.filter((u) => !tags.has(u)) : [];
  const known = knownItem(items, name);
  const own = items.find((i) => i.trip === trip.id && foldName(i.name) === foldName(name));

  if (wish.mode === 'once') {
    // already suggested here, or entered before: nothing to add; what applies to other trips stays as it is
    if (known && !trip.free && matches(known, tags)) return { item: known };
    if (own) return { item: { ...own, ...chosen } };
    const like = known ? { category: known.category, priority: known.priority, ...(known.qty ? { qty: known.qty } : {}), ...(known.note ? { note: known.note } : {}) } : {};
    return { item: fresh({ name, category: 'Sonstiges', priority: 2, ...like, ...chosen, when: [], unless: [], trip: trip.id }) };
  }
  if (known) {
    const already = !known.when.length || known.when.some((g) => sameGroup(g, wish.group));
    const item = {
      ...known,
      ...chosen,
      when: wish.mode === 'always' ? [] : already ? known.when : known.when.concat(when),
      unless: known.unless.filter((u) => !tags.has(u)).concat(unless.filter((u) => known.unless.indexOf(u) < 0)),
    };
    return own ? { item, replaces: own } : { item };
  }
  if (own) {
    // entered as „nur diesmal“ before: the same entry is learned now, a tick stays
    const { trip: _only, ...rest } = own;
    return { item: { ...rest, ...chosen, when, unless } };
  }
  return { item: fresh({ name, category: 'Sonstiges', priority: 2, ...chosen, when, unless }) };
}
