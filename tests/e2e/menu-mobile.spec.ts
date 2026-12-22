import { test, expect, devices } from "@playwright/test";
import { resolve } from "node:path";
import { readFileSync } from "node:fs";

// Exercise the built menu and real GLBs without relying on mutable café data.
// Flip and Fold describe the screen geometry, not a hardware sensor simulation.
const screens = {
  Android: [
    [360, 800],
    [412, 915],
    [320, 640],
    [360, 640],
    [393, 730],
    [480, 960],
    [360, 880],
    [320, 512],
    [720, 360],
    [915, 412],
  ],
  iPhone: [
    [375, 812],
    [320, 568],
    [375, 667],
    [390, 844],
    [430, 932],
    [375, 548],
    [568, 320],
    [667, 375],
    [844, 390],
  ],
  Fold: [
    [280, 653],
    [344, 882],
    [320, 748],
    [360, 920],
    [673, 841],
    [768, 884],
    [884, 768],
    [720, 720],
    [540, 720],
    [600, 520],
    [600, 900],
    [1024, 768],
  ],
  Flip: [
    [320, 320],
    [360, 360],
    [360, 400],
    [360, 780],
    [384, 832],
    [412, 1004],
    [800, 360],
    [480, 360],
  ],
};
const base = resolve("menu-3d/dist");
const dishes = JSON.parse(readFileSync("menu-3d/src/dishes.json", "utf8"));
for (const [profile, sizes] of Object.entries(screens)) {
  test.describe(profile, () => {
    test.use({
      hasTouch: true,
      isMobile: true,
      reducedMotion: "reduce",
      userAgent:
        devices[profile === "iPhone" ? "iPhone 13" : "Pixel 5"].userAgent,
    });
    test("3D café menu · " + profile, async ({ page }) => {
      await page.route("**/menu/**", async (route) => {
        const path = new URL(route.request().url()).pathname;
        if (path === "/menu/api/menu") return route.fulfill({ json: dishes });
        if (!path.startsWith("/menu/")) return route.abort();
        const file = resolve(base, path.slice(6) || "index.html");
        if (!file.startsWith(base + "/")) return route.abort();
        await route.fulfill({ path: file });
      });

      await page.goto("/menu/");
      await expect(page.locator(".featured-brand")).toHaveJSProperty(
        "naturalWidth",
        480,
      );
      await expect(page.locator(".dish-strip button")).toHaveCount(2);
      await expect(page.locator(".surface-button")).toBeVisible({
        timeout: 20000,
      });
      await page.evaluate(() => document.fonts.ready);
      for (const [width, height] of sizes) {
        await page.setViewportSize({ width, height });
        await page.evaluate(
          () =>
            new Promise<void>((r) =>
              requestAnimationFrame(() => requestAnimationFrame(() => r())),
            ),
        );
        const label = profile + width + "x" + height;
        const issues = await page.evaluate(() => {
          const errors: string[] = [];
          const rect = (s: string) =>
            document.querySelector(s)!.getBoundingClientRect();
          if (
            document.documentElement.scrollWidth > innerWidth + 1 ||
            document.documentElement.scrollHeight > innerHeight + 1
          )
            errors.push(
              "viewport overflow " +
                document.documentElement.scrollWidth +
                " × " +
                document.documentElement.scrollHeight,
            );
          const logo = rect(".featured-brand"),
            header = rect(".feature-head");
          const copy = rect(".feature-copy"),
            title = rect(".feature-copy h1");
          if (
            innerHeight > 425 &&
            Math.abs(
              title.left + title.width / 2 - copy.left - copy.width / 2,
            ) > 2
          )
            errors.push("off-center dish name");
          if (Math.abs(logo.width / 2.4 - logo.height) > 1)
            errors.push("stretched logo");
          const guide = rect(".open-guide"),
            photo = rect(".open-photo");
          if (guide.right > logo.left || photo.left < logo.right)
            errors.push("header collision");
          if (
            Math.abs(
              logo.left + logo.width / 2 - header.left - header.width / 2,
            ) > 2
          )
            errors.push("off-center logo");
          for (const el of document.querySelectorAll(
            ".showcase button, .showcase a, .feature-copy h1, .marker-label, .surface-label, .featured-brand",
          )) {
            const b = el.getBoundingClientRect();
            if (!b.width || !b.height) continue;
            if (
              b.x < -0.1 ||
              b.y < -0.1 ||
              b.right > innerWidth + 1 ||
              b.bottom > innerHeight + 1 ||
              el.scrollWidth > el.clientWidth + 2
            )
              errors.push("clipped " + el.outerHTML.slice(0, 45));
            if (el.matches("button,a") && Math.min(b.width, b.height) < 43.9)
              errors.push("small target " + el.className);
          }
          return errors;
        });
        if (process.env.REVIEW)
          await page.screenshot({
            path: "review/" + process.env.REVIEW + "/" + label + ".png",
            scale: "css",
            animations: "disabled",
          });
        expect.soft(issues, label).toEqual([]);
      }
      await page.locator(".dish-strip button").last().click();
      await expect(page.locator(".feature-copy h1")).toHaveText(
        "Korean Cheese Bun",
      );
      await expect(page.locator(".surface-button")).toBeVisible({
        timeout: 20000,
      });
      if (process.env.REVIEW)
        await page.screenshot({
          path: "review/" + process.env.REVIEW + "/" + profile + "-bun.png",
          scale: "css",
        });
      await page.locator("[aria-label=Photo]").click();
      await expect(page.locator("dialog .feature-photo img")).toBeVisible();
      await page.locator(".feature-zoom").click();
      await expect(
        page.locator(".feature-photo [aria-pressed]"),
      ).toHaveAttribute("aria-pressed", "true");
      if (process.env.REVIEW)
        await page.screenshot({
          path: "review/" + process.env.REVIEW + "/" + profile + "-photo.png",
          scale: "css",
        });
      await page.locator("dialog .close").click();
      await page.locator(".open-guide").click();
      await expect(page.locator(".ar-guide img")).toBeVisible();
      if (process.env.REVIEW)
        await page.screenshot({
          path: "review/" + process.env.REVIEW + "/" + profile + "-guide.png",
          scale: "css",
        });
      await page.locator("dialog .close").click();
      await page.locator("[aria-label=Reset]").click();
    });
  });
}
