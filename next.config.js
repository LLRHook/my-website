/* eslint-disable @typescript-eslint/no-require-imports -- Next config uses CommonJS. */
const { createHash } = require("node:crypto");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { minifyCss } = require("./scripts/minify-css.mjs");

// WebKit checks the header-delivered speculation rules fetch against script-src (Chromium
// does not), so pages allow exactly that URL. It is JSON served with
// nosniff, so it can never run as a script. SITE_ORIGIN overrides the production
// origin for local and CI builds.
const SITE_ORIGIN = process.env.SITE_ORIGIN ?? "https://victorivanov.engineer";
const SCRIPT_SRC = `script-src ${SITE_ORIGIN}/speculation-rules`;

// The stylesheet is minified at build time and inlined in every page, so first paint
// never waits on a CSS request. CSP allows exactly this text through its hash.
const RAW_STYLE_CSS = readFileSync(join(__dirname, "public", "retro.css"), "utf8").replace(/\r\n/g, "\n").trim();
const STYLE_CSS = minifyCss(RAW_STYLE_CSS);
if (STYLE_CSS.includes("</")) {
  throw new Error("public/retro.css must not contain \"</\": it is inlined in a <style> element");
}
const STYLE_HASH = createHash("sha256").update(STYLE_CSS).digest("base64");

const STATIC_PAGE_PATHS = ["/", "/about", "/resume", "/shop", "/contact"];
const ALL_PAGE_PATHS = ["/", "/about", "/projects", "/resume", "/shop", "/contact"];

const securityHeaders = [
  { key: "Content-Security-Policy", value: `default-src 'self'; ${SCRIPT_SRC}; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; img-src 'self'; style-src 'sha256-${STYLE_HASH}'` },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), interest-cohort=()",
  },
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains; preload",
  },
];

const buildCpus = Number(process.env.NEXT_BUILD_CPUS);

/** @type {import('next').NextConfig} */
const nextConfig = {
  devIndicators: false,
  compress: true,
  poweredByHeader: false,
  ...(Number.isInteger(buildCpus) && buildCpus > 0 ? { experimental: { cpus: buildCpus } } : {}),
  env: {
    STYLE_CSS,
  },
  async redirects() {
    return [
      { source: "/interests", destination: "/shop", permanent: true },
      { source: "/off-the-clock", destination: "/shop", permanent: true },
    ];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders,
      },
      // Instant navigation: Chromium prerenders hovered links (see app/speculation-rules).
      ...ALL_PAGE_PATHS.map((source) => ({
        source,
        headers: [{ key: "Speculation-Rules", value: '"/speculation-rules"' }],
      })),
      ...(process.env.NODE_ENV === "production" ? [
        // Short browser cache with background refresh for static HTML pages (FEAT-1791988186).
        // /projects sets its own status-aware Cache-Control in app/projects/route.ts.
        ...STATIC_PAGE_PATHS.map((source) => ({
          source,
          headers: [{
            key: "Cache-Control",
            value: "public, max-age=300, stale-while-revalidate=86400",
          }],
        })),
        {
          source: "/:file*\\.(jpg|webp|avif|png|svg|ico|pdf)",
          headers: [...securityHeaders, {
            key: "Cache-Control",
            value: "public, max-age=86400, stale-while-revalidate=604800",
          }],
        },
      ] : []),
    ];
  },
};

module.exports = nextConfig;
