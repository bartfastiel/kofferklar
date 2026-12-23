// Deleting offers a way back: a list with its entries, and a single entry – also on the server.
import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';

const PORT = process.env.E2E_PORT || '4175';
const BASE = 'http://localhost:' + PORT;
const env = { ...process.env, DATA_DIR: 'test-results/e2e-data-' + PORT, ORIGIN: BASE };
const cli = (...args: string[]) => execFileSync('node', ['dist-server/cli.mjs', ...args], { env }).toString();

test('a deleted list and a deleted item come back', async ({ page, context }) => {
  const cdp = await context.newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true } });
  await page.goto(cli('invite', '--name', 'Undo').split('\n')[0]);
  await page.getByRole('button', { name: 'Passkey einrichten' }).tap();
  await page.waitForURL(BASE + '/');
  const undo = page.locator('#toast').getByRole('button', { name: 'Rückgängig' });

  await page.getByRole('link', { name: '+ Neue Liste' }).tap();
  await expect(page.getByLabel('Neuer Eintrag')).toBeFocused();
  await page.keyboard.type('Angelschein\nKescher\n');
  await expect(page.locator('.line')).toHaveCount(2);
  const url = page.url();
  const id = url.split('/').pop()!;
  await expect.poll(() => cli('trips')).toContain(id);

  await page.getByRole('button', { name: 'Liste löschen' }).tap();
  await page.getByRole('button', { name: 'Wirklich löschen?' }).tap();
  await expect.poll(() => cli('trips')).not.toContain(id);
  await undo.tap();
  await expect.poll(() => cli('trips')).toContain(id);
  await page.goto(url);
  await expect(page.locator('.line')).toHaveCount(2);

  const entry = await page.locator('.line').first().getAttribute('data-item');
  await page.goto(BASE + '/#/ding/' + entry);
  await page.getByRole('button', { name: 'Gegenstand löschen' }).tap();
  await page.getByRole('button', { name: 'Wirklich löschen?' }).tap();
  await undo.tap();
  await page.goto(url);
  await expect(page.locator('.line')).toHaveCount(2);
});
