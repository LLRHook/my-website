import { describe, it, expect } from "vitest";
import { homeBody, aboutBody, projectsBody, resumeBody, shopBody, contactBody, notFoundBody, tokenBurner, formatTokens, formatUsd, formatDay } from "./pages";
import type { TokenStats } from "./tokenStats";
import type { RepoSummary } from "./types";

const repo = (overrides: Partial<RepoSummary> = {}): RepoSummary => ({ id: 1, name: "demo-project", owner: "owner", description: "A project", htmlUrl: "https://github.com/owner/demo-project", homepage: null, language: "Go", stars: 3, pushedAt: "2026-01-01T00:00:00Z", ...overrides });

describe("page bodies", () => {
  it("offers all three examples even without repository data or a usage snapshot", () => {
    expect(homeBody()).toContain('href="/projects#workbench"');
    const empty = projectsBody([]);
    expect(empty).toContain('class="notice"');
    for (const html of [empty, projectsBody([repo()], stats())]) {
      expect(html.match(/<article>/g)).toHaveLength(3);
      expect(html.match(/<summary tabindex="0">/g)).toHaveLength(6);
      expect(html).toContain('id="workbench" tabindex="-1"');
      for (const name of ["sre-observability-lab", "image-to-pdf-converter", "quizme"]) {
        expect(html.split(`<details name="${name}">`)).toHaveLength(3);
        expect(html).toContain(`href="https://github.com/LLRHook/${name}"`);
      }
      expect(html).not.toMatch(/<script|<form| onclick=| style=/);
    }
  });
  it("renders the presented list as a table with no game markup", () => {
    const html = projectsBody([repo({ name: "my-website", owner: "LLRHook", homepage: "javascript:bad" }), repo({ id: 2, name: 'quote"&', description: "<tag>" })]);
    expect(html).toContain(">This home page</a>");
    expect(html).toContain("&lt;tag&gt;");
    expect(html).not.toContain(">demo</a>");
    expect(html).not.toMatch(/id="game"|data-button|<canvas|<button/);
  });
  it("escapes malicious project descriptions", () => {
    const html = projectsBody([repo({ description: "<img src=x onerror=alert(1)>" })]);
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
    expect(html).not.toContain("<img");
  });
  it("filters missing or whitespace-only descriptions, invalid htmlUrl, and profile repos case-insensitively", () => {
    const html = projectsBody([
      repo({ name: "hidden", description: null }),
      repo({ id: 2, name: "blank", description: "   " }),
      repo({ id: 3, name: "bad-url", htmlUrl: "javascript:alert(1)" }),
      repo({ id: 4, name: "OWNER" }),
      repo({ id: 5 }),
    ]);
    expect(html).not.toContain(">hidden<");
    expect(html).not.toContain(">blank<");
    expect(html).not.toContain(">bad-url<");
    expect(html).not.toContain(">OWNER<");
    expect(html).toContain(">demo-project<");
  });
  it("renders a dash when pushedAt is empty and reuses pre-rendered burner HTML", () => {
    const html = projectsBody([repo({ pushedAt: "" })], null, '<section id="cached-burner"></section>');
    expect(html).toContain('<section id="cached-burner"></section>');
    expect(html).toContain("<td>&mdash;</td></tr>");
    expect(html).not.toContain("<time");
  });
  it("serves the portrait as AVIF and WebP with JPEG fallback in a picture element", () => {
    for (const html of [homeBody(), aboutBody()]) {
      expect(html).toContain('<picture><source type="image/avif" srcset="/victor-profile-120.avif 1x, /victor-profile-240.avif 2x"><source type="image/webp" srcset="/victor-profile-120.webp 1x, /victor-profile-240.webp 2x"><img class="portrait"');
      expect(html).toContain('src="/victor-profile.jpg" width="120" height="120"');
    }
  });
  it("sorts newest projects first", () => {
    const html = projectsBody([repo({ name: "older" }), repo({ name: "newer", pushedAt: "2026-10-01T00:00:00Z" })]);
    expect(html.indexOf(">newer<")).toBeLessThan(html.indexOf(">older<"));
  });
  it.each(["https://example.com", "http://example.com", "javascript:alert(1)", "/relative", ""])("limits demo links to HTTP(S): %s", (homepage) => {
    expect(projectsBody([repo({ homepage })]).includes(">demo</a>")).toBe(/^https?:\/\//.test(homepage));
  });
  it("renders the empty notice and GitHub links", () => {
    expect(projectsBody([])).toContain('class="notice"');
    expect(projectsBody([])).toContain("github.com/LLRHook");
  });
  it("makes the repository table a named keyboard scroll target", () => {
    expect(projectsBody([repo()])).toContain('<div class="table-wrap" role="region" aria-labelledby="repositories-caption" tabindex="0"><table class="projects"><caption id="repositories-caption">Public repositories</caption>');
  });
  it.each([homeBody, aboutBody, () => projectsBody([repo()]), resumeBody, shopBody, contactBody, notFoundBody])("contains no script tags: %s", (body) => {
    expect(body()).not.toContain("<script");
  });
  it("marks up the home page as a WebSite and Victor as a Person", () => {
    const html = homeBody();
    expect(html).toContain('itemtype="https://schema.org/WebSite"');
    expect(html).toContain('itemtype="https://schema.org/Person"');
    expect(html).toContain('<meta itemprop="name" content="Victor Ivanov">');
    expect(html).toContain('<link itemprop="sameAs" href="https://github.com/LLRHook">');
    expect(html).toContain('<link itemprop="sameAs" href="https://www.linkedin.com/in/victorivanovofficial/">');
    expect(html).not.toContain('itemprop="sameAs" href="mailto:');
  });
  it("marks up About as a ProfilePage whose main entity is Victor", () => {
    expect(aboutBody()).toMatch(/itemtype="https:\/\/schema\.org\/ProfilePage"><div itemprop="mainEntity" itemscope itemtype="https:\/\/schema\.org\/Person"/);
  });
  it("lays the resume out like the one-page application resume", () => {
    const resume = resumeBody();
    expect(resume).toContain('<article class="sheet" aria-label="Resume of Victor Ivanov"><h2 class="name">VICTOR IVANOV</h2>');
    const sections = [...resume.matchAll(/<h3>([^<]+)<\/h3>/g)].map((match) => match[1]);
    expect(sections).toEqual(["TECHNICAL SKILLS", "EXPERIENCE", "FULL-STACK ENGINEERING PRACTICUM", "SELECTED PROJECTS", "EDUCATION"]);
    expect(resume).toContain('<h4 class="job">Senior Backend Engineer | Paradigm Testing | Remote | <span class="dates">May 2024–Oct 2026</span></h4>');
    expect(resume).not.toMatch(/style=/);
  });
  it("links the downloadable resume PDF", () => {
    expect(resumeBody()).toContain('<a href="/Victor_Ivanov_Resume.pdf" download>');
  });
  it("keeps home, about, and resume aligned on work history, clearance, and general location", () => {
    const home = homeBody();
    const about = aboutBody();
    const resume = resumeBody();
    // Home and About keep a state-level location; the resume shows Sterling, VA (owner, 2026-11-27).
    for (const html of [home, about]) expect(html).not.toContain("Sterling");
    for (const html of [home, about, resume]) {
      expect(html).not.toContain("Expected December 2027");
      expect(html).not.toContain("Systems &amp; Architecture");
      expect(html).not.toMatch(/eligib/i);
      expect(html).not.toContain("2022 to present");
      expect(html).not.toContain("May 2024 to present");
      expect(html).not.toContain("May 2024 – present");
      expect(html).not.toContain("alongside remote backend work");
      expect(html).not.toContain("while continuing remote architecture");
    }
    expect(home).toContain('href="/about#history"');
    expect(home).toContain("SCCI");
    expect(home).toContain("2022 to October 2026");
    expect(home).toContain("Rust");
    expect(home).not.toContain("\u2014");

    expect(about).toContain('id="history"');
    expect(about).toContain("Active DoD Secret clearance");
    expect(about).toContain("May 2024 to October 2026");
    for (const topic of ["SCCI", "Paradigm Testing", "Revature", "Artificial Intelligence", "UMBC", "Billington", "Linky", "Citybase", "Appshot", "Retrocast", "Fix YouTube", "Rust", "tcg-order-printer"]) {
      expect(about).toContain(topic);
    }
    expect(about).not.toContain("\u2014");
    expect(about).not.toContain("Tools I use");
    expect(about).not.toContain("conference-photo.jpg");
    expect(about).not.toContain("At the podium");

    expect(resume).toContain("Active DoD Secret Clearance");
    expect(resume).toContain("Sterling,&nbsp;VA");
    expect(resume).toContain("(SCCI) | Dahlgren,&nbsp;VA | ");
    expect(resume).toContain("Secret-cleared");
    expect(resume).toContain("U.S. Citizen");
    expect(resume).toContain("Southeastern Computer Consultants, Inc. (SCCI)");
    expect(resume).toContain("Oct 2026–Present");
    expect(resume).toContain("May 2024–Oct 2026");
    expect(resume).not.toContain("May 2024–Present");
    expect(resume).toContain("Artificial Intelligence");
    expect(resume).toContain("in progress");
    expect(resume).toContain("Updated November 2026.");
    for (const project of ["Linky", "Billington", "Citybase", "Fix YouTube"]) expect(resume).toContain(project);
    expect(resume).not.toContain("MailIt");
    expect(resume).not.toContain("Vantage");
    expect(resume).not.toMatch(/\d{3}-\d{3}-\d{4}/);
    expect(resume).not.toContain("\u2014");

    // Dedicated TCG Shop page features GoStopTCG, stocked games, and both storefronts.
    const shop = shopBody();
    expect(shop).toContain("GoStopTCG Shop");
    expect(shop).toContain('id="storefronts"');
    expect(shop).toContain('href="https://www.tcgplayer.com/search/all/product?seller=161abc55&amp;view=grid"');
    expect(shop).toContain('href="https://www.cardtrader.com/en-US/users/victor-ivanov"');
    expect(shop).toContain("tcg-order-printer");
    expect(shop).not.toMatch(/style=/);
    expect(shop).not.toContain("\u2014");
  });
});

const usage = (input: number, output: number, cacheWrite: number, cacheRead: number, costUsd: number) =>
  ({ tokens: { input, output, cacheWrite, cacheRead, total: input + output + cacheWrite + cacheRead }, costUsd });
const stats = (): TokenStats => ({
  asOf: "2026-10-14", since: "2026-08-10", pricesAsOf: "2026-10-14",
  lifetime: usage(1_000_000, 500_000, 2_000_000, 6_946_966_483, 4086.16),
  last30: usage(900_000, 400_000, 1_000_000, 5_000_000_000, 2384.73),
  byTool: { claudeCode: usage(400_000, 300_000, 2_000_000, 4_929_768_469, 3289.01), codex: usage(600_000, 200_000, 0, 2_017_198_014, 797.15) },
  byModel: [{ model: "Claude Opus 5.5", tokens: 2_699_097_757, share: 0.3885 }, { model: "<b>x</b>", tokens: 5, share: 0.004 }],
  daily: Array.from({ length: 90 }, (_, index) => {
    const date = new Date(Date.UTC(2026, 6, 17 + index)).toISOString().slice(0, 10);
    return { date, tokens: date === "2026-09-24" ? 595_038_554 : index % 2 ? 1000 : 0, costUsd: date === "2026-09-24" ? 412.5 : 0.01 };
  }),
});

describe("token burner", () => {
  it("formats tokens, money and days for people", () => {
    expect([6_950_384_905, 5_322_808_973, 2_700_000_000, 12_345, 999, 999_600, 1_000_000, 1_234_000_000_000].map(formatTokens))
      .toEqual(["6.95B", "5.32B", "2.70B", "12.3K", "999", "1.00M", "1.00M", "1,234B"]);
    expect([4086.16, 99.5, 0.004].map(formatUsd)).toEqual(["$4,086", "$99.50", "$0.00"]);
    expect(formatDay("2026-08-01")).toBe("Aug 1, 2026");
  });
  it("renders the four stat groups at the top of /projects", () => {
    const html = projectsBody([repo()], stats());
    expect(html.indexOf('id="burner"')).toBeLessThan(html.indexOf('class="projects"'));
    for (const text of ["Lifetime", "6.95B tokens", "since Aug 10, 2026", "Last 30 days", "5.00B tokens", "API-equivalent cost", "$4,086", "Oct 14, 2026",
      "Claude Code: 4.93B tokens (71%), $3,289", "Codex: 2.02B tokens (29%), $797", "Claude Opus 5.5", "2.70B &middot; 39%"]) expect(html).toContain(text);
  });
  it("draws bars and the daily chart as SVG attributes with titles, never inline styles", () => {
    const html = tokenBurner(stats());
    expect(html).not.toMatch(/style=/);
    expect(html).not.toContain("<script");
    expect(html).toContain('<rect class="model" x="0" y="0" width="38.85" height="10"><title>Claude Opus 5.5: 39% of all tokens</title></rect>');
    expect(html).toContain('<rect class="claude" x="0" y="0" width="70.97" height="10">');
    expect(html).toContain('<rect class="codex" x="70.97" y="0" width="29.03" height="10">');
    // The busiest day is full height; zero days draw nothing but stay in the table.
    expect(html).toContain('<path d="M276 0h3V120h-3Z"><title>Sep 24, 2026: 595M tokens, $413</title></path>');
    expect(html.match(/<path d=/g)).toHaveLength(45);
    expect(html.match(/<tr><td><time/g)).toHaveLength(90);
    expect(html).toContain('aria-label="Daily tokens from Jul 17, 2026 to Oct 14, 2026; the busiest day was Sep 24, 2026 with 595M tokens."');
  });
  it("escapes model names", () => {
    const html = tokenBurner(stats());
    expect(html).toContain("&lt;b&gt;x&lt;/b&gt;");
    expect(html).not.toContain("<b>x</b>");
  });
  it("keeps every active day selectable and fits 90 full bars and rows in the panel budget", () => {
    const sample = stats();
    const [first, ...rest] = sample.daily;
    first.tokens = 2;
    for (const day of rest) day.tokens = 12_345_678;
    const html = tokenBurner(sample);
    expect(html.match(/<path d=/g)).toHaveLength(90);
    expect(html).toContain('<path d="M0 119h3V120h-3Z"><title>Jul 17, 2026: 2 tokens, $0.01</title>');
    expect(html).toContain('<path d="M356 0h3V120h-3Z"><title>Oct 14, 2026: 12.3M tokens, $0.01</title>');
    expect(Buffer.byteLength(html)).toBeLessThan(18_000);
    for (const day of sample.daily) day.tokens = 0;
    const empty = tokenBurner(sample);
    expect(empty).not.toMatch(/<path |NaN|Infinity/);
    expect(empty.match(/<tr><td><time/g)).toHaveLength(90);
  });
  it("makes the daily table a named keyboard scroll target", () => {
    expect(tokenBurner(stats())).toMatch(/<div class="table-wrap" role="region" aria-labelledby="daily-caption" tabindex="0"><nav [^>]+>.*?<\/nav><table class="projects"><caption id="daily-caption">Tokens per day<\/caption>/);
  });
  it("links to the filtered work list and activity with the pre-rendered panel", () => {
    const snapshot = stats();
    const html = projectsBody([repo(), repo({ name: "owner" }), repo({ description: null })], snapshot, tokenBurner(snapshot));
    expect(aboutBody()).toContain('href="/projects#repositories"');
    expect(html).toContain('href="#repositories">Repositories (1)</a>');
    for (const [, id] of html.matchAll(/href="#([^"]+)"/g)) {
      expect(html.split(`id="${id}" tabindex="-1"`)).toHaveLength(2);
    }
    const empty = projectsBody([], snapshot);
    expect(empty).toContain('href="#repositories">Repositories</a>');
    expect(empty).toContain('id="repositories"');
    expect(empty).toContain('class="notice"');
    expect(empty).toContain('href="#activity"');
  });
  it("groups every ISO day once across New Year and leap day, including partial and idle months", () => {
    const snapshot = stats();
    snapshot.daily = Array.from({ length: 90 }, (_, i) => {
      const date = new Date(Date.UTC(2023, 11, 3 + i)).toISOString().slice(0, 10);
      return { date, tokens: date.startsWith("2024-01") ? 0 : 2, costUsd: 0 };
    });
    snapshot.asOf = "2024-03-01";
    const html = tokenBurner(snapshot);
    expect([...html.matchAll(/<time>(.*?)<\/time>/g)].map(match => match[1])).toEqual(snapshot.daily.map(day => day.date));
    const months = ["2023-12", "2024-01", "2024-02", "2024-03"];
    expect([...html.matchAll(/href="#usage-([^"]+)"/g)].map(match => match[1])).toEqual(months);
    const groups = [...html.matchAll(/<tbody><tr><th colspan="3" scope="rowgroup" id="usage-([^"]+)" tabindex="-1">([^<]+)/g)];
    expect(groups.map(match => match[1])).toEqual(months);
    expect(groups.map(match => match[2])).toEqual([
      "Dec 3–31, 2023 · 58 tokens · ", "Jan 1–31, 2024 · 0 tokens · ",
      "Feb 1–29, 2024 · 58 tokens · ", "Mar 1, 2024 · 2 tokens · ",
    ]);
    expect(html).toContain("<time>2024-02-29</time><td>2<td>$0.00");
    expect(html.match(/href="#months"/g)).toHaveLength(4);
  });
  it("omits the panel without a valid snapshot and keeps the table", () => {
    expect(tokenBurner(null)).toBe("");
    const html = projectsBody([repo()]);
    expect(html).not.toContain("Token burner");
    expect(html).not.toMatch(/href="#(activity|burner|months|usage-)/);
    expect(html).toContain('id="repositories"');
    expect(html).toContain('class="projects"');
  });
});
