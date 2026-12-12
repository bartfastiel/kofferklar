// Push to the owner's phone through an ntfy server – only what matters while the app is closed: someone else put
// something new on a list. Collected and sent once, quietly. Ticks are not worth a message. Off without NTFY_URL.
export interface PushConfig {
  url: string;
  token: string;
  topic: string;
  /** send after this long without further entries, at the latest after five times as long (ms) */
  quiet?: number;
}

export function pushFromEnv(env: Record<string, string | undefined>): PushConfig | undefined {
  return env.NTFY_URL && env.NTFY_TOKEN ? { url: env.NTFY_URL, token: env.NTFY_TOKEN, topic: env.NTFY_TOPIC || 'kofferklar' } : undefined;
}

export interface Addition {
  who: string;
  /** name and id of the list; empty for things that were added to the collection */
  list: string;
  trip: string;
  names: string[];
}

export function createPush(cfg: PushConfig, appUrl: string, wanted: () => boolean) {
  const quiet = cfg.quiet || 60000;
  const waiting = new Map<string, Addition & { since: number; timer: ReturnType<typeof setTimeout> }>();

  async function send(a: Addition): Promise<void> {
    const more = a.names.length - 6;
    const body = {
      topic: cfg.topic,
      title: a.list ? `${a.who}: neu in „${a.list}“` : `${a.who}: neue Gegenstände`,
      message: a.names.slice(0, 6).join(', ') + (more > 0 ? ` und ${more} weitere` : ''),
      priority: 2,
      click: appUrl + '/#/' + (a.trip ? 'r/' + encodeURIComponent(a.trip) : ''),
    };
    try {
      const res = await fetch(cfg.url, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + cfg.token, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(10000),
        redirect: 'error',
      });
      if (!res.ok) console.error('ntfy: HTTP ' + res.status);
    } catch (err) {
      console.error('ntfy: ' + (err as Error).message);
    }
  }

  return {
    added(a: Addition): void {
      const key = a.who + '\n' + a.trip;
      const old = waiting.get(key);
      if (old) clearTimeout(old.timer);
      const since = old ? old.since : Date.now();
      const timer = setTimeout(
        () => {
          const w = waiting.get(key);
          waiting.delete(key);
          // opened the app in the meantime: seen already
          if (w && wanted()) void send(w);
        },
        Math.max(0, Math.min(quiet, since + 5 * quiet - Date.now())),
      );
      timer.unref();
      waiting.set(key, { ...a, names: (old ? old.names : []).concat(a.names), since, timer });
    },
  };
}
