import { expect, test, type Page } from '@playwright/test';
import { skipFullscreenOffer } from './helpers';

/**
 * Café-only play (Wi-Fi). Runs after every other spec (see the "cafe" project in
 * playwright.config.ts) because it switches play on and off for the whole site.
 * In tests the beacon device and the "customer" share localhost, so the customer counts as being on
 * the café Wi-Fi as soon as the beacon has checked in.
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

test.describe.serial('café Wi-Fi only play', () => {
  let beaconUrl = '';

  test('admin limits play to the café Wi-Fi and creates a beacon link', async ({ page }) => {
    await signInAdmin(page);
    // Wi-Fi only: café-only and the address-range switch, no QR / pass options.
    await expect(page.getByRole('switch')).toHaveCount(2);
    await setSwitch(page, 'Only allow play on the café Wi-Fi', true);
    await expect(page.getByText('Café Wi-Fi only', { exact: true })).toBeVisible();
    await page.getByLabel('Wi-Fi name shown to customers').fill('CREAMY BITES');
    await page.getByRole('button', { name: 'Save details' }).click();
    await expect(page.getByText('Saved.')).toBeVisible();

    await page.getByRole('button', { name: /Create (a new )?beacon link/ }).click();
    beaconUrl = (await page.getByTestId('counter-url').textContent()) ?? '';
    expect(beaconUrl).toMatch(/\/counter#key=/);
    await page.screenshot({ path: 'test-results/screens/flows/admin-cafe-play-mobile.png', fullPage: true });
  });

  test('off the café Wi-Fi games stay locked; joining it unlocks them', async ({ page, browser }) => {
    await expect.poll(async () => (await (await page.request.get('/api/play/access')).json()).allowed, { timeout: 10_000 }).toBe(false);
    await page.goto('/games');
    await expect(page.getByText('Games unlock on the café Wi-Fi')).toBeVisible();

    await page.goto('/play/test-game-1');
    await expect(page.getByRole('heading', { name: /Play at Creamy Bites/ })).toBeVisible();
    await expect(page.getByText('CREAMY BITES', { exact: true })).toBeVisible();
    await expect(page.getByTestId('game-frame')).toHaveCount(0);
    await expect(page.getByLabel('Code from the counter screen')).toHaveCount(0);
    await page.screenshot({ path: 'test-results/screens/flows/cafe-locked-mobile.png', fullPage: true });
    // Direct game file links and the old Play Pass endpoint are refused.
    expect((await page.request.get('http://localhost:4101/g/game/pkg/index.html')).status()).toBe(403);
    expect((await page.request.post('/api/play/pass', { data: { code: 'ABC234' }, headers: { Origin: 'http://localhost:4100' } })).status()).toBe(404);

    // The beacon on the café Wi-Fi checks in…
    const beacon = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await beacon.goto(beaconUrl);
    await expect(beacon).toHaveURL(/\/counter$/); // key removed from the address bar
    await expect(beacon.getByText(/café Wi-Fi registered/)).toBeVisible();
    await expect(beacon.getByRole('heading', { name: /Join our Wi-Fi/ })).toBeVisible();
    await expect(beacon.getByTestId('wifi-name')).toHaveText('CREAMY BITES');
    await expect(beacon.getByTestId('counter-code')).toHaveCount(0);
    await beacon.waitForTimeout(1500); // let the game showcase image fade in
    await beacon.screenshot({ path: 'test-results/screens/flows/wifi-beacon.png' });
    await beacon.setViewportSize({ width: 1280, height: 800 });
    await beacon.waitForTimeout(800);
    await beacon.screenshot({ path: 'test-results/screens/flows/wifi-beacon-landscape.png' });
    await beacon.close();

    // …so the customer on the same Wi-Fi taps "try again" and the game loads.
    await page.getByRole('button', { name: /I've joined the Wi-Fi/ }).click();
    await skipFullscreenOffer(page);
    await expect(page.frameLocator('[data-testid=game-frame]').getByTestId('status')).toContainText('Connected as', { timeout: 15_000 });
  });

  test('switching café-only off reopens play everywhere', async ({ page }) => {
    await signInAdmin(page);
    await setSwitch(page, 'Only allow play on the café Wi-Fi', false);
    await expect(page.getByText('Open everywhere', { exact: true })).toBeVisible();
  });
});
