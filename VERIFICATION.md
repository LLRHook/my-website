# Release verification

This checklist covers the 1990s HTML/CSS home page (FEAT-1790963490): every route
ships HTML and CSS only under one CSP (the Codelings game was removed in
FEAT-1791988181), /projects lists the live GitHub repositories, and the public
route contracts hold.
Run history lives in `CHANGELOG.md` (Verified entries); older evidence is in
`docs/verification-history.md`.

Last verified: 2026-10-14, SHA ff1ce0f (see `CHANGELOG.md` Verified).

## Build and automated checks

1. Record `git rev-parse HEAD` and inspect `git status --short`. Keep unrelated
   user changes out of the release.
2. Use Node 24.15 or later within Node 24 (`.nvmrc`) and the committed npm lockfile.
   On a clean checkout, run `npm ci`.
3. Run `npm run lint` (zero warnings), `npx tsc --noEmit`, `npm test`, and
   `SITE_ORIGIN=http://localhost:3000 npm run build`. The build must work without
   `app/layout.tsx`. `SITE_ORIGIN` must match the origin the E2E
   suite serves, because page CSPs name `<origin>/speculation-rules`.
4. With port 3000 free, run `CI=1 npm run test:e2e`. As in CI, Playwright starts
   the built artifact with `npm run start` on port 3000, retries twice, and stops
   it afterwards.
5. For a deployment, set `PLAYWRIGHT_BASE_URL` to its HTTPS URL and run
   `npx playwright test`. This skips local startup; the production build's CSP
   names `https://victorivanov.engineer`.

### Stage 2 baseline

Counts come from the runners themselves: Vitest's run summary (`npx vitest list`
counts each `it.each` table once) and `npx playwright test --list`. They are
overwritten in place after each green run.

| Layer | Runner | Count | Command (matches `.github/workflows/ci.yml`) |
|---|---|---|---|
| Lint | ESLint 9 | zero warnings | `npm run lint` |
| Types | TypeScript | zero errors | `npx tsc --noEmit` (local only; CI type-checks in `next build`) |
| Unit | Vitest | 96 tests, 6 files | `npm test` |
| Build | Next.js | succeeds | `SITE_ORIGIN=http://localhost:3000 npm run build` |
| E2E | Playwright | 54 listed: 54 run, 0 skip | `CI=1 npm run test:e2e` |

Playwright projects: `chromium` runs every spec; `webkit-mobile` runs the site spec.
Nothing is skipped.

## Acceptance coverage

- All six PAGES paths return 200 and text/html with one visible h1, no script
  tags, and a CSP whose only script source is `<origin>/speculation-rules` (the
  JSON rules file, never executable). `/game/main.js` returns 404. Navigation
  marks only the current page with `aria-current`.
- Public images, icons and the PDF are cached a day with a week of
  stale-while-revalidate in production.
- Inline stylesheet (FEAT-1791849859): every page inlines `public/retro.css` in
  one `<style>` element, requests no stylesheet, and its CSP `style-src` is the
  SHA-256 hash of that text, with no CSP console errors.
- Instant navigation (FEAT-1791849858): every page carries `Speculation-Rules:
  "/speculation-rules"`, served as `application/speculationrules+json`. In Chromium,
  hovering a nav link, /projects included, prerenders that page; the following click loads the speculated response
  (`deliveryType` `navigational-prefetch` under automation, because Chromium
  refuses to activate prerenders while DevTools is attached).
- Performance budget (FEAT-1791849860): `e2e/performance.spec.ts` fails CI
  when a cold load exceeds its budget against the local production server
  (`next start`: HTML uncompressed, static files gzip; headers included):

  | Page | Requests (max) | Bytes (max) | Notes |
  |---|---|---|---|
  | / | 3 | 30,000 | Minified CSS + 1x/2x AVIF/WebP portrait (lowered from 42,000) |
  | /about | 3 | 34,000 | Minified CSS + 1x/2x AVIF/WebP portrait (lowered from 46,000) |
  | /projects | 2 | 52,000 | Live GitHub repo table, pre-rendered 90-day token burner, minified CSS |
  | /resume | 2 | 30,000 | HTML resume + minified CSS (lowered from 34,000) |
  | /shop | 2 | 28,000 | GoStopTCG storefronts & games table + minified CSS (lowered from 32,000) |
  | /contact | 2 | 24,000 | Contact page + minified CSS (lowered from 28,000) |

  Raise a budget only deliberately,
  in the same change that explains why.
- Token burner (FEAT-1791988183): /projects shows the panel above the repository
  table with four stat tiles, two tool rows, model bars, a 90-day SVG chart with an
  `aria-label` summary and 90 daily rows grouped by month in a `<details>` table. No element has a `style`
  attribute, bar colours come from the stylesheet, and the page has no horizontal
  overflow at 320 px. `parseTokenStats` accepts the committed
  `data/token-stats.json`, and an invalid snapshot omits the panel.
- Work and activity navigation (FEAT-1798768766): at 320 px use the keyboard to
  reach `/about#history`, `/projects#repositories` and the first project or empty
  notice. From `#activity`, open the daily table, tab to a month, jump to its
  date range and subtotal, then return to the month index. A fresh visit to
  `#usage-YYYY-MM` for an included month opens the disclosure and focuses the
  matching group. At 240 px the named daily region still scrolls with arrow keys.
- Projects use hourly GitHub listing and show a table or a usable empty notice
  without `GITHUB_TOKEN`. Descriptions are escaped, profile and undescribed repos
  are filtered, rows sort newest first, and demo links use HTTP(S).
- Resume HTML links the downloadable PDF; the PDF returns 200.
- `/interests` and `/off-the-clock` redirect permanently to `/shop`; unknown paths return 404
  with a link home.
- No page has horizontal document overflow at 320x700.
  Capture all six pages at desktop 1280x900 and phone 390x844 for visual
  inspection.
- Reduced motion stops the CSS marquee and keeps it to one static line. The sitemap lists all six URLs with lastmod.
- Production curl checks verify script-free HTML on every page, the uniform
  CSP, the 308 redirect and 404. Confirm sitemap, robots, stylesheet, icons, share
  card and PDF bypass the catch-all.

## Runtime and deployment checks

- GET /, /about, /projects, /resume, /shop, /contact, /robots.txt,
  /sitemap.xml, /retro.css, /favicon.svg, /favicon.ico, /apple-touch-icon.png,
  /og-image.png, the resume PDF and public portrait return 200; /game/main.js returns 404.
- No page contains a `<script>` element; every response allows only `script-src https://victorivanov.engineer/speculation-rules`. /interests and /off-the-clock redirect (308)
  to /shop; unknown paths return the HTML 404 page.
- The 404 page links back to the home page.
- Run mobile Lighthouse against the production artifact/domain. Existing targets
  are Performance>=90, Accessibility>=95, and LCP<2.5s. Report the measured LCP
  separately; a high aggregate score does not establish that the LCP target passed.
- Review public copy and images against authorized sources. Keep source resume
  PDFs and credentials private; verify no EXIF/XMP metadata on public photos.
- Check GitHub Actions and Vercel status for the exact pushed commit, then repeat
  the critical browser flows on victorivanov.engineer.

## Verification data

None. The site is stateless: pages are static or rebuilt from the live GitHub API,
which falls back to public repositories without `GITHUB_TOKEN`. A fresh stack is a
fresh `npm run build` of the SHA under test with no server left on port 3000.
