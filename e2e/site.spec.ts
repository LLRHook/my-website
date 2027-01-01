import { test, expect, type Page } from "@playwright/test";
import { PAGES } from "../app/lib/html";
import { SITE_URL } from "../app/lib/constants";

async function expectPageStyle(page: Page, policy?: string) {
  const hash = await page.locator("head style").evaluate(async (element) => btoa(String.fromCharCode(
    ...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(element.textContent!))))));
  expect(policy).toContain(`style-src 'sha256-${hash}'`);
}

for (const item of PAGES) {
  test(`${item.label}: HTML, navigation, CSP and narrow layout`, async ({ page }) => {
    const stylesheets: string[] = [];
    page.on("request", (request) => { if (request.resourceType() === "stylesheet") stylesheets.push(request.url()); });
    const response = await page.goto(item.path);
    expect(response?.status()).toBe(200);
    expect(response?.headers()["content-type"]).toContain("text/html");
    const policy = response?.headers()["content-security-policy"];
    expect(policy).toMatch(/script-src https?:\/\/[^/; ]+\/speculation-rules;/);
    const cacheControl = response?.headers()["cache-control"] ?? "";
    if (item.path === "/projects") {
      expect(cacheControl).toMatch(/public, max-age=(?:300|60|30), stale-while-revalidate=/);
    } else {
      expect(cacheControl).toContain("public, max-age=300, stale-while-revalidate=86400");
    }
    await expect(page.locator("h1")).toHaveCount(1);
    await expect(page.locator("h1")).toBeVisible();
    await expect(page.locator("script")).toHaveCount(0);
    // The stylesheet is inlined and allowed by its CSP hash: no CSS request, styles applied.
    await expect(page.locator('link[rel="stylesheet"]')).toHaveCount(0);
    await expect(page.locator("head style")).toHaveCount(1);
    await expectPageStyle(page, policy);
    expect(await page.locator(".site-name").evaluate((element) => getComputedStyle(element).textAlign)).toBe("center");
    expect(stylesheets).toEqual([]);
    await expect(page.locator('nav[aria-label="Site"] [aria-current="page"]')).toHaveText(item.label);
    await expect(page.locator(".webring")).toBeVisible();
    await page.setViewportSize({ width: 320, height: 700 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    if (item.path === "/projects") await expect(page.getByRole("table", { name: "Public repositories" }).or(page.locator(".notice"))).toBeVisible();
  });
}

test("public photos are cached and the retired game bundle is gone", async ({ request }) => {
  expect((await request.get("/game/main.js")).status()).toBe(404);
  const photo = await request.get("/victor-profile.jpg");
  expect(photo.status()).toBe(200);
  expect(photo.headers()["cache-control"]).toContain("max-age=86400");
  const avif = await request.get("/victor-profile-120.avif");
  expect(avif.status()).toBe(200);
  expect(avif.headers()["content-type"]).toContain("image/avif");
  expect(avif.headers()["cache-control"]).toContain("max-age=86400");
});

// A WebKit build without the platform AVIF decoder must choose WebP.
// Check actual codec support separately from the picture element's choice.
async function portraitFormat(page: import("@playwright/test").Page) {
  const avif = await page.evaluate(async () => {
    const probe = new Image();
    probe.src = "/victor-profile-120.avif";
    try {
      await probe.decode();
      return probe.naturalWidth === 120;
    } catch {
      return false;
    }
  });
  if (page.context().browser()?.browserType().name() === "chromium") expect(avif).toBe(true);
  return avif ? "avif" : "webp";
}

test("home and about serve the optimized portrait at display size without layout shift", async ({ page }) => {
  for (const path of ["/", "/about"]) {
    const imageResponses: { url: string; contentType: string; cacheControl: string }[] = [];
    const listener = (res: import("@playwright/test").Response) => {
      if (res.url().includes("/victor-profile")) {
        imageResponses.push({
          url: new URL(res.url()).pathname,
          contentType: res.headers()["content-type"] ?? "",
          cacheControl: res.headers()["cache-control"] ?? "",
        });
      }
    };
    page.on("response", listener);
    await page.goto(path, { waitUntil: "networkidle" });
    page.off("response", listener);

    const img = page.locator("img.portrait");
    await expect(img).toBeVisible();
    const metrics = await img.evaluate((el: HTMLImageElement) => ({
      complete: el.complete,
      currentSrc: new URL(el.currentSrc).pathname,
      naturalWidth: el.naturalWidth,
      width: el.getBoundingClientRect().width,
      height: el.getBoundingClientRect().height,
    }));
    expect(metrics.complete).toBe(true);
    const format = await portraitFormat(page);
    expect(metrics.currentSrc).toBe(`/victor-profile-120.${format}`);
    expect(metrics.naturalWidth).toBe(120);
    expect(metrics.width).toBe(124); // 120px image + 2px border on each side
    expect(metrics.height).toBe(124);
    if (imageResponses.length > 0) {
      expect(imageResponses[0].contentType).toContain(`image/${format}`);
      expect(imageResponses[0].cacheControl).toContain("max-age=86400");
    }
  }
});

test("high-DPI viewports fetch the 2x optimized portrait", async ({ browser }) => {
  const context = await browser.newContext({ deviceScaleFactor: 2 });
  const page = await context.newPage();
  try {
    const responsePromise = page.waitForResponse((res) => /\/victor-profile-240\.(avif|webp)$/.test(res.url()));
    await page.goto("/", { waitUntil: "networkidle" });
    const response = await responsePromise;
    expect(response.status()).toBe(200);
    const format = await portraitFormat(page);
    expect(response.headers()["content-type"]).toContain(`image/${format}`);
    const currentSrc = await page.locator("img.portrait").evaluate((el: HTMLImageElement) => new URL(el.currentSrc).pathname);
    expect(currentSrc).toBe(`/victor-profile-240.${format}`);
  } finally {
    await context.close();
  }
});

test("retired personal routes redirect to TCG Shop", async ({ page }) => {
  for (const oldPath of ["/interests", "/off-the-clock"]) {
    await page.goto(oldPath);
    await expect(page).toHaveURL(/\/shop$/);
  }
});
test("unknown routes return a readable 404", async ({ page }) => {
  const response = await page.goto("/nope");
  expect(response?.status()).toBe(404);
  await expectPageStyle(page, response?.headers()["content-security-policy"]);
  await expect(page.getByRole("link", { name: "Back to the home page" })).toHaveAttribute("href", "/");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex");
  await expect(page.locator('link[rel="canonical"]')).toHaveCount(0);
  for (const path of ["/Projects", "/SHOP"]) {
    const mixed = await page.goto(path);
    expect(mixed?.status()).toBe(404);
    await expectPageStyle(page, mixed?.headers()["content-security-policy"]);
  }
});
test("resume PDF remains available", async ({ request }) => {
  expect((await request.get("/Victor_Ivanov_Resume.pdf")).status()).toBe(200);
});
test("reduced motion stops the marquee", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  expect(await page.locator(".marquee span").evaluate((element) => getComputedStyle(element).animationName)).toBe("none");
  const marquee = await page.locator(".marquee span").evaluate((element) => ({ height: element.clientHeight, lineHeight: parseFloat(getComputedStyle(element).lineHeight) }));
  expect(marquee.height).toBe(marquee.lineHeight);
});
test("sitemap lists all six pages", async ({ request }) => {
  const response = await request.get("/sitemap.xml");
  expect(response.status()).toBe(200);
  const xml = await response.text();
  expect(xml.match(/<loc>/g)).toHaveLength(6);
  for (const item of PAGES) expect(xml).toContain(`<loc>${SITE_URL}${item.path}</loc>`);
  expect(xml.match(/<lastmod>/g)).toHaveLength(6);
});
test("favicon set is served and linked", async ({ page, request }) => {
  for (const [path, type] of [["/favicon.svg", "image/svg+xml"], ["/favicon.ico", "image/"], ["/apple-touch-icon.png", "image/png"]]) {
    const response = await request.get(path);
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toContain(type);
  }
  await page.goto("/");
  for (const href of ["/favicon.ico", "/favicon.svg"]) await expect(page.locator(`link[rel="icon"][href="${href}"]`)).toHaveCount(1);
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute("href", "/apple-touch-icon.png");
});
test("home and about carry Person structured data and the work history section", async ({ page }) => {
  for (const path of ["/", "/about"]) {
    await page.goto(path);
    await expect(page.locator('[itemtype="https://schema.org/Person"] > meta[itemprop="name"]')).toHaveAttribute("content", "Victor Ivanov");
    await expect(page.locator("main")).not.toContainText("Sterling");
  }
  await expect(page.locator('[itemtype="https://schema.org/ProfilePage"] > [itemprop="mainEntity"]')).toHaveCount(1);
  await expect(page.getByRole("heading", { name: "Work and project history" })).toBeVisible();
});
test("share card is served at 1200x630 and subpages show breadcrumbs", async ({ page, request }) => {
  const card = await request.get("/og-image.png");
  expect(card.status()).toBe(200);
  expect(card.headers()["content-type"]).toContain("image/png");
  await page.goto("/");
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute("content", `${SITE_URL}/og-image.png`);
  await expect(page.locator("nav.crumbs")).toHaveCount(0);
  await page.goto("/contact");
  await expect(page.locator("nav.crumbs")).toBeVisible();
  await expect(page.locator("nav.crumbs li")).toHaveText(["Home", "Contact"]);
});
test("no page reports a Content Security Policy violation", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
  for (const item of PAGES) {
    await page.goto(item.path);
    await page.waitForLoadState("networkidle");
  }
  expect(errors.filter((text) => /Content Security Policy/i.test(text))).toEqual([]);
});
test("TCG Shop page features GoStopTCG storefronts and games without inline styles", async ({ page }) => {
  await page.goto("/shop");
  const shop = page.locator("section.tcg-shop");
  await expect(page.getByRole("heading", { level: 1, name: "GoStopTCG Shop" })).toBeVisible();
  await expect(shop.getByRole("link", { name: /TCGplayer/ })).toHaveAttribute("href", "https://www.tcgplayer.com/search/all/product?seller=161abc55&view=grid");
  await expect(shop.getByRole("link", { name: /CardTrader/ })).toHaveAttribute("href", "https://www.cardtrader.com/en-US/users/victor-ivanov");
  await expect(page.getByRole("table", { name: "Games stocked at GoStopTCG" })).toBeVisible();
  await expect(page.locator("[style]")).toHaveCount(0);
  expect(await shop.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe("rgb(244, 241, 230)");
});

test("projects shows the token burner panel without inline styles", async ({ page }) => {
  await page.goto("/projects");
  const panel = page.locator("section.burner");
  await expect(panel.getByRole("heading", { name: "Token burner" })).toBeVisible();
  await expect(panel.locator(".burner-stats > div")).toHaveCount(4);
  await expect(panel.locator(".burner-tools li")).toHaveCount(2);
  expect(await panel.locator(".burner-models li").count()).toBeGreaterThan(0);
  await expect(panel.locator(".burner-chart svg[role=img]")).toHaveAttribute("aria-label", /^Daily tokens from /);
  await expect(page.locator("[style]")).toHaveCount(0);
  // Bars take their colour from the stylesheet, so the hashed style-src applied.
  expect(await panel.locator(".burner-chart path").first().evaluate((element) => getComputedStyle(element).fill)).toBe("rgb(0, 255, 0)");
  await panel.getByText("Daily numbers as a table").click();
  const rows = panel.locator("details tbody tr:has(td)");
  await expect(rows).toHaveCount(90);
  expect(await rows.evaluateAll(elements => elements.every(row =>
    row.children.length === 3 && row.querySelector("td:first-child time") &&
    row.children[1].textContent && row.children[2].textContent?.startsWith("$"),
  ))).toBe(true);
  const bars = panel.locator(".burner-chart path");
  expect(await bars.evaluateAll(elements => elements.every(bar => {
    const { x, y, width, height } = (bar as SVGPathElement).getBBox();
    return !!bar.querySelector("title")?.textContent && x >= 0 && x + width <= 360 &&
      width === 3 && y >= 0 && height >= 1 && Math.abs(y + height - 120) < 0.001;
  }))).toBe(true);
  await page.setViewportSize({ width: 320, height: 700 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  expect(await panel.locator(".burner-chart svg").evaluate((element) => element.getBoundingClientRect().width)).toBeLessThanOrEqual(320);
});

test("try both outcomes in each project by keyboard at 320px", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/");
  await page.getByRole("link", { name: "Try three projects" }).press("Enter");
  await expect(page).toHaveURL(/\/projects#workbench$/);
  await expect(page.locator("#workbench")).toBeFocused();
  const cards = page.locator(".bench article");
  await expect(cards).toHaveCount(3);
  const results = [["both read", "67 buyers"], ["7.5 × 3.75", "10 × 5"], ["45 possible", "Both mistakes"]];
  for (const [index, answers] of results.entries()) {
    const card = cards.nth(index);
    for (const [choice, answer] of answers.entries()) {
      await page.keyboard.press("Tab");
      await expect(card.locator("summary").nth(choice)).toBeFocused();
      await page.keyboard.press("Enter");
      const result = card.locator("details[open] p");
      await expect(result).toBeVisible();
      await expect(result).toContainText(answer);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    }
    await page.keyboard.press("Tab");
    await expect(card.getByRole("link")).toBeFocused();
  }
  await expect(page.locator(".bench details[open]")).toHaveCount(3);
});

test("work links lead to history and the public repository list on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto("/about");
  const work = page.getByRole("navigation", { name: "Work", exact: true });
  await work.getByRole("link", { name: "Work and project history" }).press("Enter");
  await expect(page.locator("#history")).toBeFocused();
  await work.getByRole("link", { name: "Public repositories" }).press("Enter");
  await expect(page).toHaveURL(/\/projects#repositories$/);
  const heading = page.getByRole("heading", { name: "Repositories", exact: true });
  await expect(heading).toBeInViewport();
  const repos = page.getByRole("region", { name: "Public repositories" });
  const count = await repos.locator("tbody tr").count();
  const jump = page.getByRole("navigation", { name: "On this page" }).getByRole("link", { name: count ? `Repositories (${count})` : "Repositories" });
  await jump.press("Enter");
  await expect(heading).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(count ? repos : page.locator(".notice a")).toBeFocused();
  if (count) {
    await page.keyboard.press("Tab");
    await expect(repos.getByRole("link").first()).toBeFocused();
  }
});

test("keyboard users can jump to a month and back at 320px", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto("/projects");
  await page.getByRole("link", { name: "Daily activity" }).press("Enter");
  await expect(page.getByRole("heading", { name: "Last 90 days" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.locator(".burner summary")).toBeFocused();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  const region = page.getByRole("region", { name: "Tokens per day" });
  await expect(region).toBeFocused();
  const index = region.getByRole("navigation", { name: "Jump to month" });
  const links = index.getByRole("link");
  const groups = region.locator("tbody");
  const count = await groups.count();
  expect(count).toBeGreaterThanOrEqual(3);
  await expect(links).toHaveCount(count);
  for (let i = 0; i < count; i++) await page.keyboard.press("Tab");
  await expect(links.last()).toBeFocused();
  const group = groups.last();
  const month = (await group.locator("time").first().innerText()).slice(0, 7);
  await expect(links.last()).toHaveAttribute("href", `#usage-${month}`);
  await page.keyboard.press("Enter");
  const target = group.locator('th[scope="rowgroup"]');
  await expect(target).toBeFocused();
  await expect(target).toBeInViewport();
  await expect(group.locator("time").first()).toBeInViewport();
  await page.keyboard.press("Tab");
  await expect(group.getByRole("link", { name: "Months" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(index).toBeFocused();
  await expect(index).toBeInViewport();
  await page.keyboard.press("Tab");
  await expect(links.first()).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  // A shared month fragment must also work on a fresh, initially closed table.
  await page.goto("about:blank");
  await page.goto(`/projects#usage-${month}`);
  await expect(target).toBeInViewport();
  await expect(target).toBeFocused();
});

test("the daily table can be reached and scrolled with the keyboard", async ({ page }) => {
  // At this width the daily table overflows even without live GitHub data.
  await page.setViewportSize({ width: 240, height: 700 });
  await page.goto("/projects");
  const summary = page.getByText("Daily numbers as a table");
  await summary.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");

  const region = page.getByRole("region", { name: "Tokens per day", exact: true });
  await expect(region).toBeFocused();
  expect(await region.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => region.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
  await expect(region).toBeFocused();
});
