// A blank list: one tap, then only typing. Runs on the data app.spec.ts leaves behind, with a person of its own.
import { expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';

const PORT = process.env.E2E_PORT || '4175';
const BASE = 'http://localhost:' + PORT;
const env = { ...process.env, DATA_DIR: 'test-results/e2e-data-' + PORT, ORIGIN: BASE };
const cli = (...args: string[]) => execFileSync('node', ['dist-server/cli.mjs', ...args], { env }).toString();
const shots = 'test-results/shots/';
const names = (page: Page) => page.locator('.lines .name').allTextContents();

test('one tap, type, Enter, type on', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 412, height: 892 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const cdp = await context.newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true } });
  await page.goto(cli('invite', '--name', 'Liste').split('\n')[0]);
  await page.getByRole('button', { name: 'Passkey einrichten' }).tap();
  await page.waitForURL(BASE + '/');
  const ids = () => cli('trips').split('\n').map((l) => l.split(' ')[0]);
  const before = ids();

  // opened by mistake: nothing is left behind
  await page.getByRole('link', { name: '+ Neue Liste' }).tap();
  const entry = page.getByLabel('Neuer Eintrag');
  await expect(entry).toBeFocused();
  await page.screenshot({ path: shots + 'list-empty.png' });
  await page.getByRole('link', { name: 'Zurück' }).tap();
  await expect(page.getByRole('link', { name: /Liste vom/ })).toHaveCount(0);
  await page.screenshot({ path: shots + 'list-home.png' });

  // one tap, then the keyboard only – no waiting between the entries
  await page.getByRole('link', { name: '+ Neue Liste' }).tap();
  await expect(entry).toBeFocused();
  await page.keyboard.type('Geschenk\nLadekabel\nKuchenform\n');
  await expect(page.locator('.line')).toHaveCount(3);
  expect(await names(page)).toEqual(['Kuchenform', 'Ladekabel', 'Geschenk']);
  await expect(entry).toBeFocused();
  await expect(page).toHaveURL(/#\/r\//);

  // the + button keeps the focus (and the keyboard), a duplicate is named, not added
  await page.keyboard.type('Wein');
  await page.getByRole('button', { name: 'Hinzufügen' }).tap();
  await expect(page.locator('.line')).toHaveCount(4);
  await expect(entry).toBeFocused();
  await page.keyboard.type('wein\n');
  await expect(page.getByText('„wein“ steht schon drauf.')).toBeVisible();
  await expect(page.locator('.line')).toHaveCount(4);

  // a pasted note: one entry per line
  await page.evaluate(() => {
    const d = new DataTransfer();
    d.setData('text', '- Hausschuhe\n- Spiel\n\n2. Regenschirm');
    document.activeElement!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true }));
  });
  await expect(page.locator('.line')).toHaveCount(7);
  expect((await names(page)).slice(0, 3)).toEqual(['Regenschirm', 'Spiel', 'Hausschuhe']);
  // what is left of the screen above the keyboard
  await page.setViewportSize({ width: 412, height: 520 });
  await page.screenshot({ path: shots + 'list-typing.png' });
  await page.setViewportSize({ width: 412, height: 892 });

  // a sync does not take away a word being typed
  await page.keyboard.type('Halb');
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.waitForTimeout(2500);
  await expect(entry).toHaveValue('Halb');
  await expect(entry).toBeFocused();

  // leaving with a word still in the field keeps it
  await page.getByRole('link', { name: 'Zurück' }).tap();
  const card = page.getByRole('link', { name: /Liste vom/ });
  await expect(card).toContainText('0 von 8 eingepackt');
  await card.tap();
  await expect(entry).not.toBeFocused();

  // the name: tap, overwrite, Enter
  await page.getByLabel('Name der Liste').tap();
  await page.waitForTimeout(100);
  await page.keyboard.type('Bruder\n');
  await expect.poll(() => cli('trips'), { timeout: 10000 }).toMatch(/0\/8 {2}Bruder/);

  // fix a typo and remove, with undo
  await page.getByRole('button', { name: 'Ändern: Halb' }).tap();
  await page.screenshot({ path: shots + 'list-edit.png' });
  await page.getByLabel('Eintrag ändern').locator('visible=true').fill('Halbschuhe');
  await page.keyboard.press('Enter');
  expect((await names(page))[0]).toBe('Halbschuhe');
  await page.getByRole('button', { name: 'Ändern: Spiel' }).tap();
  await page.getByRole('button', { name: 'Entfernen' }).locator('visible=true').tap();
  await expect(page.locator('.line')).toHaveCount(7);
  await page.getByRole('button', { name: 'Rückgängig' }).tap();
  await expect(page.locator('.line')).toHaveCount(8);

  // pack
  await page.getByRole('checkbox', { name: 'Wein' }).tap();
  await page.getByRole('checkbox', { name: 'Geschenk' }).tap();
  await expect(page.getByText('2 von 8 eingepackt')).toBeVisible();
  await page.screenshot({ path: shots + 'list-packing.png' });
  await page.getByLabel('Eingepacktes ausblenden').check();
  await expect(page.locator('.line')).toHaveCount(6);
  await page.getByLabel('Eingepacktes ausblenden').uncheck();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(412);

  // all of it survives a reload; the entries stay out of the collection of items
  await page.reload();
  await expect(page.locator('.line')).toHaveCount(8);
  await expect(page.locator('.line.checked')).toHaveCount(2);
  await expect(page.getByLabel('Name der Liste')).toHaveValue('Bruder');
  expect(await names(page)).toContain('Halbschuhe');
  expect(cli('items')).not.toContain('Halbschuhe');

  // the same list at a desk: opened with one click, the field is ready; entries from here reach the phone while its
  // field has the focus
  const desk = await browser.newContext({ viewport: { width: 1280, height: 800 }, hasTouch: false, isMobile: false, storageState: await context.storageState() });
  const pc = await desk.newPage();
  await pc.goto(BASE + '/#/');
  await pc.getByRole('link', { name: /Bruder/ }).click();
  await expect(pc.getByLabel('Neuer Eintrag')).toBeFocused();
  await pc.keyboard.type('Vom PC\n');
  await expect(pc.locator('.line')).toHaveCount(9);
  await pc.screenshot({ path: shots + 'list-desktop.png' });
  await expect.poll(() => cli('trips'), { timeout: 10000 }).toMatch(/2\/9 {2}Bruder/);
  await desk.close();
  await entry.tap();
  await page.keyboard.type('Hal');
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.locator('.line')).toHaveCount(9);
  await expect(entry).toBeFocused();
  await expect(entry).toHaveValue('Hal');
  await entry.fill('');

  // finish, reopen, delete
  await page.getByRole('button', { name: 'Liste abschließen' }).tap();
  await page.getByText(/Abgeschlossen \(/).tap();
  await page.getByRole('link', { name: /Bruder/ }).tap();
  await page.getByRole('button', { name: 'Liste wieder öffnen' }).tap();
  await expect(page.getByRole('button', { name: 'Liste abschließen' })).toBeVisible();
  await page.getByRole('button', { name: 'Liste löschen' }).tap();
  await page.getByRole('button', { name: 'Wirklich löschen?' }).tap();
  await expect(page.getByRole('link', { name: /Bruder/ })).toHaveCount(0);
  await expect.poll(ids, { timeout: 10000 }).toEqual(before);
  expect(errors).toEqual([]);
  await context.close();
});

test('standard sets by button; the app opens with the last list', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 412, height: 892 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const cdp = await context.newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true } });
  await page.goto(cli('invite', '--name', 'Sets').split('\n')[0]);
  await page.getByRole('button', { name: 'Passkey einrichten' }).tap();
  await page.waitForURL(BASE + '/');
  // a first sync, so the collection is there
  await expect(page.getByRole('link', { name: /Alle Gegenstände \(1\d\d\)/ })).toBeVisible();
  await page.getByRole('link', { name: '+ Neue Liste' }).tap();
  const row = (name: string) => page.locator('.line').filter({ has: page.getByText(name, { exact: true }) });

  // on a list without any entry: two quick taps on the stepper both count
  await page.getByRole('button', { name: '+ Standardsets' }).tap();
  const more = page.getByRole('button', { name: 'Eine Nacht mehr' });
  await more.tap();
  await more.tap();
  await expect(page.locator('.nights-value')).toHaveText('2 Nächte');
  await page.getByRole('button', { name: 'Angeln', exact: true }).tap();
  await expect(page.getByRole('button', { name: 'Deutschland' })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(412);
  await page.screenshot({ path: shots + 'sets.png', fullPage: true });
  await page.getByRole('button', { name: /^Fertig · \d+ Einträge/ }).tap();
  await expect(row('Zahnbürste')).toBeVisible();
  await expect(row('Socken').locator('.qty')).toHaveText(' × 4');
  await expect(row('Sturmfeuerzeug')).toBeVisible();
  // the things for every trip only with their own set
  await expect(row('Personalausweis')).toHaveCount(0);

  // sets combine, and can be taken off again
  await page.getByRole('button', { name: /^Standardsets: 2 Nächte, Angeln/ }).tap();
  await page.getByRole('button', { name: /Grundausstattung/ }).tap();
  await page.getByRole('button', { name: 'Flugzeug' }).tap();
  await page.getByRole('button', { name: /^Fertig/ }).tap();
  await expect(row('Personalausweis')).toBeVisible();
  await expect(row('Sturmfeuerzeug')).toHaveCount(0);
  await expect(row('Feuerzeug')).toBeVisible();

  // typed entries on top; what a set brought along is not added twice
  const entry = page.getByLabel('Neuer Eintrag');
  await entry.tap();
  await page.keyboard.type('Echolot\nzahnbürste\n');
  await expect(page.getByText('„zahnbürste“ steht schon drauf.')).toBeVisible();
  expect((await names(page))[0]).toBe('Echolot');
  await page.screenshot({ path: shots + 'sets-list.png' });

  // take one off; typing it brings it back
  await page.getByRole('button', { name: 'Ändern: Wathose' }).tap();
  await page.getByRole('button', { name: 'Entfernen' }).locator('visible=true').tap();
  await expect(row('Wathose')).toHaveCount(0);
  await entry.fill('Wathose');
  await page.keyboard.press('Enter');
  await expect(row('Wathose')).toHaveCount(1);

  // remember a typed entry for the set „Angeln“; it stays on this list, once
  await page.getByRole('button', { name: 'Ändern: Echolot' }).tap();
  await page.screenshot({ path: shots + 'sets-row.png' });
  await page.getByRole('link', { name: 'Für Sets merken' }).locator('visible=true').tap();
  await page.getByRole('button', { name: 'Künftig auch bei anderen Reisen' }).tap();
  await page.getByText('+ Bedingung hinzufügen').tap();
  await page.locator('.when > details').first().getByRole('button', { name: 'Angeln', exact: true }).tap();
  await page.getByRole('button', { name: 'Hinzufügen' }).tap();
  await page.getByRole('button', { name: 'Speichern' }).tap();
  await expect(row('Echolot')).toHaveCount(1);
  await expect.poll(() => cli('items'), { timeout: 10000 }).toContain('Echolot | 2 | angeln');
  await page.getByLabel('Name der Liste').fill('Angeltour');
  await page.keyboard.press('Enter');

  await expect.poll(() => cli('trips'), { timeout: 10000 }).toContain('Angeltour');

  // opening the app: the last list, and the overview one step back
  await page.goto('about:blank');
  await page.goto(BASE + '/');
  await expect(page.getByLabel('Name der Liste')).toHaveValue('Angeltour');
  await page.getByRole('link', { name: 'Zurück' }).tap();
  await expect(page.getByRole('link', { name: '+ Neue Liste' })).toBeVisible();
  await page.screenshot({ path: shots + 'sets-home.png' });

  // a deleted or finished list does not open again
  await page.getByRole('link', { name: /Angeltour/ }).tap();
  await page.getByRole('button', { name: 'Liste löschen' }).tap();
  await page.getByRole('button', { name: 'Wirklich löschen?' }).tap();
  await expect(page.getByRole('link', { name: '+ Neue Liste' })).toBeVisible();
  await page.goto('about:blank');
  await page.goto(BASE + '/');
  await expect(page.getByRole('link', { name: '+ Neue Liste' })).toBeVisible();
  expect(errors).toEqual([]);
  await context.close();
});
