import { test, expect } from "@playwright/test";

// Chromium only: Preload events and request sizes need CDP and Blink.
test.skip(({ browserName }) => browserName !== "chromium", "Chromium only");

// Cold-load budgets against the local production server (headers plus
// the encoded response body, including any tab icon). Lowered
// 2026-12-31 after build-time CSS minification and AVIF/WebP portrait variants;
// raise a budget only on purpose.
const PAGE_BUDGETS: Record<string, { requests: number; bytes: number }> = {
  "/": { requests: 3, bytes: 30_000 },
  "/about": { requests: 3, bytes: 34_000 },
  "/projects": { requests: 2, bytes: 52_000 },
  "/resume": { requests: 2, bytes: 30_000 },
  "/shop": { requests: 2, bytes: 28_000 },
  "/contact": { requests: 2, bytes: 24_000 },
};

for (const [path, budget] of Object.entries(PAGE_BUDGETS)) {
  test(`${path} stays within its cold-load budget`, async ({ page }) => {
    const transfers: { url: string; bytes: Promise<number> }[] = [];
    page.on("requestfinished", (request) => transfers.push({
      url: new URL(request.url()).pathname,
      bytes: request.sizes().then((sizes) => sizes.responseHeadersSize + sizes.responseBodySize),
    }));
    await page.goto(path, { waitUntil: "networkidle" });
    const rows = await Promise.all(transfers.map(async ({ url, bytes }) => ({ url, bytes: await bytes })));
    const total = rows.reduce((sum, row) => sum + row.bytes, 0);
    // Full Chromium requests a tab icon. The headless shell doesn't.
    // Keep the original page count and combined byte limit on both.
    const icons = rows.filter(row => /^\/favicon\.(svg|ico)$/.test(row.url));
    expect(icons.length, JSON.stringify(rows)).toBeLessThanOrEqual(1);
    expect(rows.length - icons.length, JSON.stringify(rows)).toBeLessThanOrEqual(budget.requests);
    expect(total, JSON.stringify(rows)).toBeLessThanOrEqual(budget.bytes);
  });
}

// Each page gets an independent browser context and an empty cache. CDP's
// per-rule command replaces the deprecated emulateNetworkConditions.
const SLOW_BUDGETS: Record<string, { paint: number; load: number }> = {
  "/": { paint: 1_400, load: 2_200 },
  "/about": { paint: 1_400, load: 2_200 },
  "/projects": { paint: 1_600, load: 1_900 },
  "/resume": { paint: 1_300, load: 1_500 },
  "/shop": { paint: 1_300, load: 1_500 },
  "/contact": { paint: 1_300, load: 1_500 },
};

for (const [path, budget] of Object.entries(SLOW_BUDGETS)) {
  test(`${path} is readable on a slow connection`, async ({ page }, testInfo) => {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Network.enable");
    await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
    await cdp.send("Network.emulateNetworkConditionsByRule", {
      matchedNetworkConditions: [{
        urlPattern: "", latency: 400, downloadThroughput: 50_000, uploadThroughput: 20_000,
      }],
    });
    const response = await page.goto(path, { waitUntil: "load" });
    expect(response?.status()).toBe(200);
    await expect(page.locator("main h1")).toBeVisible();
    // Paint timing can be delivered a frame after load on these small pages.
    await page.waitForFunction(() => performance.getEntriesByName("first-contentful-paint").length > 0);
    const timing = await page.evaluate(() => {
      const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming;
      const paint = performance.getEntriesByName("first-contentful-paint")[0].startTime;
      return { paint, load: nav.loadEventEnd, firstByte: nav.responseStart, bytes: nav.transferSize };
    });
    const description = JSON.stringify(timing);
    testInfo.annotations.push({ type: "slow-connection-ms", description });
    // A cached or unthrottled response would give a misleading pass.
    expect(timing.bytes, description).toBeGreaterThan(0);
    expect(timing.firstByte, description).toBeGreaterThanOrEqual(350);
    expect(timing.paint, description).toBeGreaterThan(0);
    expect(timing.load, description).toBeGreaterThan(0);
    expect(timing.paint, description).toBeLessThan(budget.paint);
    expect(timing.load, description).toBeLessThan(budget.load);
  });
}

test("hovered links are prerendered, /projects included", async ({ page, request }) => {
  const rules = await request.get("/speculation-rules");
  expect(rules.headers()["content-type"]).toBe("application/speculationrules+json");
  const session = await page.context().newCDPSession(page);
  const speculations: { action: string; path: string }[] = [];
  const record = (event: { key: { action: string; url: string } }) =>
    speculations.push({ action: event.key.action, path: new URL(event.key.url).pathname });
  session.on("Preload.prerenderStatusUpdated", record);
  await session.send("Preload.enable");
  const response = await page.goto("/about");
  expect(response?.headers()["speculation-rules"]).toBe('"/speculation-rules"');
  for (const path of ["/projects", "/resume"]) {
    await page.hover(`nav a[href="${path}"]`);
    await expect.poll(() => speculations.some((item) => item.path === path)).toBe(true);
  }
  expect(speculations).toContainEqual({ action: "Prerender", path: "/resume" });
  expect(speculations).toContainEqual({ action: "Prerender", path: "/projects" });
  // Chromium never activates a prerender while DevTools is attached
  // (PrerenderingDisabledByDevTools), so assert the prefetched response is what loads.
  await page.click('nav a[href="/resume"]');
  await expect(page).toHaveURL(/\/resume$/);
  expect(await page.evaluate(() => (performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming & { deliveryType: string })
    .deliveryType)).toBe("navigational-prefetch");
});

test("revisiting a page within the cache window is served from browser HTTP cache", async ({ page }) => {
  await page.goto("/contact", { waitUntil: "networkidle" });
  await page.goto("/shop", { waitUntil: "networkidle" });

  // Navigate back to /contact via goto (not reload, which forces revalidation).
  await page.goto("/contact", { waitUntil: "networkidle" });
  const nav = await page.evaluate(() => {
    const entry = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming;
    return { transferSize: entry.transferSize, encodedBodySize: entry.encodedBodySize };
  });
  expect(nav.encodedBodySize).toBeGreaterThan(0);
  expect(nav.transferSize).toBe(0);
});
