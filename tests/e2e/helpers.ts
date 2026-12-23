// Shared helpers of the end-to-end tests: sign-up with a virtual passkey, overflow check, accessibility check (axe).
// Every spec file shares one server and one database (playwright.config.ts): tests create their own trips and never
// assume an empty list, except the first test in app.spec.ts.
import { expect, type Browser, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

export const BASE = 'http://localhost:' + (process.env.E2E_PORT || '4175');
const env = { ...process.env, DATA_DIR: 'test-results/e2e-data-' + (process.env.E2E_PORT || '4175'), ORIGIN: BASE };
export const cli = (...args: string[]): string => execFileSync('node', ['dist-server/cli.mjs', ...args], { env }).toString();
export const shots = 'test-results/shots/';

/** a new person with an invite link and a virtual passkey, signed in on the overview */
export async function signUp(browser: Browser, name: string, colorScheme: 'light' | 'dark' = 'light'): Promise<Page> {
  const viewport = { width: 412, height: 892 };
  const context = await browser.newContext({ viewport, screen: viewport, colorScheme, deviceScaleFactor: 2 });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && !/401/.test(m.text()) && errors.push(m.text()));
  (page as Page & { errors: string[] }).errors = errors;
  const cdp = await context.newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true } });
  const link = cli('invite', '--name', name).split('\n')[0];
  await page.goto(link);
  await expect(page.getByRole('heading', { name: `Hallo ${name}!` })).toBeVisible();
  await page.getByRole('button', { name: 'Passkey einrichten' }).click();
  await page.waitForURL(BASE + '/');
  return page;
}

/** a trip with all the usual suggestions, opened */
export async function newTrip(page: Page, title: string): Promise<void> {
  await page.goto(BASE + '/#/neu');
  await page.getByRole('radio', { name: 'Urlaub' }).click();
  await page.getByRole('button', { name: '3', exact: true }).click();
  while (!(await page.getByLabel('Name der Reise').isVisible())) await page.getByRole('button', { name: 'Weiter' }).click();
  await page.getByLabel('Name der Reise').fill(title);
  await page.getByRole('button', { name: 'Packliste zeigen' }).click();
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
}

export async function noOverflow(page: Page): Promise<void> {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
}

export const errorsOf = (page: Page): string[] => (page as Page & { errors: string[] }).errors;

const axeSource = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

export interface A11yViolation {
  id: string;
  impact: string | null;
  help: string;
  targets: string[];
}

/** WCAG 2.2 A/AA violations on the current page (axe-core, evaluated by the test runner, so the CSP does not block it) */
export async function a11y(page: Page): Promise<A11yViolation[]> {
  if (!(await page.evaluate(() => 'axe' in window))) await page.evaluate(axeSource);
  return page.evaluate(async () => {
    const axe = (window as unknown as { axe: { run: (ctx: Document, opts: unknown) => Promise<{ violations: { id: string; impact: string | null; help: string; nodes: { target: string[] }[] }[] }> } }).axe;
    const r = await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] } });
    return r.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, targets: v.nodes.map((n) => n.target.join(' ')) }));
  });
}
