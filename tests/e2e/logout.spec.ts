// Signing out removes the data from the device – but never a change the server has not got yet.
import { expect, test, type Page } from '@playwright/test';
import { BASE, cli, signUp } from './helpers.ts';

async function listWith(page: Page, entry: string): Promise<void> {
  await page.goto(BASE + '/#/liste');
  await page.getByLabel('Neuer Eintrag').fill(entry);
  await page.keyboard.press('Enter');
  await expect(page.locator('.line')).toHaveCount(1);
}
const databases = (page: Page) => page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name));
const openSettings = (page: Page) => page.evaluate(() => void (location.hash = '#/einstellungen'));
/** progress of the newest lists as the server sees it */
const trips = () => cli('trips');

test('a change made while a sync is running is sent before the device is cleared', async ({ browser }) => {
  const page = await signUp(browser, 'Eilig');
  await listWith(page, 'Kocher');
  await page.getByLabel('Name der Liste').fill('Eilige Liste');
  await page.keyboard.press('Enter');
  await expect.poll(trips, { timeout: 10000 }).toMatch(/0\/1 {2}Eilige Liste/);
  await page.waitForTimeout(1000);

  // a slow download is under way while the entry is ticked and the person signs out
  await page.route('**/api/records?*', (r) => setTimeout(() => void r.continue().catch(() => undefined), 1500));
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.waitForTimeout(300);
  await page.getByRole('checkbox', { name: 'Kocher' }).click();
  await openSettings(page);
  await page.getByRole('button', { name: 'Abmelden' }).click();
  await expect(page).toHaveURL(/\/login\//, { timeout: 15000 });
  expect(trips()).toMatch(/1\/1 {2}Eilige Liste/);
  expect(await databases(page)).not.toContain('kofferklar');
  await page.context().close();
});

test('what could not be sent stays: the app says so instead of clearing the device', async ({ browser }) => {
  const page = await signUp(browser, 'Funkloch');
  await listWith(page, 'Lampe');
  await expect.poll(trips, { timeout: 10000 }).toMatch(/0\/1 {2}Liste vom/);
  // the server refuses every sync, a tick is still unsent
  await page.route('**/api/records*', (r) => r.fulfill({ status: 500, json: {} }));
  await page.getByRole('checkbox', { name: 'Lampe' }).click();
  await openSettings(page);
  await page.getByRole('button', { name: 'Abmelden' }).click();
  await expect(page.getByText('Nicht alles ist auf dem Server')).toBeVisible();
  expect(page.url()).not.toContain('/login/');

  // signing out anyway: the tick survives on the device and is sent after the next sign-in
  await page.getByRole('button', { name: 'Trotzdem abmelden' }).click();
  await expect(page).toHaveURL(/\/login\//);
  expect(await databases(page)).toContain('kofferklar');
  await page.unroute('**/api/records*');
  await page.getByRole('button', { name: 'Mit Passkey anmelden' }).click();
  await page.waitForURL((u) => u.pathname === '/');
  await expect.poll(trips, { timeout: 10000 }).toMatch(/1\/1 {2}Liste vom/);
  await page.context().close();
});

test('a second window does not keep the data on the device', async ({ browser }) => {
  const page = await signUp(browser, 'Zwei Fenster');
  const second = await page.context().newPage();
  await second.goto(BASE + '/#/dinge');
  await expect(second.locator('.line').first()).toBeVisible();
  await openSettings(page);
  await page.getByRole('button', { name: 'Abmelden' }).click();
  await expect(page).toHaveURL(/\/login\//);
  await page.waitForTimeout(500);
  const left = await page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const r = indexedDB.open('kofferklar');
        r.onsuccess = () => {
          const db = r.result;
          if (!db.objectStoreNames.contains('items')) return resolve(0);
          const all = db.transaction('items').objectStore('items').count();
          all.onsuccess = () => resolve(all.result);
        };
        setTimeout(() => resolve(-1), 3000);
      }),
  );
  expect(left).toBe(0);
  await page.context().close();
});

test('an ended session does not keep the person from signing out', async ({ browser }) => {
  const page = await signUp(browser, 'Abgelaufen');
  await listWith(page, 'Zelt');
  await expect.poll(trips, { timeout: 10000 }).toMatch(/0\/1 {2}Liste vom/);
  await page.waitForTimeout(1000);
  // the session has ended on the server (expired, or removed on another device)
  await page.context().clearCookies();
  await openSettings(page);
  await page.getByRole('button', { name: 'Abmelden' }).click();
  await expect(page).toHaveURL(/\/login\//, { timeout: 15000 });
  await page.context().close();
});
