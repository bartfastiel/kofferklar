// A device that used the previous version, with data of its own, switches to this one: nothing on it is lost.
// Opt-in, needs a build of the previous version (OLD_DIST, e.g. from `git archive origin/main` built with
// tools/build.mjs). Its pages and scripts are served under the same origin, so both versions share the database.
import { expect, test, type Page } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BASE, cli, signUp } from './helpers.ts';

const OLD = process.env.OLD_DIST || '';
const script = (page: Page) => page.evaluate(() => (document.querySelector('script[src*="app-"]') as HTMLScriptElement).src.split('/').pop());
const oldScript = () => (/assets\/(app-[^"]+)/.exec(readFileSync(join(OLD, 'index.html'), 'utf8')) || [])[1];
test.skip(!OLD || !existsSync(join(OLD, 'index.html')), 'OLD_DIST: build of the previous version');

/** the previous version's app (the sign-in page stays the current one) */
async function useOld(page: Page): Promise<void> {
  await page.route(/\/(index\.html)?(\?.*)?(#.*)?$/, (r) =>
    new URL(r.request().url()).pathname === '/' || new URL(r.request().url()).pathname === '/index.html'
      ? r.fulfill({ contentType: 'text/html', body: readFileSync(join(OLD, 'index.html')) })
      : r.continue(),
  );
  await page.route('**/assets/*', (r) => {
    const file = join(OLD, 'assets', new URL(r.request().url()).pathname.split('/').pop() || '');
    return existsSync(file) ? r.fulfill({ contentType: file.endsWith('.css') ? 'text/css' : 'text/javascript', body: readFileSync(file) }) : r.continue();
  });
}

test('a device with unsent changes from the previous version keeps them after the update', async ({ browser }) => {
  const page = await signUp(browser, 'Altgerät');
  await useOld(page);
  await page.goto(BASE + '/#/liste');
  // signing up ended on the overview: only a hash change so far, the page itself loads now
  await page.reload();
  expect(await script(page)).toBe(oldScript());
  await page.getByLabel('Neuer Eintrag').fill('Wanderschuhe');
  await page.keyboard.press('Enter');
  await page.getByLabel('Neuer Eintrag').fill('Regenjacke');
  await page.keyboard.press('Enter');
  await expect(page.locator('.line')).toHaveCount(2);
  await page.getByLabel('Name der Liste').fill('Liste vom Altgerät');
  await page.keyboard.press('Enter');
  await expect.poll(() => cli('trips'), { timeout: 10000 }).toMatch(/0\/2 {2}Liste vom Altgerät/);
  await page.waitForTimeout(1000);

  // offline with the previous version: a tick and a new entry only on this device
  await page.context().setOffline(true);
  await page.getByRole('checkbox', { name: 'Wanderschuhe' }).click();
  await page.getByLabel('Neuer Eintrag').fill('Stirnlampe');
  await page.keyboard.press('Enter');
  await expect(page.locator('.line')).toHaveCount(3);
  await page.waitForTimeout(500);
  expect(cli('trips')).toMatch(/0\/2 {2}Liste vom Altgerät/);

  // the update arrives while the server cannot be reached (the page itself comes from the service worker on the real
  // device, here from the test server): the new version opens with the data of the old one at once
  await page.unrouteAll({ behavior: 'wait' });
  await page.route('**/api/**', (r) => r.abort('internetdisconnected'));
  await page.context().setOffline(false);
  await page.reload();
  expect(await script(page)).not.toBe(oldScript());
  await expect(page.locator('.line')).toHaveCount(3);
  await expect(page.getByText('wird geladen')).toHaveCount(0);
  await expect(page.getByText('noch nicht geladen')).toHaveCount(0);
  await expect(page.getByRole('checkbox', { name: 'Wanderschuhe' })).toBeChecked();

  // back online: what was done offline with the old version reaches the server
  await page.unroute('**/api/**');
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect.poll(() => cli('trips'), { timeout: 15000 }).toMatch(/1\/3 {2}Liste vom Altgerät/);

  // and signing out now clears the device without a warning
  await page.evaluate(() => void (location.hash = '#/einstellungen'));
  await page.getByRole('button', { name: 'Abmelden' }).click();
  await expect(page).toHaveURL(/\/login\//, { timeout: 15000 });
  expect(await page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name))).not.toContain('kofferklar');
  await page.context().close();
});
