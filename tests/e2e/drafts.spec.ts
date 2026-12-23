// What was typed into a form survives a reload; the people settings lead back to the list they were opened from.
import { expect, test } from '@playwright/test';
import { BASE, errorsOf, noOverflow, signUp } from './helpers.ts';

test('a half-filled item is still there after a reload, and can be discarded', async ({ browser }) => {
  const page = await signUp(browser, 'Entwurf');
  await page.goto(BASE + '/#/ding');
  const name = page.getByRole('textbox', { name: 'Gegenstand' }).or(page.getByRole('combobox', { name: 'Gegenstand' })).first();
  await name.fill('Stirnlampe groß');
  await page.reload();
  await expect(page.getByText('Entwurf wiederhergestellt')).toBeVisible();
  await expect(name).toHaveValue('Stirnlampe groß');
  await noOverflow(page);
  await page.getByRole('button', { name: 'Verwerfen' }).click();
  await expect(name).toHaveValue('');
  expect(errorsOf(page)).toEqual([]);
});

test('from a list to the people settings and back', async ({ browser }) => {
  const page = await signUp(browser, 'Rückweg');
  await page.goto(BASE + '/#/liste');
  await page.getByLabel('Neuer Eintrag').fill('Kescher');
  await page.keyboard.press('Enter');
  await expect(page.locator('.line')).toHaveCount(1);
  const list = page.url();
  const id = list.split('/').pop();
  await page.goto(BASE + '/#/einstellungen?trip=' + id);
  await expect(page).toHaveTitle('Einstellungen – Kofferklar');
  await page.getByRole('link', { name: 'Zurück' }).click();
  await expect(page).toHaveURL(list);
  expect(errorsOf(page)).toEqual([]);
});
