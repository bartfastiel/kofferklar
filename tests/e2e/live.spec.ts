// Two people, one list: see each other, see changes at once, lose nothing – also when one of them was offline.
import { expect, test, type Browser, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';

const PORT = process.env.E2E_PORT || '4175';
const BASE = 'http://localhost:' + PORT;
const env = { ...process.env, DATA_DIR: 'test-results/e2e-data-' + PORT, ORIGIN: BASE };
const cli = (...args: string[]) => execFileSync('node', ['dist-server/cli.mjs', ...args], { env }).toString();
const shots = 'test-results/shots/';

async function join(browser: Browser, link: string): Promise<Page> {
  const context = await browser.newContext({ viewport: { width: 412, height: 892 }, deviceScaleFactor: 2 });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true } });
  await page.goto(link);
  await page.getByRole('button', { name: 'Passkey einrichten' }).click();
  await page.waitForURL(BASE + '/');
  return page;
}

test('packing together', async ({ browser }) => {
  const me = await join(browser, cli('invite', '--name', 'Daniel Live').split('\n')[0]);
  // invite someone from the settings
  await me.goto(BASE + '/#/einstellungen');
  await me.getByLabel('Name der Person').fill('Anna Beispiel');
  await me.getByRole('button', { name: 'Anlegen' }).click();
  await me.getByRole('button', { name: 'Einladen' }).click();
  const link = await me.getByLabel('Einladungslink').inputValue();
  await me.screenshot({ path: shots + 'live-invite.png', fullPage: true });
  const anna = await join(browser, link);

  // a list with two entries
  await me.goto(BASE + '/#/liste');
  await me.getByLabel('Neuer Eintrag').fill('Geschenk');
  await me.keyboard.press('Enter');
  await me.keyboard.type('Wein\n');
  await me.getByLabel('Name der Liste').fill('Zum Bruder');
  await me.keyboard.press('Enter');

  // it appears on Anna's overview without reloading, and that I am in it
  const card = anna.getByRole('link', { name: /Zum Bruder/ });
  await expect(card).toContainText('Daniel Live ist gerade hier', { timeout: 3000 });
  await anna.screenshot({ path: shots + 'live-home.png' });
  await card.click();
  await expect(me.getByRole('button', { name: 'Anna Beispiel ist gerade auch in dieser Liste' })).toBeVisible();
  await me.screenshot({ path: shots + 'live-list.png' });

  // ticks and entries arrive at once, while I am typing
  await me.getByLabel('Neuer Eintrag').pressSequentially('Halb');
  const started = Date.now();
  await anna.getByRole('checkbox', { name: 'Wein' }).click();
  await expect(me.getByRole('checkbox', { name: 'Wein' })).toHaveAttribute('aria-checked', 'true');
  console.log(`tick visible after ${Date.now() - started} ms`);
  await expect(me.getByLabel('Neuer Eintrag')).toHaveValue('Halb');
  await expect(me.getByLabel('Neuer Eintrag')).toBeFocused();
  await me.getByLabel('Neuer Eintrag').fill('');
  await anna.getByLabel('Neuer Eintrag').fill('Hausschuhe');
  await anna.keyboard.press('Enter');
  await expect(me.locator('.line.fresh', { hasText: 'Hausschuhe' })).toBeVisible();

  // both tick different lines while one is offline: both ticks survive, and so does a new name
  await anna.context().setOffline(true);
  await anna.getByRole('checkbox', { name: 'Hausschuhe' }).click();
  await anna.getByRole('checkbox', { name: 'Wein' }).click();
  await me.getByRole('checkbox', { name: 'Geschenk' }).click();
  await me.getByLabel('Name der Liste').fill('Bruder und Mama');
  await me.keyboard.press('Enter');
  await me.waitForTimeout(600);
  await anna.context().setOffline(false);
  for (const p of [me, anna]) {
    await expect(p.getByRole('checkbox', { name: 'Hausschuhe' })).toHaveAttribute('aria-checked', 'true', { timeout: 15000 });
    await expect(p.getByRole('checkbox', { name: 'Geschenk' })).toHaveAttribute('aria-checked', 'true');
    await expect(p.getByRole('checkbox', { name: 'Wein' })).toHaveAttribute('aria-checked', 'false');
    await expect(p.getByLabel('Name der Liste')).toHaveValue('Bruder und Mama');
  }

  // leaving is visible, too; removing ends access at once
  await anna.goto(BASE + '/#/');
  await expect(me.getByRole('button', { name: 'Anna Beispiel ist gerade in der App' })).toBeVisible();
  await me.goto(BASE + '/#/einstellungen');
  const row = me.locator('.person-row').filter({ hasText: 'Anna Beispiel' });
  await expect(row).toContainText('hat Zugang');
  await row.locator('summary').click();
  await row.getByRole('button', { name: 'Zugang entfernen' }).click();
  await row.getByRole('button', { name: 'Wirklich entfernen?' }).click();
  await expect(anna).toHaveURL(/\/login\//, { timeout: 5000 });
  await expect(me.getByRole('button', { name: /^Anna Beispiel/ })).toHaveCount(0);
  await me.context().close();
});
