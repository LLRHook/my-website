import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it, expect } from "vitest";
import { minifyCss } from "./minify-css.mjs";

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
