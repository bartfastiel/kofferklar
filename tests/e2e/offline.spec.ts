// Two devices pack the same list without a connection; once they are back, both have everything and so has the server.
import { expect, test, type Page } from '@playwright/test';
import { BASE, cli, signUp } from './helpers.ts';

const cut = (page: Page) => page.route('**/api/**', (r) => r.abort('internetdisconnected'));
const back = async (page: Page) => {
  await page.unroute('**/api/**');
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
};
const add = async (page: Page, entry: string) => {
  await page.getByLabel('Neuer Eintrag').fill(entry);
  await page.keyboard.press('Enter');
};

test('ticks and entries made offline on two devices all arrive, nothing is undone', async ({ browser }) => {
  const a = await signUp(browser, 'Offline A');
  await a.goto(BASE + '/#/liste');
  await add(a, 'Schlafsack');
  await add(a, 'Isomatte');
  await add(a, 'Kocher');
  await a.getByLabel('Name der Liste').fill('Zeltwochenende');
  await a.keyboard.press('Enter');
  await expect.poll(() => cli('trips'), { timeout: 10000 }).toMatch(/0\/3 {2}Zeltwochenende/);
  const url = a.url();

  const b = await signUp(browser, 'Offline B');
  await b.goto(url);
  await expect(b.locator('.line')).toHaveCount(3);

  // both without a connection
  await cut(a);
  await cut(b);
  await a.getByRole('checkbox', { name: 'Schlafsack' }).click();
  await add(a, 'Taschenlampe');
  await b.getByRole('checkbox', { name: 'Isomatte' }).click();
  await b.getByRole('checkbox', { name: 'Kocher' }).click();
  await b.getByRole('checkbox', { name: 'Kocher' }).click(); // unticked again
  await add(b, 'Feuerzeug');
  await expect(a.locator('.line')).toHaveCount(4);
  await expect(b.locator('.line')).toHaveCount(4);
  await a.waitForTimeout(500);
  expect(cli('trips')).toMatch(/0\/3 {2}Zeltwochenende/);

  // back online, one after the other
  await back(b);
  await expect.poll(() => cli('trips'), { timeout: 15000 }).toMatch(/1\/4 {2}Zeltwochenende/);
  await back(a);
  await expect.poll(() => cli('trips'), { timeout: 15000 }).toMatch(/2\/5 {2}Zeltwochenende/);
  // the other device learns about it with its next sync
  await b.evaluate(() => window.dispatchEvent(new Event('online')));
  for (const page of [a, b]) {
    await expect(page.locator('.line')).toHaveCount(5, { timeout: 15000 });
    await expect(page.getByRole('checkbox', { name: 'Schlafsack' })).toBeChecked();
    await expect(page.getByRole('checkbox', { name: 'Isomatte' })).toBeChecked();
    await expect(page.getByRole('checkbox', { name: 'Kocher' })).not.toBeChecked();
  }
  await a.context().close();
  await b.context().close();
});
