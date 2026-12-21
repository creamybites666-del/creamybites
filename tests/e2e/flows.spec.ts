import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { expect, test } from '@playwright/test';
import sharp from 'sharp';
import { zipDir } from '../../server/src/dev/zipDir';
import { expectNoHorizontalOverflow, skipFullscreenOffer, waitForContent } from './helpers';

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

test.describe.serial('guest player journey', () => {
  test('enter a nickname without any login, play, score and see the leaderboard', async ({ page }) => {
    await page.goto('/');
    await waitForContent(page);
    // No customer login or registration anywhere.
    await expect(page.getByText(/password|sign up|register|log ?in/i)).toHaveCount(0);

    const name = page.getByRole('textbox', { name: 'Nickname' });
    await name.fill('x');
    await page.getByRole('button', { name: 'Start Playing' }).click();
    await expect(page.getByRole('alert')).toContainText('at least 2 characters');
    await name.fill('Berry Tester');
    await page.getByRole('button', { name: 'Start Playing' }).click();
    await expect(page.getByText('Welcome to the cafe')).toBeVisible();
    await expect(page.getByLabel('Your player')).toContainText('Berry Tester');

    await page.goto('/play/test-game-1');

    await skipFullscreenOffer(page);
    const game = page.frameLocator('[data-testid=game-frame]');
    await expect(game.getByTestId('status')).toContainText('Connected as Berry Tester (casual)', { timeout: 15_000 });
    await expect(page.getByRole('navigation', { name: 'Primary' })).toHaveCount(0);
    for (let i = 0; i < 3; i++) await game.getByRole('button', { name: '+10 points' }).click();
    await game.getByRole('button', { name: 'Submit score' }).click();
    await expect(page.getByTestId('best-score').filter({ visible: true })).toHaveText('30');
    await expect(page.getByRole('status').filter({ hasText: 'New personal best' })).toBeVisible();
    await expect(game.getByTestId('last')).toContainText('Score saved (new best!)');
    await game.getByRole('button', { name: 'Complete' }).click();

    await page.getByRole('link', { name: 'Back to Games' }).click();
    await expect(page).toHaveURL(/\/games$/);

    await page.goto('/leaderboard/test-game-1?period=daily');
    await waitForContent(page);
    const row = page.getByTestId('leaderboard-row').filter({ hasText: 'Berry Tester' });
    await expect(row).toContainText('30');
    await expect(row).toContainText('You');

    await page.goto('/profile');
    await waitForContent(page);
    await expect(page.getByTestId('personal-bests')).toContainText('30');
    await page.screenshot({ path: 'test-results/screens/flows/profile-after-play.png', fullPage: true });

    await page.goto('/challenges');
    await waitForContent(page);
    await expect(page.getByTestId('challenge-card').first()).toContainText('1 / 3');
  });

  test('a guest can delete all of their data', async ({ page }) => {
    await page.goto('/');
    await page.request.post('/api/guest', { data: { nickname: 'Temp Player' }, headers: { Origin: 'http://localhost:4100' } });
    await page.goto('/profile');
    await waitForContent(page);
    await page.getByRole('button', { name: 'Delete my player data' }).click();
    await page.getByRole('button', { name: 'Delete everything' }).click();
    await expect(page.getByRole('heading', { name: "What's your name, player?" })).toBeVisible();
  });
});

test('landscape-only games ask portrait phones to rotate', async ({ page }) => {
  await page.goto('/play/test-game-3');
  await skipFullscreenOffer(page);
  await expect(page.getByRole('dialog', { name: 'Rotate your phone' })).toBeVisible();
  await page.screenshot({ path: 'test-results/screens/flows/rotate-notice.png' });
  await page.getByRole('button', { name: 'Play anyway' }).click();
  await expect(page.getByRole('dialog', { name: 'Rotate your phone' })).toHaveCount(0);
});

test('on-screen d-pad sends CB_INPUT to the game', async ({ page }) => {
  await page.goto('/play/test-game-2');
  await skipFullscreenOffer(page);
  const game = page.frameLocator('[data-testid=game-frame]');
  await expect(game.getByTestId('status')).toContainText('Connected', { timeout: 15_000 });
  const up = page.getByRole('button', { name: 'Up', exact: true });
  await up.dispatchEvent('pointerdown', { pointerId: 1, isPrimary: true });
  await expect(game.getByTestId('last')).toHaveText('Input up down');
  await up.dispatchEvent('pointerup', { pointerId: 1, isPrimary: true });
  await expect(game.getByTestId('last')).toHaveText('Input up up');
  await page.screenshot({ path: 'test-results/screens/flows/dpad-portrait.png' });
});

test('playing without a name works but does not save scores', async ({ page }) => {
  await page.goto('/play/test-game-1');
  await skipFullscreenOffer(page);
  const game = page.frameLocator('[data-testid=game-frame]');
  await expect(game.getByTestId('status')).toContainText('Connected as guest (none)', { timeout: 15_000 });
  await game.getByRole('button', { name: '+10 points' }).click();
  await game.getByRole('button', { name: 'Submit score' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Add your name' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save scores' })).toBeVisible();
});

test('games never open new tabs or navigate the site', async ({ page, context }) => {
  await page.goto('/play/test-game-1');
  await skipFullscreenOffer(page);
  const sandbox = await page.getByTestId('game-frame').getAttribute('sandbox');
  // Same domain, but the game runs in an opaque origin (no allow-same-origin + CSP sandbox).
  expect(sandbox).toBe('allow-scripts allow-pointer-lock');
  expect(sandbox).not.toContain('allow-popups');
  expect(sandbox).not.toContain('allow-top-navigation');
  const src = await page.getByTestId('game-frame').getAttribute('src');
  const file = await page.request.get(src!);
  expect(file.headers()['content-security-policy']).toContain('sandbox allow-scripts allow-pointer-lock');
  expect(context.pages()).toHaveLength(1);
});

test('the nickname field stays visible when focused on a short phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto('/');
  await waitForContent(page);
  const name = page.getByRole('textbox', { name: 'Nickname' });
  await name.focus();
  await page.waitForTimeout(500);
  const box = (await name.boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(640 - 64);
});

test('the Menu link opens the 3D menu on the same domain', async ({ page }) => {
  await page.goto('/menu?dish=1');
  await expect(page).toHaveURL(/\/menu\?dish=1$/);
  expect(await page.locator('script[src*="/menu/viewer/"]').count()).toBeGreaterThan(0);
});

test('bakery pages load and link to Instagram safely', async ({ page }) => {
  await page.goto('/visit');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await page.goto('/');
  await waitForContent(page);
  const ig = page.getByRole('link', { name: /Instagram/ }).first();
  await expect(ig).toHaveAttribute('href', 'https://www.instagram.com/creamy_bites_s/');
  await expect(ig).toHaveAttribute('target', '_blank');
  await expect(ig).toHaveAttribute('rel', /noopener/);
});

test.describe('admin on a phone', () => {
  test('sign in, upload a package, publish it and see it in the library', async ({ page }) => {
    test.setTimeout(120_000);
    const zip = path.join(os.tmpdir(), `e2e-upload-${Date.now()}.zip`);
    await zipDir(path.resolve(__dirname, '../../server/test/fixtures/protocol-harness'), zip);

    await page.goto('/admin');
    await page.getByLabel('Username').fill('e2e-admin');
    await page.getByLabel('Password', { exact: true }).fill('e2e-password-12345');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await page.screenshot({ path: 'test-results/screens/flows/admin-dashboard-mobile.png', fullPage: true });

    await page.getByRole('button', { name: 'Open admin menu' }).click();
    await page.screenshot({ path: 'test-results/screens/flows/admin-drawer-mobile.png' });
    await page.getByRole('link', { name: 'Games' }).click();
    await page.getByRole('link', { name: 'New game' }).click();
    await page.getByLabel('Game name').fill('Upload Check');
    await page.getByLabel('Short description').fill('Uploaded through the admin UI in an automated test.');
    await page.getByLabel('Score integration').selectOption('casual');
    await page.getByRole('button', { name: 'Create game & continue' }).click();
    await expect(page.getByRole('heading', { name: 'Upload Check' })).toBeVisible();

    await page.locator('#zip-input').setInputFiles(zip);
    await page.getByRole('button', { name: 'Upload package' }).click();
    await expect(page.getByText(/Version 1 uploaded and validated/)).toBeVisible({ timeout: 30_000 });

    const png = await sharp({ create: { width: 640, height: 480, channels: 3, background: '#F8D3E0' } }).png().toBuffer();
    await page.locator('#thumb-input').setInputFiles({ name: 'thumb.png', mimeType: 'image/png', buffer: png });
    await expect(page.getByText('Thumbnail updated.')).toBeVisible();

    await page.getByRole('button', { name: 'Make live' }).click();
    await expect(page.getByText('Live: version 1')).toBeVisible();
    await page.getByRole('button', { name: 'Publish to library' }).click();
    await expect(page.getByText('Published', { exact: true })).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await page.screenshot({ path: 'test-results/screens/flows/admin-game-editor-mobile.png', fullPage: true });

    await page.goto('/games?q=upload');
    await expect(page.getByTestId('game-card').filter({ hasText: 'Upload Check' })).toBeVisible();
    fs.rmSync(zip, { force: true });
  });
});

test.describe('motion & accessibility', () => {
  test('animations are switched off for people who prefer reduced motion', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
    const page = await ctx.newPage();
    await page.goto('/');
    await waitForContent(page);
    const animated = await page.evaluate(
      () =>
        [...document.querySelectorAll<HTMLElement>('.anim-float, .anim-rise, .anim-drift, .anim-twinkle, .live-dot, .shine')].filter((el) => {
          const cs = getComputedStyle(el);
          return cs.animationName !== 'none' && parseFloat(cs.animationDuration) > 0.05;
        }).length,
    );
    expect(animated).toBe(0);
    await ctx.close();
  });

  test('the spotlight carousel shows dots and can be navigated', async ({ page }) => {
    await page.goto('/');
    await waitForContent(page);
    const tabs = page.getByRole('tablist', { name: 'Choose featured game' }).getByRole('tab');
    if ((await tabs.count()) < 2) test.skip(true, 'only one featured game');
    await expect(tabs.first()).toHaveAttribute('aria-selected', 'true');
    await tabs.nth(1).click();
    await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true', { timeout: 5000 });
    await expectNoHorizontalOverflow(page);
  });
});

test.describe('full screen games', () => {
  test.use({ viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false });

  test('Play Now opens the game in full screen and leaving the game exits it', async ({ page }) => {
    await page.goto('/games');
    await waitForContent(page);
    await page.getByRole('link', { name: /Play .* now/ }).first().click();
    await expect(page).toHaveURL(/\/play\//);
    await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);
    await expect(page.getByRole('button', { name: 'Play without full screen' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Exit fullscreen' })).toBeVisible();
    await page.getByRole('link', { name: 'Back to Games' }).click();
    await expect(page).toHaveURL(/\/games$/);
    await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(false);
  });

  test('opening a game link directly offers one tap to go full screen', async ({ page }) => {
    await page.goto('/play/test-game-1');
    const offer = page.getByRole('button', { name: 'Tap to play full screen' });
    await expect(offer).toBeVisible();
    await offer.click();
    await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);
    await expect(offer).toHaveCount(0);
    await page.getByRole('button', { name: 'Exit fullscreen' }).click();
    await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(false);
  });
});

test('full screen prompt fits a phone screen', async ({ page }) => {
  await page.goto('/play/test-game-1');
  await expect(page.getByRole('button', { name: 'Tap to play full screen' })).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await page.screenshot({ path: 'test-results/screens/flows/fullscreen-offer-390.png' });
});

test.describe('desktop hero slides', () => {
  test('desktop shows game slides with working controls; phones keep the cupcake hero', async ({ browser }) => {
    const desk = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await desk.newPage();
    await page.goto('/');
    await waitForContent(page);
    const stage = page.getByRole('region', { name: 'Featured games' });
    await expect(stage).toBeVisible();
    const firstSlide = stage.getByRole('group', { name: /^1 of / });
    await expect(firstSlide).toHaveAttribute('aria-hidden', 'false');
    await stage.getByRole('button', { name: 'Next game' }).click();
    await expect(stage.getByRole('group', { name: /^2 of / })).toHaveAttribute('aria-hidden', 'false');
    await stage.getByRole('button', { name: 'Pause slideshow' }).click();
    await expect(stage.getByRole('button', { name: 'Resume slideshow' })).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await page.screenshot({ path: 'test-results/screens/flows/hero-slides-1280.png' });
    await desk.close();

    const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const mobile = await phone.newPage();
    await mobile.goto('/');
    await waitForContent(mobile);
    await expect(mobile.getByRole('button', { name: 'Pause slideshow' })).toHaveCount(0);
    await expect(mobile.getByRole('heading', { level: 1, name: /Welcome to/ })).toBeVisible();
    await phone.close();
  });
});
