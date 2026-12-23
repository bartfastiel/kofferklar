// Just enough IndexedDB for src/data/store.ts: writing transactions run one after the other, reading ones see the state
// at their start, answers come asynchronously.
type Row = { id: string };
const stores = new Map<string, Map<string, unknown>>();
const tick = () => new Promise<void>((r) => setImmediate(r));

let gate: { reached: () => void; open: Promise<void> } | null = null;
/** the next getAll() reads its rows but answers only after go() */
export function hold(): { reached: Promise<void>; go: () => void } {
  let go = () => undefined as void;
  let reached = () => undefined as void;
  const r = new Promise<void>((x) => (reached = x));
  gate = { reached, open: new Promise<void>((x) => (go = x)) };
  return { reached: r, go };
}

interface Req {
  result?: unknown;
  onsuccess?: () => void;
  onerror?: () => void;
}

class Tx {
  oncomplete?: () => void;
  private jobs: (() => Promise<void>)[] = [];
  private source = stores;
  constructor(queue: { last: Promise<void> }, write: boolean) {
    const run = async () => {
      await tick();
      if (!write) this.source = new Map(Array.from(stores, ([name, rows]) => [name, new Map(rows)]));
      while (this.jobs.length) {
        await (this.jobs.shift() as () => Promise<void>)();
        await tick();
      }
      this.oncomplete?.();
    };
    if (write) queue.last = queue.last.then(run);
    else void queue.last.then(run);
  }
  objectStore(name: string) {
    if (!stores.has(name)) stores.set(name, new Map());
    const rows = () => this.source.get(name) || new Map<string, unknown>();
    const ask = (read: () => unknown, held = false): Req => {
      const req: Req = {};
      this.jobs.push(async () => {
        req.result = structuredClone(read());
        if (held && gate) {
          const g = gate;
          gate = null;
          g.reached();
          await g.open;
        }
        req.onsuccess?.();
      });
      return req;
    };
    return {
      get: (id: string) => ask(() => rows().get(id)),
      getAll: () => ask(() => Array.from(rows().values()), true),
      put: (v: unknown, key?: string) => {
        const copy = structuredClone(v);
        return ask(() => void rows().set(key ?? (copy as Row).id, copy));
      },
    };
  }
}

const queue = { last: Promise.resolve() };
const db = { transaction: (_names: unknown, mode?: string) => new Tx(queue, mode === 'readwrite'), objectStoreNames: { contains: () => true }, close: () => undefined };
export const fakeIndexedDB = {
  open: () => {
    const req: Req = {};
    setImmediate(() => ((req.result = db), req.onsuccess?.()));
    return req;
  },
};
