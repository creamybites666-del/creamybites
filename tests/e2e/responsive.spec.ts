import { expect, test } from '@playwright/test';
import { expectNoHorizontalOverflow, skipFullscreenOffer, waitForContent } from './helpers';
import { LANDSCAPE, ROUTES, VIEWPORTS } from './viewports';

/**
 * Every customer route at every target viewport:
 *  - no horizontal scrolling
 *  - mobile bottom navigation below 1024px, desktop navigation from 1024px
 *  - bottom-nav touch targets ≥ 44px and content not hidden behind the nav
 *  - full-page screenshot saved to test-results/screens/<w>x<h>/<route>.png for review
 */
for (const vp of VIEWPORTS) {
  const mobile = vp.width < 1024;
  test.describe(`${vp.width}x${vp.height}`, () => {
    // Reduced motion: scroll-reveal sections are otherwise invisible in full-page screenshots.
    test.use({ viewport: vp, isMobile: vp.width < 768, hasTouch: mobile, deviceScaleFactor: 1, reducedMotion: 'reduce' });

    for (const route of ROUTES) {
      test(`${route.name}`, async ({ page }) => {
        await page.goto(route.path);
        await waitForContent(page);
        await expectNoHorizontalOverflow(page);
        // Opening the avatar picker (a horizontal scroller) must not widen the page.
        const avatarToggle = page.getByRole('button', { name: /Choose avatar/ });
        if (await avatarToggle.isVisible()) {
          await avatarToggle.click();
          await expectNoHorizontalOverflow(page);
          await avatarToggle.click();
        }

        const bottomNav = page.getByRole('navigation', { name: 'Primary' });
        const desktopNav = page.getByRole('navigation', { name: 'Main' });
        if (mobile) {
          await expect(bottomNav).toBeVisible();
          await expect(desktopNav).toBeHidden();
          for (const link of await bottomNav.getByRole('link').all()) {
            const box = (await link.boundingBox())!;
            expect(box.height).toBeGreaterThanOrEqual(44);
            expect(box.width).toBeGreaterThanOrEqual(44);
          }
          // The footer (last content) must be reachable above the fixed bottom navigation.
          await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
          const footerBottom = await page.locator('footer').evaluate((f) => f.getBoundingClientRect().bottom);
          const navTop = await bottomNav.evaluate((n) => n.getBoundingClientRect().top);
          expect(footerBottom).toBeLessThanOrEqual(navTop + 1);
          await page.evaluate(() => window.scrollTo(0, 0));
        } else {
          await expect(desktopNav).toBeVisible();
          await expect(bottomNav).toBeHidden();
        }

        // The original logo is present in the header.
        await expect(page.getByRole('banner').getByRole('link', { name: 'Creamy Bites home' }).first()).toBeVisible();

        await page.screenshot({ path: `test-results/screens/${vp.width}x${vp.height}/${route.name}.png`, fullPage: true });
      });
    }

    test('game player', async ({ page }) => {
      await page.goto('/play/test-game-1');
      await skipFullscreenOffer(page);
      await expect(page.getByTestId('game-frame')).toBeVisible();
      await expect(page.frameLocator('[data-testid=game-frame]').getByTestId('status')).toContainText('Connected', { timeout: 15_000 });
      await expectNoHorizontalOverflow(page);
      await expect(page.getByRole('navigation', { name: 'Primary' })).toHaveCount(0);
      await expect(page.getByRole('link', { name: 'Back to Games' })).toBeVisible();
      // The game area uses most of the viewport.
      const frame = (await page.getByTestId('game-frame').boundingBox())!;
      expect(frame.width).toBeGreaterThanOrEqual(vp.width - 2);
      expect(frame.height).toBeGreaterThan(vp.height * 0.7);
      await page.screenshot({ path: `test-results/screens/${vp.width}x${vp.height}/play.png` });
    });

    test('admin sign-in', async ({ page }) => {
      await page.goto('/admin');
      await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
      await expectNoHorizontalOverflow(page);
      await page.screenshot({ path: `test-results/screens/${vp.width}x${vp.height}/admin-login.png`, fullPage: true });
    });
  });
}

for (const vp of LANDSCAPE) {
  test.describe(`landscape ${vp.width}x${vp.height}`, () => {
    test.use({ viewport: vp, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });

    test('home', async ({ page }) => {
      await page.goto('/');
      await waitForContent(page);
      await expectNoHorizontalOverflow(page);
      await page.screenshot({ path: `test-results/screens/landscape-${vp.width}x${vp.height}/home.png`, fullPage: true });
    });

    test('landscape game fills the screen without a rotate prompt', async ({ page }) => {
      await page.goto('/play/test-game-3');
      await skipFullscreenOffer(page);
      await expect(page.frameLocator('[data-testid=game-frame]').getByTestId('status')).toContainText('Connected', { timeout: 15_000 });
      await expect(page.getByRole('dialog', { name: 'Rotate your phone' })).toHaveCount(0);
      const frame = (await page.getByTestId('game-frame').boundingBox())!;
      expect(frame.height).toBeGreaterThan(vp.height - 60); // only the slim top bar remains
      await expectNoHorizontalOverflow(page);
      await page.screenshot({ path: `test-results/screens/landscape-${vp.width}x${vp.height}/play-landscape-game.png` });
    });

    test('d-pad game keeps controls beside the game', async ({ page }) => {
      await page.goto('/play/test-game-2');
      await skipFullscreenOffer(page);
      await expect(page.getByRole('group', { name: 'Direction buttons' })).toBeVisible();
      const frame = (await page.getByTestId('game-frame').boundingBox())!;
      const pad = (await page.getByRole('group', { name: 'Direction buttons' }).boundingBox())!;
      expect(pad.x + pad.width).toBeLessThanOrEqual(frame.x + 1); // pad sits left of the game, not over it
      await page.screenshot({ path: `test-results/screens/landscape-${vp.width}x${vp.height}/play-dpad.png` });
    });
  });
}
