import { expect, test } from '@playwright/test';
import { a11y, BASE, errorsOf, noOverflow, signUp } from './helpers.ts';

test('the configurator keeps its answers, works by keyboard and leaves no way back into it', async ({ browser }) => {
  const page = await signUp(browser, 'Konfig');
  await page.getByRole('link', { name: 'Packliste über Fragen zusammenstellen' }).click();

  // the question has the focus and says where it is
  await expect(page.getByRole('heading', { name: /Frage 1 von 8/ })).toBeFocused();
  const mine = (await a11y(page)).filter((v) => v.targets.some((t) => /wizard|chip|steps/.test(t)));
  expect(mine).toEqual([]);
  await noOverflow(page);

  // arrow keys move between the chips without choosing; Space chooses and moves on
  await page.getByRole('radio', { name: 'Urlaub' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('radio', { name: 'Dienstreise' })).toBeFocused();
  await expect(page.getByRole('radio', { name: 'Dienstreise' })).toHaveAttribute('aria-checked', 'false');
  await page.keyboard.press('Space');
  await expect(page.getByRole('heading', { name: /Wie viele Nächte/ })).toBeFocused();
  await page.getByRole('button', { name: '3', exact: true }).click();
  await page.getByRole('button', { name: 'Bahn oder Bus' }).click();

  // a reload (or Android closing the app) resumes where it was
  await page.reload();
  await expect(page.getByText('Weiter, wo du aufgehört hast.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Bahn oder Bus' })).toHaveAttribute('aria-pressed', 'true');
  // starting over can be undone, also from another page (which stays as it is)
  await page.getByRole('button', { name: 'Neu beginnen' }).click();
  await page.getByRole('link', { name: 'Zurück' }).click();
  await page.getByRole('button', { name: 'Rückgängig' }).click();
  await expect(page.getByRole('heading', { name: /Wie kommst du hin/ })).toHaveCount(0);
  await page.getByRole('link', { name: 'Packliste über Fragen zusammenstellen' }).click();
  await expect(page.getByRole('button', { name: 'Bahn oder Bus' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Weiter' }).click();
  await page.getByRole('radio', { name: 'Deutschland' }).click();
  await page.getByRole('button', { name: 'Weiter' }).click();
  // a business trip means working
  await expect(page.getByRole('button', { name: /Arbeiten/ })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Weiter' }).click();
  await page.getByRole('radio', { name: 'Hotel' }).click();
  await page.getByRole('button', { name: 'Weiter' }).click();

  // Enter in the name finishes; Back from the list goes to the overview, not into the configurator
  await expect(page.getByLabel('Name der Reise')).toHaveValue('Dienstreise · 3 Nächte');
  await page.getByLabel('Name der Reise').fill('Messe Hannover');
  await page.getByLabel('Name der Reise').press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Messe Hannover' })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('link', { name: 'Packliste über Fragen zusammenstellen' })).toBeVisible();
  await page.getByRole('link', { name: /Messe Hannover/ }).click();

  // changing the answers: Back from the list still goes to the overview
  await page.getByRole('link', { name: 'Angaben ändern' }).click();
  await page.getByRole('button', { name: 'Weiter' }).click();
  await page.getByRole('button', { name: 'Eine Nacht mehr' }).click();
  while (!(await page.getByLabel('Name der Reise').isVisible())) await page.getByRole('button', { name: 'Weiter' }).click();
  await page.getByRole('button', { name: 'Übernehmen' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Messe Hannover' })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('link', { name: 'Packliste über Fragen zusammenstellen' })).toBeVisible();

  // the draft is gone after saving; a holiday after a business trip chosen by mistake is no work; two taps, one trip
  await page.getByRole('link', { name: 'Packliste über Fragen zusammenstellen' }).click();
  await expect(page.getByText('Weiter, wo du aufgehört hast.')).toHaveCount(0);
  await page.getByRole('radio', { name: 'Dienstreise' }).click();
  await page.getByRole('button', { name: 'Zurück', exact: true }).click();
  await page.getByRole('radio', { name: 'Urlaub' }).click();
  for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Weiter' }).click();
  await expect(page.getByRole('button', { name: /Arbeiten/ })).toHaveAttribute('aria-pressed', 'false');
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Weiter' }).click();
  await page.getByLabel('Name der Reise').fill('Doppeltipp');
  await page.getByRole('button', { name: 'Packliste zeigen' }).dblclick();
  await expect(page.getByRole('heading', { level: 1, name: 'Doppeltipp' })).toBeVisible();
  await page.goto(BASE + '/#/');
  await expect(page.getByRole('link', { name: /Doppeltipp/ })).toHaveCount(1);
  expect(errorsOf(page)).toEqual([]);
});
