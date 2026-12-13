// Every page against WCAG 2.2 A/AA (axe), in light and dark.
import { expect, test } from '@playwright/test';
import { a11y, BASE, errorsOf, newTrip, noOverflow, signUp } from './helpers.ts';

for (const scheme of ['light', 'dark'] as const) {
  test('accessibility of every page: ' + scheme, async ({ browser }) => {
    const page = await signUp(browser, 'Axe ' + scheme, scheme);
    await newTrip(page, 'Prüfung ' + scheme);
    const id = page.url().split('/r/')[1];
    for (const path of ['', 'r/' + id, 'fehlt/' + id, 'fragen/' + id, 'liste', 'dinge', 'ding', 'ding/s-zahnbuerste', 'einstellungen']) {
      await page.goto(BASE + '/#/' + path);
      await page.waitForTimeout(150);
      expect.soft(await a11y(page), path).toEqual([]);
      await noOverflow(page);
    }
    expect(errorsOf(page)).toEqual([]);
    await page.context().close();
  });
}
