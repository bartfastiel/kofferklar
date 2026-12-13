// What the sync does to the page on screen: the own change coming back from the server must not rebuild anything, and a
// change made elsewhere must not take away the focus, an open menu or an open section.
import { expect, test, type Page } from '@playwright/test';
import { BASE, errorsOf, signUp } from './helpers.ts';

/** a trip with all the usual suggestions, opened */
async function newTrip(page: Page, title: string): Promise<void> {
  await page.goto(BASE + '/#/neu');
  await page.getByRole('radio', { name: 'Urlaub' }).click();
  await page.getByRole('button', { name: '3', exact: true }).click();
  while (!(await page.getByLabel('Name der Reise').isVisible())) await page.getByRole('button', { name: 'Weiter' }).click();
  await page.getByLabel('Name der Reise').fill(title);
  await page.getByRole('button', { name: 'Packliste zeigen' }).click();
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
}

const mark = (page: Page) => page.evaluate(() => document.querySelectorAll('.line, .top > *').forEach((el) => ((el as HTMLElement & { mine?: boolean }).mine = true)));
/** how many elements on screen have been replaced since mark() */
const replaced = (page: Page) => page.evaluate(() => Array.from(document.querySelectorAll('.line, .top > *')).filter((el) => !(el as HTMLElement & { mine?: boolean }).mine).length);

test('ticking: the own change coming back does not rebuild the list, take the focus or close a menu', async ({ browser }) => {
  const page = await signUp(browser, 'Abhaken');
  await newTrip(page, 'Ruhige Liste');
  // the trip itself is synced before the measuring starts
  await page.waitForTimeout(2500);
  const box = page.getByRole('checkbox', { name: /Zahnbürste/ });
  await mark(page);
  await box.focus();
  await page.keyboard.press('Space');
  await expect(box).toHaveAttribute('aria-checked', 'true');
  await page.waitForTimeout(4000);
  expect(await replaced(page)).toBe(0);
  await expect(box).toBeFocused();

  await page.getByRole('button', { name: 'Mehr zu Zahnbürste' }).click();
  await page.getByRole('checkbox', { name: /Zahnpasta/ }).click();
  await page.waitForTimeout(4000);
  expect(await replaced(page)).toBe(0);
  await expect(page.getByRole('button', { name: 'Mehr zu Zahnbürste' })).toHaveAttribute('aria-expanded', 'true');

  // a regular sync without news leaves the header alone, too
  await page.getByRole('link', { name: 'Einstellungen' }).focus();
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.waitForTimeout(1500);
  await expect(page.getByRole('link', { name: 'Einstellungen' })).toBeFocused();
  expect(errorsOf(page)).toEqual([]);
  await page.context().close();
});

test('a change made elsewhere appears without taking the focus or closing the skipped items', async ({ browser }) => {
  const page = await signUp(browser, 'Küche');
  await newTrip(page, 'Zu zweit');
  const other = await signUp(browser, 'Flur');
  await other.getByRole('link', { name: /Zu zweit/ }).click();

  await page.getByRole('button', { name: 'Mehr zu Zahnpasta' }).click();
  await page.getByRole('button', { name: 'Diesmal nicht nötig' }).locator('visible=true').click();
  await page.getByText('Diesmal nicht nötig (1)').click();
  await expect(page.getByRole('button', { name: 'wieder aufnehmen' })).toBeVisible();
  const box = page.getByRole('checkbox', { name: /Zahnbürste/ });
  await box.focus();
  await page.waitForTimeout(1000);

  await other.getByRole('checkbox', { name: /Socken/ }).click();
  await expect(page.getByRole('checkbox', { name: /Socken/ })).toHaveAttribute('aria-checked', 'true');
  await expect(box).toBeFocused();
  await expect(page.getByRole('button', { name: 'wieder aufnehmen' })).toBeVisible();

  // the search in the collection stays, too
  await page.goto(BASE + '/#/dinge');
  await page.getByRole('searchbox').fill('kaffeefilter');
  await page.getByRole('searchbox').blur();
  await expect(page.getByText('Nichts gefunden.')).toBeVisible();
  await other.goto(BASE + '/#/ding');
  await other.getByLabel('Gegenstand').fill('Kaffeefilter');
  await other.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.locator('.line')).toHaveCount(1);
  await expect(page.getByRole('searchbox')).toHaveValue('kaffeefilter');
  expect(errorsOf(page)).toEqual([]);
  await page.context().close();
  await other.context().close();
});
