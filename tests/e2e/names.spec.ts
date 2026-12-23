// One name, one line: „Etwas fehlt?“ and „Neuer Gegenstand“ with names Kofferklar already knows.
import { expect, test } from '@playwright/test';
import { BASE, errorsOf, newTrip, signUp } from './helpers.ts';

test('a known name never comes twice and keeps what was not chosen', async ({ browser }) => {
  const page = await signUp(browser, 'Namen');
  await newTrip(page, 'Doppelt');
  const list = page.locator('.list');
  const missing = async (name: string, mode: string) => {
    await page.getByRole('link', { name: '+ Etwas fehlt?' }).click();
    await page.getByLabel('Gegenstand').fill(name);
    await page.getByRole('radio', { name: mode }).click();
  };
  const save = () => page.getByRole('button', { name: 'Speichern' });

  // on the list already, taken off for this trip: „nur diesmal“ brings it back instead of adding a second one
  await list.getByRole('button', { name: 'Mehr zu Zahnbürste' }).click();
  await list.getByRole('button', { name: 'Diesmal nicht nötig' }).locator('visible=true').click();
  await missing('zahnbürste', 'Nur diesmal');
  await expect(page.getByText(/steht schon auf dieser Liste, unter „Diesmal nicht nötig“/)).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Unverzichtbar' })).toHaveAttribute('aria-checked', 'true');
  await save().click();
  await expect(list.getByRole('checkbox', { name: /zahnbürste/i })).toHaveCount(1);

  // something new, two fast taps: one entry; learned later, it is still one and stays packed
  await missing('Glücksstein', 'Nur diesmal');
  await save().dblclick();
  await expect(list.getByText('Glücksstein', { exact: true })).toHaveCount(1);
  await list.getByRole('checkbox', { name: /Glücksstein/ }).click();
  await missing('Glücksstein', 'Bei jeder Reise');
  await save().click();
  await expect(list.getByText('Glücksstein', { exact: true })).toHaveCount(1);
  await expect(list.getByRole('checkbox', { name: /Glücksstein/ })).toHaveAttribute('aria-checked', 'true');

  // a new item with a known name is refused and leads to the existing one
  await page.goto(BASE + '/#/ding');
  await page.getByLabel('Gegenstand').fill('GLÜCKSSTEIN');
  await save().click();
  await expect(page.getByText(/„Glücksstein“ gibt es schon/)).toBeVisible();
  await page.getByRole('link', { name: 'Öffnen' }).click();
  await expect(page.getByLabel('Gegenstand')).toHaveValue('Glücksstein');
  expect(errorsOf(page)).toEqual([]);
  await page.context().close();
});
