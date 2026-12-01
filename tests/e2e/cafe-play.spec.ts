import { expect, test, type Page } from '@playwright/test';
import { skipFullscreenOffer } from './helpers';

/**
 * Café-only play. Runs after every other spec (see the "cafe" project in playwright.config.ts)
 * because it switches play on and off for the whole site.
 */
test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

async function signInAdmin(page: Page) {
  await page.goto('/admin');
  await page.getByLabel('Username').fill('e2e-admin');
  await page.getByLabel('Password', { exact: true }).fill('e2e-password-12345');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  await page.goto('/admin/play');
  await expect(page.getByRole('heading', { name: 'Café play' })).toBeVisible();
}

async function setSwitch(page: Page, name: string, on: boolean) {
  const sw = page.getByRole('switch', { name });
  if ((await sw.isChecked()) !== on) {
    await sw.click({ force: true });
    await expect(sw).toBeChecked({ checked: on });
  }
}

test.describe.serial('café-only play', () => {
  let counterUrl = '';

  test('admin locks play to the café and links a counter screen', async ({ page }) => {
    await signInAdmin(page);
    // Wi-Fi off first: in tests the counter tablet and the "customer" share localhost.
    await setSwitch(page, 'Café Wi-Fi unlocks games', false);
    await setSwitch(page, 'Backup: counter QR / code unlocks games', true);
    await setSwitch(page, 'Only allow play inside the café', true);
    await expect(page.getByText('Café only', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: /Create (a new )?beacon link/ }).click();
    counterUrl = (await page.getByTestId('counter-url').textContent()) ?? '';
    expect(counterUrl).toMatch(/\/counter#key=/);
    await page.screenshot({ path: 'test-results/screens/flows/admin-cafe-play-mobile.png', fullPage: true });
  });

  test('away from the café the player asks for the counter code', async ({ page }) => {
    // Wait out the server's short settings cache.
    await expect.poll(async () => (await (await page.request.get('/api/play/access')).json()).cafeOnly, { timeout: 10_000 }).toBe(true);
    await page.goto('/games');
    await expect(page.getByText('Games unlock inside the café')).toBeVisible();

    await page.goto('/play/test-game-1');
    await expect(page.getByRole('heading', { name: /Play at Creamy Bites/ })).toBeVisible();
    await expect(page.getByTestId('game-frame')).toHaveCount(0);
    await page.screenshot({ path: 'test-results/screens/flows/cafe-locked-mobile.png', fullPage: true });

    await page.getByLabel('Code from the counter screen').fill('ZZZZZZ');
    await page.getByRole('button', { name: 'Unlock' }).click();
    await expect(page.getByRole('alert')).toContainText('scan the QR code');

    // Direct game file links are refused too.
    const direct = await page.request.get('http://localhost:4101/g/game/pkg/index.html');
    expect(direct.status()).toBe(403);
  });

  test('scanning the counter QR unlocks this phone', async ({ page, browser }) => {
    const tablet = await browser.newPage({ viewport: { width: 1024, height: 768 } });
    await tablet.goto(counterUrl);
    await expect(tablet.getByText('Scan to unlock the games')).toBeVisible();
    await expect(tablet).toHaveURL(/\/counter$/); // key removed from the address bar
    const codeEl = tablet.getByTestId('counter-code');
    await expect(codeEl).toHaveText(/^[A-Z0-9]{6}$/);
    const code = (await codeEl.textContent())!;
    await tablet.screenshot({ path: 'test-results/screens/flows/counter-screen-tablet.png' });
    await tablet.close();

    await page.goto(`/pass?c=${code}`);
    await expect(page.getByRole('heading', { name: "You're in!" })).toBeVisible();
    await page.getByRole('link', { name: 'Choose a game' }).click();
    await expect(page.getByText(/Play Pass active until/)).toBeVisible();

    await page.goto('/play/test-game-1');
    await skipFullscreenOffer(page);
    const game = page.frameLocator('[data-testid=game-frame]');
    await expect(game.getByTestId('status')).toContainText('Connected as', { timeout: 15_000 });
  });

  test('on the café Wi-Fi games open without a code', async ({ page, browser }) => {
    const admin = await browser.newPage();
    await signInAdmin(admin);
    await setSwitch(admin, 'Café Wi-Fi unlocks games', true);
    await setSwitch(admin, 'Backup: counter QR / code unlocks games', false);
    await admin.getByLabel('Wi-Fi name shown to customers').fill('CREAMY BITES');
    await admin.getByRole('button', { name: 'Save details' }).click();
    await expect(admin.getByText('Saved.')).toBeVisible();

    // The counter screen checks in from the café network (here: localhost).
    const tablet = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await tablet.goto(counterUrl);
    await expect(tablet.getByText(/café Wi-Fi registered/)).toBeVisible();
    await expect(tablet.getByRole('heading', { name: /Join our Wi-Fi/ })).toBeVisible();
    await expect(tablet.getByTestId('wifi-name')).toHaveText('CREAMY BITES');
    await expect(tablet.getByTestId('counter-code')).toHaveCount(0); // QR backup is off
    await tablet.waitForTimeout(1500); // let the game showcase image fade in
    await tablet.screenshot({ path: 'test-results/screens/flows/wifi-beacon.png' });
    await tablet.setViewportSize({ width: 1280, height: 800 });
    await tablet.waitForTimeout(800);
    await tablet.screenshot({ path: 'test-results/screens/flows/wifi-beacon-landscape.png' });
    await tablet.close();

    await expect.poll(async () => (await (await page.request.get('/api/play/access')).json()).allowed, { timeout: 10_000 }).toBe(true);
    await page.goto('/play/test-game-1');
    await skipFullscreenOffer(page);
    await expect(page.frameLocator('[data-testid=game-frame]').getByTestId('status')).toContainText('Connected as', { timeout: 15_000 });

    // Re-open play for everyone.
    await admin.reload();
    await setSwitch(admin, 'Only allow play inside the café', false);
    await expect(admin.getByText('Open everywhere', { exact: true })).toBeVisible();
    await admin.close();
  });
});
