import { describe, it, expect } from "vitest";
import { esc, page, PAGES, personMicrodata, render } from "./html";
import { SITE_URL } from "./constants";

describe("HTML documents", () => {
  it("renders /projects without scripts and with the JavaScript-free badge", () => {
    const html = page({ path: "/projects", title: "Projects", description: "Projects", body: "" });
    expect(html).not.toContain("<script");
    expect(html).toContain('<span class="badge badge-nojs"><b>100%</b><br>JavaScript free</span>');
  });
  it("escapes all five special characters", () => {
    expect(esc('&<>"\'')).toBe("&amp;&lt;&gt;&quot;&#39;");
  });
  it("renders document metadata without scripts", () => {
    const html = page({ path: "/", title: '<Title & "test">', description: "Description", body: "<h1>Home</h1>" });
    expect(html.startsWith("<!DOCTYPE html>")).toBe(true);
    expect(html).toContain("<title>&lt;Title &amp; &quot;test&quot;&gt;</title>");
    expect(html).toContain(`<link rel="canonical" href="${SITE_URL}/">`);
    expect(html).toContain(`<style>${process.env.STYLE_CSS}</style></head>`);
    expect(html).not.toContain('rel="stylesheet"');
    expect(html).not.toContain("<script");
  });
  it("marks only the current page, renders sidebar links, and adds the site ring", () => {
    const html = page({ path: "/about", title: "About", description: "About", body: "" });
    expect(html.match(/aria-current=/g)).toHaveLength(1);
    expect(html).toContain('<strong aria-current="page">About Me</strong>');
    for (const item of PAGES.filter((item) => item.path !== "/about")) {
      expect(html).toContain(`<a href="${item.path}">${item.label}</a>`);
    }
    expect(html).toContain('class="sidebar"');
    expect(html).toContain('class="odometer"');
    expect(html).toContain('class="webring"');
    expect(html).toContain("TCGplayer Shop");
    expect(html).toContain("CardTrader Shop");
  });
  it("emits share-card and indexing metadata", () => {
    const html = page({ path: "/", title: "Home", description: "Home", body: "" });
    expect(html).toContain('<meta name="robots" content="index,follow,max-image-preview:large">');
    expect(html).toContain(`<meta property="og:image" content="${SITE_URL}/og-image.png">`);
    expect(html).toContain('<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">');
    expect(html).toContain('<meta name="twitter:card" content="summary_large_image">');
    expect(html).toContain('<meta property="og:type" content="website">');
    expect(html).not.toContain('class="crumbs"');
  });
  it("gives subpages breadcrumbs and About a profile type", () => {
    const html = page({ path: "/about", title: "About", description: "About", body: "" });
    expect(html).toContain('<nav class="crumbs" aria-label="Breadcrumb">You are here: <ol itemscope itemtype="https://schema.org/BreadcrumbList">');
    expect(html).toContain('<a itemprop="item" href="/"><span itemprop="name">Home</span></a><meta itemprop="position" content="1">');
    expect(html).toContain('<span itemprop="name">About Me</span><meta itemprop="position" content="2">');
    expect(html).toContain('<meta property="og:type" content="profile">');
  });
  it("links Victor's profiles with rel=me", () => {
    const html = page({ path: "/", title: "Home", description: "Home", body: "" });
    expect(html).toContain('href="https://github.com/LLRHook" rel="me"');
    expect(html).toContain('href="https://www.linkedin.com/in/victorivanovofficial/" rel="me"');
  });
  it("gives every page a unique title and description", () => {
    expect(new Set(PAGES.map((item) => item.title)).size).toBe(PAGES.length);
    expect(new Set(PAGES.map((item) => item.description)).size).toBe(PAGES.length);
  });
  it("keeps unknown pages out of the index", () => {
    const html = page({ path: "", title: "Page not found", description: "Missing", body: "" });
    expect(html).toContain('<meta name="robots" content="noindex">');
    expect(html).not.toContain('rel="canonical"');
    expect(html).not.toContain('property="og:url"');
  });
  it("escapes Person microdata attributes and uses state-level address", () => {
    const microdata = personMicrodata('itemprop="mainEntity"');
    expect(microdata).toMatch(/^<div itemprop="mainEntity" itemscope itemtype="https:\/\/schema\.org\/Person"/);
    expect(microdata).toContain('<meta itemprop="name" content="University of Maryland, Baltimore County">');
    expect(microdata).toContain('<meta itemprop="name" content="Southeastern Computer Consultants, Inc. (SCCI)">');
    expect(microdata).not.toContain('itemprop="worksFor" itemscope itemtype="https://schema.org/Organization"><meta itemprop="name" content="Paradigm Testing">');
    expect(microdata).toContain('<meta itemprop="addressRegion" content="VA">');
    expect(microdata).not.toContain("Sterling");
  });
  it("keeps city-level location out of page metadata and dates the resume", () => {
    for (const item of PAGES) expect(item.description).not.toContain("Sterling");
    expect(PAGES.find((item) => item.path === "/resume")?.description).toContain("November 2026");
  });
  it("returns the supplied status, HTML content type, and optional extra headers", async () => {
    const response = render("/contact", "<h1>Contact</h1>", 202, {
      "cache-control": "public, max-age=300, stale-while-revalidate=86400",
    });
    expect(response.status).toBe(202);
    expect(response.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(response.headers.get("cache-control")).toBe("public, max-age=300, stale-while-revalidate=86400");
    expect(await response.text()).toContain("<h1>Contact</h1>");
  });
});
