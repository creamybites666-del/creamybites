import { expect, type Page } from '@playwright/test';

/** Fails if the page scrolls horizontally; lists the widest offending elements to make fixing easy. */
export async function expectNoHorizontalOverflow(page: Page) {
  const result = await page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const sw = document.documentElement.scrollWidth;
    const offenders: string[] = [];
    if (sw > vw + 1) {
      for (const el of Array.from(document.querySelectorAll<HTMLElement>('body *'))) {
        const r = el.getBoundingClientRect();
        if (r.width === 0) continue;
        if (el.closest('.scroll-row')) continue; // intentional horizontal scrollers
        if (r.right > vw + 1 || r.left < -1) offenders.push(`${el.tagName.toLowerCase()}.${String(el.className).slice(0, 50)} (${Math.round(r.left)}→${Math.round(r.right)})`);
        if (offenders.length > 6) break;
      }
    }
    return { vw, sw, offenders };
  });
  expect(result.sw, `Horizontal overflow at ${result.vw}px: ${result.offenders.join(', ')}`).toBeLessThanOrEqual(result.vw + 1);
}

/** Waits until skeleton placeholders and spinners are gone. */
export async function waitForContent(page: Page) {
  await page.waitForLoadState('networkidle');
  await expect(page.locator('.skeleton')).toHaveCount(0, { timeout: 15_000 });
  await page.evaluate(() => document.fonts.ready);
}

export async function addGuest(page: Page, nickname: string) {
  const res = await page.request.post('/api/guest', { data: { nickname, avatar: 'donut' }, headers: { Origin: new URL(page.url() || 'http://localhost:4100').origin } });
  expect(res.ok()).toBeTruthy();
}

/** Direct visits to /play show a "Tap to play full screen" prompt; tests that don't need it skip it. */
export async function skipFullscreenOffer(page: Page) {
  await page
    .getByRole('button', { name: 'Play without full screen' })
    .click({ timeout: 8_000 })
    .catch(() => {});
}
