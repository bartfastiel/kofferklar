import { expect, test } from '@playwright/test';
import { BASE, signUp } from './helpers.ts';

test('a new device waits for the first sync: no empty list, an import adds no duplicates', async ({ browser }) => {
  const first = await signUp(browser, 'Neugerät');
  const { cookies } = await first.context().storageState();
  await first.context().close();

  // the same person on a new device: a valid session, an empty local database; the first download is slow
  const viewport = { width: 412, height: 892 };
  const context = await browser.newContext({ viewport, screen: viewport, storageState: { cookies, origins: [] } });
  await context.route(
    (url) => url.pathname === '/api/records' && url.searchParams.get('since') === '0',
    async (route) => {
      await new Promise((r) => setTimeout(r, 1500));
      await route.continue();
    },
  );
  // records whether the overview ever claimed there were no items
  await context.addInitScript(() => {
    const w = window as unknown as { emptyShown: boolean };
    w.emptyShown = false;
    new MutationObserver(() => {
      if (/Alle Gegenstände \(0\)/.test(document.body ? document.body.textContent || '' : '')) w.emptyShown = true;
    }).observe(document, { subtree: true, childList: true, characterData: true });
  });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));

  // importing right away compares with the whole list, not with the still empty device
  await page.goto(BASE + '/#/einstellungen');
  await page.locator('textarea').fill('# Bad & Hygiene\nZahnbürste | 1 | nacht');
  await page.getByRole('button', { name: 'Übernehmen' }).click();
  await expect(page.getByText('0 neu, 1 schon vorhanden.')).toBeVisible();

  await page.goto(BASE + '/#/');
  await expect(page.getByRole('link', { name: /^Alle Gegenstände \([1-9]\d*\)$/ })).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { emptyShown: boolean }).emptyShown)).toBe(false);
  expect(errors).toEqual([]);
  await context.close();
});

test('a new device without a working sync says so and imports nothing', async ({ browser }) => {
  const first = await signUp(browser, 'Ohne Abgleich');
  const { cookies } = await first.context().storageState();
  await first.context().close();
  const context = await browser.newContext({ viewport: { width: 412, height: 892 }, storageState: { cookies, origins: [] } });
  await context.route('**/api/records*', (r) => r.fulfill({ status: 500, json: {} }));
  const page = await context.newPage();
  await page.goto(BASE + '/#/einstellungen');
  await expect(page.getByText('Deine Packliste ist noch nicht geladen.')).toBeVisible();
  await page.locator('textarea').fill('Zahnbürste | 1 | nacht');
  await page.getByRole('button', { name: 'Übernehmen' }).click();
  await expect(page.getByText(/noch nicht vom Server geladen/)).toBeVisible();
  await context.unroute('**/api/records*');
  await page.getByRole('button', { name: 'Übernehmen' }).click();
  await expect(page.getByText('0 neu, 1 schon vorhanden.')).toBeVisible();
  await expect(page.getByText('Deine Packliste ist noch nicht geladen.')).toHaveCount(0);
  await context.close();
});
