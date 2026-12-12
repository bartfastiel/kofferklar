// Optional sign-on through a portal (authorization code with PKCE). No dependencies; copied unchanged into each app.
//
// The browser goes app → portal → app and only carries a one-time code; the person behind it is fetched server to
// server. State and verifier stay in a short-lived HttpOnly cookie of this app, so a code is useless anywhere else.
// Without this configuration the app works exactly as before.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export interface PortalConfig {
  /** public address of the portal */
  url: string;
  /** token endpoint inside the container network */
  tokenUrl: string;
  /** id of this app in the portal */
  clientId: string;
}

export interface PortalPerson {
  sub: string;
  name: string;
}

export const FLOW_COOKIE = '__Host-sso';
/** sessions that come from the portal end after 12 hours; the next click there signs in again */
export const PORTAL_SESSION_TTL = 12 * 3600 * 1000;

export const clearFlowCookie = `${FLOW_COOKIE}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`;

/** PORTAL_URL, PORTAL_TOKEN_URL and PORTAL_CLIENT_ID; if one is missing, the app has no portal */
export function portalFromEnv(env: Record<string, string | undefined>): PortalConfig | undefined {
  const { PORTAL_URL: url, PORTAL_TOKEN_URL: tokenUrl, PORTAL_CLIENT_ID: clientId } = env;
  return url && tokenUrl && clientId ? { url, tokenUrl, clientId } : undefined;
}

/** first step: where to send the browser, and the cookie to set on the way */
export function beginSignOn(cfg: PortalConfig): { location: string; cookie: string } {
  const state = randomBytes(32).toString('base64url');
  const verifier = randomBytes(32).toString('base64url');
  const q = new URLSearchParams({ client_id: cfg.clientId, state, code_challenge: createHash('sha256').update(verifier).digest('base64url') });
  return { location: `${cfg.url}/authorize?${q}`, cookie: `${FLOW_COOKIE}=${state}.${verifier}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=600` };
}

/** second step: checks the state and exchanges the code; throws if anything does not fit */
export async function finishSignOn(cfg: PortalConfig, flowCookie: string | undefined, params: URLSearchParams): Promise<PortalPerson> {
  const [state, verifier] = String(flowCookie || '').split('.');
  const got = Buffer.from(params.get('state') || '');
  const want = Buffer.from(state || '');
  if (!verifier || got.length !== want.length || !timingSafeEqual(got, want)) throw new Error('state');
  const res = await fetch(cfg.tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: cfg.clientId, code: params.get('code') || '', code_verifier: verifier }),
    signal: AbortSignal.timeout(5000),
    redirect: 'error',
  });
  if (!res.ok) throw new Error('token ' + res.status);
  const p = (await res.json()) as Partial<PortalPerson>;
  if (typeof p.sub !== 'string' || !p.sub || typeof p.name !== 'string') throw new Error('token format');
  return { sub: p.sub, name: p.name };
}
