import fs from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

/**
 * Lab measurement of Core Web Vitals on throttled phone profiles. These are early-warning lab
 * numbers; the real targets (p75 LCP <= 2.5 s, INP < 200 ms, CLS <= 0.1) must be confirmed with
 * field data from real visitors (e.g. the web-vitals library or CrUX).
 */
test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });

const PROFILES = [
  // Typical mid-range Android on 4G — asserted against the Core Web Vitals targets.
  { name: 'mid-range-4g', cpu: 2, downKbps: 9000, upKbps: 1500, latency: 70, assert: true },
  // Low-end phone on a slow connection — reported; CLS still asserted.
  { name: 'low-end-slow', cpu: 4, downKbps: 1600, upKbps: 750, latency: 150, assert: false },
];

type Vitals = { lcp: number; lcpEl: string; fcp: number; cls: number; inp: number; events: string[] };

async function measure(page: Page, profile: (typeof PROFILES)[number]) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: profile.latency,
    downloadThroughput: (profile.downKbps * 1024) / 8,
    uploadThroughput: (profile.upKbps * 1024) / 8,
  });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: profile.cpu });

  await page.addInitScript(() => {
    const w = window as unknown as { __v: Vitals };
    w.__v = { lcp: 0, lcpEl: '', fcp: 0, cls: 0, inp: 0, events: [] };
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) if (e.name === 'first-contentful-paint') w.__v.fcp = e.startTime;
    }).observe({ type: 'paint', buffered: true });
    new PerformanceObserver((l) => {
      for (const e of l.getEntries() as (PerformanceEntry & { element?: Element })[]) {
        w.__v.lcp = e.startTime;
        w.__v.lcpEl = e.element ? `${e.element.tagName.toLowerCase()}.${String(e.element.className).slice(0, 30)}` : '';
      }
    }).observe({ type: 'largest-contentful-paint', buffered: true });
    new PerformanceObserver((l) => {
      for (const e of l.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[]) if (!e.hadRecentInput) w.__v.cls += e.value;
    }).observe({ type: 'layout-shift', buffered: true });
    // INP only considers discrete interactions (click / pointer up-down / key presses).
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) {
        if (!['click', 'pointerdown', 'pointerup', 'keydown', 'keyup'].includes(e.name)) continue;
        w.__v.inp = Math.max(w.__v.inp, e.duration);
        w.__v.events.push(`${e.name}:${Math.round(e.duration)}:${((e as PerformanceEntry & { target?: Element }).target?.tagName ?? "?")}.${String((e as PerformanceEntry & { target?: Element }).target?.getAttribute?.("aria-label") ?? (e as PerformanceEntry & { target?: Element }).target?.textContent?.slice(0, 15) ?? "")}`);
      }
    }).observe({ type: 'event', buffered: true, durationThreshold: 16 } as PerformanceObserverInit);
  });

  await page.goto('/', { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  await page.getByRole('button', { name: /Choose avatar/ }).click();
  await page.getByRole('radio', { name: 'Donut' }).check();
  await page.getByRole('textbox', { name: 'Nickname' }).pressSequentially('Abc');
  await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Games' }).click();
  await page.waitForURL('**/games');
  await page.waitForTimeout(800);

  const v = await page.evaluate(() => (window as unknown as { __v: Vitals }).__v);
  const kb = await page.evaluate(() => Math.round(performance.getEntriesByType('resource').reduce((s, r) => s + ((r as PerformanceResourceTiming).transferSize || 0), 0) / 1024));
  return {
    profile: `${profile.name} (${profile.cpu}x CPU, ${profile.downKbps / 1000} Mbps, ${profile.latency} ms RTT)`,
    fcpMs: Math.round(v.fcp),
    lcpMs: Math.round(v.lcp),
    lcpElement: v.lcpEl,
    cls: Number(v.cls.toFixed(4)),
    inpMs: Math.round(v.inp),
    slowestInteractions: [...v.events].sort((a, b) => Number(b.split(':')[1]) - Number(a.split(':')[1])).slice(0, 4),
    transferredKB: kb,
  };
}

for (const profile of PROFILES) {
  test(`home page web vitals - ${profile.name}`, async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'CDP throttling is Chromium-only');
    const r = await measure(page, profile);
    fs.mkdirSync('test-results', { recursive: true });
    fs.writeFileSync(`test-results/web-vitals-${profile.name}.json`, JSON.stringify(r, null, 2));
    console.log('[web-vitals]', JSON.stringify(r));
    expect(r.cls).toBeLessThanOrEqual(0.1);
    if (profile.assert) {
      expect(r.lcpMs).toBeLessThanOrEqual(2500);
      expect(r.inpMs).toBeLessThan(200);
    }
  });
}
