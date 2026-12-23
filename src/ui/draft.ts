// Unsaved input survives leaving a page, a reload or the app being closed: forms keep a draft on this device
// (localStorage, per app path so previews keep their own), restore it when they open again and drop it once saved or
// discarded. Old drafts expire; signing out removes all of them.
const PREFIX = 'kofferklar.draft.';
const MAX_AGE = 14 * 24 * 3600 * 1000;

const keyOf = (key: string): string => PREFIX + location.pathname + '|' + key;

export function loadDraft<T>(key: string): T | undefined {
  try {
    const raw = localStorage.getItem(keyOf(key));
    if (!raw) return undefined;
    const d = JSON.parse(raw) as { at?: unknown; value?: T } | null;
    if (!d || typeof d.at !== 'number' || Date.now() - d.at > MAX_AGE) {
      localStorage.removeItem(keyOf(key));
      return undefined;
    }
    return d.value;
  } catch {
    return undefined;
  }
}

export function saveDraft(key: string, value: unknown): void {
  try {
    localStorage.setItem(keyOf(key), JSON.stringify({ at: Date.now(), value }));
  } catch {}
}

export function clearDraft(key: string): void {
  try {
    localStorage.removeItem(keyOf(key));
  } catch {}
}

/** every draft of every path (signing out on a shared device) */
export function clearAllDrafts(): void {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k && k.indexOf(PREFIX) === 0) localStorage.removeItem(k);
    }
  } catch {}
}
