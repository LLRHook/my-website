import { test, expect } from "@playwright/test";

// Chromium only: Preload events and request sizes need CDP and Blink.
test.skip(({ browserName }) => browserName !== "chromium", "Chromium only");

// Cold-load budgets against the local production server (`next start` sends HTML
// uncompressed and static files gzipped; production brotli is smaller). Lowered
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
    expect(rows.length, JSON.stringify(rows)).toBeLessThanOrEqual(budget.requests);
    expect(total, JSON.stringify(rows)).toBeLessThanOrEqual(budget.bytes);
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
