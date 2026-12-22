// A family packs: people with and without access, shared things and everyone's own, one of them invited later.
import { expect, test, type Browser, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';

const PORT = process.env.E2E_PORT || '4175';
const BASE = 'http://localhost:' + PORT;
const env = { ...process.env, DATA_DIR: 'test-results/e2e-data-' + PORT, ORIGIN: BASE };
const cli = (...args: string[]) => execFileSync('node', ['dist-server/cli.mjs', ...args], { env }).toString();
const shots = 'test-results/shots/';

async function join(browser: Browser, link: string, errors: string[]): Promise<Page> {
  const context = await browser.newContext({ viewport: { width: 412, height: 892 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  const cdp = await context.newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true } });
  await page.goto(link);
  await page.getByRole('button', { name: 'Passkey einrichten' }).tap();
  await page.waitForURL(BASE + '/');
  return page;
}

test('packing for the family', async ({ browser }) => {
  const errors: string[] = [];
  const page = await join(browser, cli('invite', '--name', 'Papa').split('\n')[0], errors);
  await expect(page.getByRole('link', { name: /Alle Gegenstände \(1\d\d\)/ })).toBeVisible();
  const section = (name: string, p = page) => p.locator('details.person').filter({ has: p.locator('summary .name', { hasText: new RegExp('^' + name + '$') }) });
  const line = (name: string, who: string, p = page) => section(who, p).locator('.line').filter({ has: p.getByText(name, { exact: true }) });
  const shared = (name: string, p = page) => p.locator('.list > .lines > .line').filter({ has: p.getByText(name, { exact: true }) });
  const wide = () => page.evaluate(() => document.documentElement.scrollWidth);

  // a list as before, with a tick on something that will be everyone's own
  await page.getByRole('link', { name: '+ Neue Liste' }).tap();
  await page.getByRole('button', { name: '+ Standardsets' }).tap();
  await page.getByRole('button', { name: 'Eine Nacht mehr' }).tap();
  await page.getByRole('button', { name: /^Kinder/ }).tap();
  await page.getByRole('button', { name: /^Fertig/ }).tap();
  await shared('Zahnbürste').getByRole('checkbox').tap();
  await shared('Zahnpasta').getByRole('checkbox').tap();
  await expect(shared('Kleidung für die Kinder')).toBeVisible();

  // people: new ones on the spot
  await page.getByRole('button', { name: '+ Personen' }).tap();
  await page.getByRole('button', { name: 'Papa', exact: true }).tap();
  for (const [name, kid] of [['Mama', false], ['Samuel', true], ['Jonathan', true]] as const) {
    await page.getByLabel('Name der Person').fill(name);
    await page.getByLabel('Kind', { exact: true }).setChecked(kid);
    await page.getByRole('button', { name: 'Anlegen' }).tap();
    await expect(page.getByRole('button', { name, exact: true })).toHaveAttribute('aria-pressed', 'true');
  }
  expect(await wide()).toBeLessThanOrEqual(412);
  await page.screenshot({ path: shots + 'people-picker.png', fullPage: true });
  await page.getByRole('button', { name: 'Fertig' }).tap();

  // whose toothbrush was that?
  await expect(page.getByText('„Zahnbürste“ war schon abgehakt.')).toBeVisible();
  await page.screenshot({ path: shots + 'people-ask.png' });
  await page.getByRole('button', { name: 'Nur Papa' }).tap();
  await expect(page.getByRole('group', { name: 'Schon abgehakt' })).toHaveCount(0);
  await expect(line('Zahnbürste', 'Papa')).toHaveClass(/checked/);
  await expect(shared('Zahnpasta')).toHaveClass(/checked/);
  await expect(shared('Zahnbürste')).toHaveCount(0);
  await expect(shared('Kleidung für die Kinder')).toHaveCount(0);

  // own section open, the others folded away with their progress
  await expect(section('Papa')).toHaveAttribute('open', '');
  await expect(section('Samuel')).not.toHaveAttribute('open', '');
  await expect(section('Samuel').locator('.count')).toHaveText(/^0\/\d+$/);
  expect(await wide()).toBeLessThanOrEqual(412);
  await page.screenshot({ path: shots + 'people-list.png', fullPage: true });
  await section('Samuel').locator('summary').tap();
  await line('Zahnbürste', 'Samuel').getByRole('checkbox').tap();
  await expect(section('Samuel').locator('.count')).toHaveText(/^1\/\d+$/);
  await expect(line('Gürtel', 'Samuel')).toHaveCount(0);

  // typed for one person, then for everyone together
  await page.getByRole('radio', { name: 'Samuel' }).tap();
  await expect(page.getByLabel('Neuer Eintrag')).toBeFocused();
  await page.keyboard.type('Kuscheltier\n');
  await expect(line('Kuscheltier', 'Samuel')).toBeVisible();
  await page.getByRole('radio', { name: 'Gemeinsam' }).tap();
  await page.keyboard.type('Geschenke\n');
  await expect(shared('Geschenke')).toBeVisible();

  // the menu: who has it, everyone has it, and back
  await page.getByRole('button', { name: 'Ändern: Zahnbürste für Samuel' }).tap();
  await expect(page.getByText('Eingepackt: Papa, Samuel. Fehlt noch: Mama, Jonathan')).toBeVisible();
  expect(await wide()).toBeLessThanOrEqual(412);
  await page.screenshot({ path: shots + 'people-row.png' });
  await page.getByRole('button', { name: 'Für alle abhaken' }).tap();
  await expect(line('Zahnbürste', 'Mama')).toHaveClass(/checked/);
  await page.getByRole('button', { name: 'Rückgängig' }).tap();
  await expect(line('Zahnbürste', 'Mama')).not.toHaveClass(/checked/);
  await expect(line('Zahnbürste', 'Samuel')).toHaveClass(/checked/);

  // Samuel does without a scarf-like thing, the others do not
  await page.getByRole('button', { name: 'Ändern: Hausschuhe für Samuel' }).tap();
  await line('Hausschuhe', 'Samuel').getByRole('button', { name: 'Entfernen' }).tap();
  await expect(line('Hausschuhe', 'Samuel')).toHaveCount(0);
  await expect(line('Hausschuhe', 'Jonathan')).toHaveCount(1);

  // the razor is Papa's, from now on
  await page.getByRole('button', { name: 'Ändern: Rasierer', exact: true }).tap();
  await shared('Rasierer').getByRole('button', { name: 'Papa' }).tap();
  await shared('Rasierer').getByRole('button', { name: 'Übernehmen' }).tap();
  await expect(line('Rasierer', 'Papa')).toHaveCount(1);
  await expect(shared('Rasierer')).toHaveCount(0);

  // what is open stays open after a reload
  await page.reload();
  await expect(section('Samuel')).toHaveAttribute('open', '');
  await expect(section('Mama')).not.toHaveAttribute('open', '');
  await expect(line('Kuscheltier', 'Samuel')).toHaveCount(1);

  // Samuel is invited now; what was packed for him is his
  await page.getByLabel('Name der Liste').fill('Weihnachten');
  await page.keyboard.press('Enter');
  await page.goto(BASE + '/#/einstellungen');
  const row = page.locator('.person-row').filter({ hasText: 'Samuel' });
  await expect(row).toContainText('Kind · ohne Zugang');
  await row.locator('summary').tap();
  await row.getByRole('button', { name: 'Einladen' }).tap();
  const link = await row.getByLabel('Einladungslink').inputValue();
  expect(await wide()).toBeLessThanOrEqual(412);
  await page.screenshot({ path: shots + 'people-settings.png', fullPage: true });
  const sam = await join(browser, link, errors);
  await sam.getByRole('link', { name: /Weihnachten/ }).tap();
  await expect(section('Samuel', sam)).toHaveAttribute('open', '');
  await expect(section('Papa', sam)).not.toHaveAttribute('open', '');
  await expect(line('Zahnbürste', 'Samuel', sam)).toHaveClass(/checked/);
  await line('Kuscheltier', 'Samuel', sam).getByRole('checkbox').tap();
  await page.goto(BASE + '/#/');
  await page.getByRole('link', { name: /Weihnachten/ }).tap();
  await expect(line('Kuscheltier', 'Samuel')).toHaveClass(/checked/);
  expect(cli('people')).toMatch(/child {2}editor {2}Samuel[\s\S]*child {2}no access {2}Jonathan/);

  await page.getByRole('button', { name: 'Liste löschen' }).tap();
  await page.getByRole('button', { name: 'Wirklich löschen?' }).tap();
  await expect(page.getByRole('link', { name: '+ Neue Liste' })).toBeVisible();
  expect(errors).toEqual([]);
  await sam.context().close();
  await page.context().close();
});

test('a device with the database of the older app gets the people, too', async ({ browser }) => {
  const errors: string[] = [];
  const page = await join(browser, cli('invite', '--name', 'Altgerät').split('\n')[0], errors);
  await expect(page.getByRole('link', { name: /Alle Gegenstände \(1\d\d\)/ })).toBeVisible();
  // the sign-in page does not open the database: put the old one there, already in sync up to now
  await page.goto(BASE + '/robots.txt');
  await page.evaluate(async () => {
    const wait = (r: IDBRequest) => new Promise((ok, no) => ((r.onsuccess = () => ok(r.result)), (r.onerror = () => no(r.error))));
    await wait(indexedDB.deleteDatabase('kofferklar'));
    const req = indexedDB.open('kofferklar', 1);
    req.onupgradeneeded = () => {
      for (const s of ['items', 'trips']) req.result.createObjectStore(s, { keyPath: 'id' });
      req.result.createObjectStore('meta').put(Date.now() + 1e6, 'cursor');
      req.transaction!.objectStore('items').put({ id: 'mine', name: 'Nur hier', category: 'Sonstiges', priority: 2, when: [], unless: [], created: 1, updated: Date.now() });
    };
    ((await wait(req)) as IDBDatabase).close();
  });
  await page.goto(BASE + '/#/dinge');
  await expect(page.getByText('Nur hier', { exact: true })).toBeVisible();
  await expect(page.getByText('Zahnbürste', { exact: true })).toBeVisible();
  await page.goto(BASE + '/#/einstellungen');
  await expect(page.locator('.person-row').filter({ hasText: 'Altgerät' })).toContainText('du');
  expect(errors).toEqual([]);
  await page.context().close();
});
