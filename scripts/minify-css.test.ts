import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it, expect } from "vitest";
import { minifyCss, pageStyles } from "./minify-css.mjs";

describe("minifyCss", () => {
  it("strips comments and redundant whitespace while removing trailing semicolons", () => {
    const css = "/* header */\nbody {\n  margin: 0;\n  padding: 14px 8px;\n}\n";
    expect(minifyCss(css)).toBe("body{margin:0;padding:14px 8px}");
  });

  it("preserves string literals including spaces and CSS escapes", () => {
    const css = `.crumbs li + li::before { content: " \\00bb  "; }\n.sheet li::before { content: "\\2022"; }\nbody { font: 16px/1.4 "Times New Roman", Times, serif; }`;
    const out = minifyCss(css);
    expect(out).toContain('content:" \\00bb  "');
    expect(out).toContain('content:"\\2022"');
    expect(out).toContain('font:16px/1.4 "Times New Roman",Times,serif');
  });

  it("does not strip comment-like sequences inside quoted strings", () => {
    expect(minifyCss('.a { content: "/* keep */"; }')).toBe('.a{content:"/* keep */"}');
  });

  it("preserves spaces in @media queries, calc(), and descendant pseudo-classes", () => {
    const css = "@media screen and (max-width: 680px) { .nav :focus-visible { width: calc(100% - 10px); } }";
    expect(minifyCss(css)).toBe("@media screen and (max-width:680px){.nav :focus-visible{width:calc(100% - 10px)}}");
  });

  it("is idempotent and measurably shrinks public/retro.css without introducing </", () => {
    const raw = readFileSync(join(__dirname, "..", "public", "retro.css"), "utf8").replace(/\r\n/g, "\n").trim();
    const min = minifyCss(raw);
    expect(min.length).toBeLessThan(raw.length);
    expect(raw.length - min.length).toBeGreaterThan(1000);
    expect(minifyCss(min)).toBe(min);
    expect(min).not.toContain("</");
  });
});

describe("pageStyles", () => {
  it("retains shared rules, the cascade and quoted strings across CRLF boundaries", () => {
    const source = [
      'a { content: "/* @routes /shop */"; }',
      "/* @routes / /shop */", ".promo { color: red; }",
      "/* @routes /shop */", ".detail { color: blue; }",
      "/* @routes * */", "a { color: black; }",
    ].join("\r\n");
    const styles = pageStyles(source, ["/", "/shop", "/resume"]);
    expect(styles[""]).toBe('a{content:"/* @routes /shop */"}a{color:black}');
    expect(styles["/resume"]).toBe(styles[""]);
    expect(styles["/"]).toContain(".promo{color:red}a{color:black}");
    expect(styles["/shop"]).toContain(".promo{color:red}.detail{color:blue}a{color:black}");
  });

  it("fails the build on malformed markers, unknown paths, empty styles or raw closing tags", () => {
    for (const comment of ["/* @routes  */", "/* @routes shop */", "/* @routes /typo */"]) {
      expect(() => pageStyles(`body{}\n${comment}`, ["/shop"])).toThrow(/CSS route/);
    }
    expect(() => pageStyles("", ["/"])).toThrow(/inline CSS/);
    expect(() => pageStyles('a{content:"</style>"}', ["/"])).toThrow(/inline CSS/);
  });

  it("keeps large components off unrelated pages and the error page", () => {
    const raw = readFileSync(join(__dirname, "..", "public", "retro.css"), "utf8");
    const styles: Record<string, string> = pageStyles(raw, ["/", "/about", "/projects", "/shop", "/resume", "/contact"]);
    for (const [path, css] of Object.entries(styles)) {
      expect(css.includes(".burner-chart")).toBe(path === "/projects");
      expect(css.includes(".tcg-shop")).toBe(path === "/shop");
      expect(css.includes(".sheet .name")).toBe(path === "/resume");
      expect(css).toContain(".site-name");
      expect(css.length).toBeLessThan(minifyCss(raw).length);
    }
  });
});
