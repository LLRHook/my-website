# my-website (Victor Ivanov Portfolio) — Bug Tracker

This file is the working list of known issues. New bugs are appended here as they
are found. When a bug is fixed, tick its checkbox and move the entry (with the fix
note) to `CHANGELOG.md` so this file stays focused on outstanding work.

## Conventions

Each entry uses the form:

```
### [<id>] <short title>
- [ ] **Severity:** crit | high | med | low
- **Area:** <stack-specific tags — see below>
- **File(s):** comma-separated paths (or "n/a")
- **Observation:** what was seen, with line refs where useful.
- **Expected:** what should happen, citing the spec section if relevant.
- **Repro / Notes:** how to confirm, or why it matters.
- **Bump:** major | minor | patch  (version impact when shipped; a bug fix defaults **patch**, a behaviour-breaking fix is **major**)
- **Status:** open | in-progress | fixed-pending-migration
```

Tick `- [x]` once verified fixed. The fixer also adds a `**Fix:**` line summarising
the change before migrating the entry to `CHANGELOG.md`.

Severity guide:
- **crit** — blocks build, run, or a hard product constraint.
- **high** — data loss, crash, or a defining feature is wrong.
- **med** — a documented feature is missing or noticeably broken.
- **low** — UX polish, minor spec drift, or test-quality issue.

Area tags for this project: `frontend`, `github-api`, `ui`, `animation`, `seo`, `tests`, `ci`, `docs`, `deploy`

IDs are UNIX-epoch timestamps (`BUG-$(date +%s)`), never sequential — appended at
the end of their section, sorted by id on read.

---

## Open
### [BUG-1791951243] npm audit reports dependency security advisories
- [x] **Severity:** med
- **Area:** deps, security
- **File(s):** package.json, package-lock.json
- **Observation:** `npm ci` at 6ec878b reports 7 high-severity advisories. Two are in the production tree under `next@16.3.8`: `sharp@0.35.4` (librsvg, CVE-2026-96889, GHSA-wq5f-xc86-pv6w) and `source-map-js@1.2.1` via `postcss` (GHSA-68fv-2mgg-jv7q, event-loop DoS from crafted source maps). Five are dev-only, through `eslint-config-next` (`@next/eslint-plugin-next`, `fast-glob`, `micromatch`, `braces`). Exposure is low: no code imports `next/image` or `sharp`, and `postcss` source maps are only read at build time from repository files. Found by the `/protocol-v-and-v` Stage 0 install.
- **Expected:** `npm audit` reports no high-severity advisories, or each remaining one is documented as unreachable.
- **Repro / Notes:** `npm ci && npm audit`. `npm audit fix` resolves `sharp` and `source-map-js` without a semver-major change. Its suggested fix for the `eslint-config-next` chain is a downgrade to 14.2.35, which is wrong for Next 16; check `docs/dependency-update.md` and the current `eslint-config-next` release instead. CI runs no audit gate.
- **Bump:** patch
- **October 22 follow-up:** Current baseline: 11 affected packages (1 critical, 8 high, 2 moderate). Raise Next.js and matching eslint-config-next to `^16.4.2`, Vitest to `^5.0.5`, and refresh compatible transitive resolutions (Vite 8.3.5, sharp 0.35.5, source-map-js 1.2.2). Audit now reports 5 high findings, all from the development-only braces chain; production audit reports zero. Official braces latest remains 3.0.3 with no patched release, including through current Next lint tooling. Keep this ticket open; do not downgrade Next's lint config to 14 or use an unofficial override. See [maintenance evidence and compatibility holds](docs/dependency-security-2026-10-22.md).
- **Fix:** Upgraded compatible dependencies on 2026-12-31 (`next` and `eslint-config-next` `^16.5.3`, `react`/`react-dom` `^19.3.1`, `vitest` `^5.1.2`, `@playwright/test` `^1.66.1`, `@types/node` `24.19.5`, `@types/react` `19.3.4`, `sharp` `0.35.6`) and refreshed compatible transitive lockfile resolutions (`npm audit fix`, no `--force`). Upstream withdrawn advisory GHSA-vfj7-8cjw-p6xm (`braces`) and the upgraded packages drop `npm audit` from 13 vulnerabilities (2 critical, 2 high, 9 moderate; 2 moderate in prod; `next@16.4.2` `SecurityFatalError` on build) to 0 vulnerabilities across both `npm audit` and `npm audit --omit=dev`. Retained ESLint 9.39.5 (`eslint-plugin-react` peer cap `^9.7`) and TypeScript 6.0.3 (`@typescript-eslint/parser` and `eslint-config-next` peer cap `<6.1.0`).
- **Status:** fixed-pending-migration


### [BUG-1792699167] Public project fallback reuses rejected credentials and can list the token owner
- [x] **Severity:** med
- **Area:** github-api, frontend
- **File(s):** app/lib/github.ts, app/lib/github.test.ts, README.md
- **Observation:** The authenticated request uses `/user/repos`, which selects the token's owner rather than LLRHook. Its fallback calls the public endpoint with the same Authorization header, so an expired token produces a second 401 and hides otherwise public projects.
- **Expected:** Always list LLRHook's public repositories; use an optional token for rate limits and omit credentials on fallback.
- **Repro / Notes:** `npm test -- app/lib/github.test.ts`: the owner-endpoint assertion and anonymous recovery cases for 401/403 fail on the original implementation.
- **Bump:** patch
- **Status:** fixed-pending-migration
- **Fix:** Always request LLRHook’s public endpoint and retry an empty authenticated result without Authorization. Owner-selection and 401/403 recovery regressions pass.


### [BUG-1792699168] Repository body failures discard fetched pages and bypass the timeout
- [x] **Severity:** med
- **Area:** github-api, frontend
- **File(s):** app/lib/github.ts, app/lib/github.test.ts
- **Observation:** JSON decoding happens outside both the pagination catch and the request timeout. A truncated later response rejects the whole listing instead of preserving earlier pages, an unexpected non-array response throws, and a stalled response body is never aborted by the eight-second timeout.
- **Expected:** Keep the timeout through body consumption and preserve already fetched repositories when a page fails to decode or has an invalid shape.
- **Repro / Notes:** `npm test -- app/lib/github.test.ts`: invalid JSON, non-array response, and delayed-body regressions fail on the original implementation.
- **Bump:** patch
- **Status:** fixed-pending-migration
- **Fix:** Read and validate each JSON page inside the timeout and pagination error boundary. Invalid JSON preserves earlier pages, non-array bodies degrade safely, and the timeout remains armed through body consumption; all 12 GitHub tests pass.


### [BUG-1792699433] Overflowing project tables have no named keyboard scroll target
- [x] **Severity:** med
- **Area:** frontend, accessibility
- **File(s):** app/lib/pages.ts, app/lib/pages.test.ts, e2e/site.spec.ts
- **Observation:** Both `.table-wrap` containers lack an explicit tab stop and accessible name. Chromium's automatic focus exposes the daily table as an unnamed container; browsers without automatic scroll-container focus cannot reach it with Tab. At 240px its content is 249px wide inside a 216px viewport.
- **Expected:** Keyboard users can focus each table's named scroll region and use arrow keys to reveal clipped columns, without client JavaScript.
- **Repro / Notes:** The body-renderer regressions fail for both tables. A browser assertion against the production artifact confirms the daily table has no named region. The E2E case opens the daily disclosure with Enter, tabs into the region, and scrolls using ArrowRight.
- **Bump:** patch
- **Status:** fixed-pending-migration
- **Fix:** Add explicit tab stops and regions named by the table captions. Both renderer regressions pass; a current-source Chromium smoke confirms Enter/Tab/ArrowRight navigation, a visible focus outline, both accessibility-tree names, and no document overflow at 320px. The full Playwright gate remains blocked by missing dependencies/browser downloads.

### [BUG-1793639077] Token stats omit compressed and archived coding-agent logs
- [x] **Severity:** med
- **Area:** scripts, docs
- **File(s):** scripts/token-stats.mjs, scripts/token-stats.test.ts, data/token-stats.json, README.md
- **Observation:** Refreshing the snapshot on 2026-11-02 reduced the Codex lifetime total from 2,015,498,014 to 1,791,949,463 tokens. The scanner only reads plain `.jsonl` files in `~/.codex/sessions`; this machine also has compressed `.jsonl.zst` rollouts there and in `~/.codex/archived_sessions`.
- **Expected:** Refreshes include available historical usage from plain and compressed logs, including archived Codex sessions, without counting duplicate copies twice.
- **Repro / Notes:** Run `npm run token-stats` after older sessions have been compressed or archived. Compare tool totals and historical daily rows with the committed snapshot.
- **Bump:** patch
- **Fix:** Read `.jsonl.zst` logs with Node's built-in Zstandard decompressor, scan archived Codex sessions, and count duplicate plain/compressed or active/archived rollouts once. Refreshed the public snapshot through 2026-11-02. Three regression tests added; the clean production checkout passes all 67 unit tests, lint, standalone TypeScript, production build and all 41 Chromium/WebKit browser tests.
- **Notes (2026-11-02):** Some previously published daily totals still decrease because older source logs are no longer available locally. Claude Code is configured with 14-day log retention. The snapshot reflects available logs; no missing usage was estimated. Older unpriced Codex models count toward tokens and Other, with their costs excluded as before.
- **Status:** fixed-pending-migration

### [BUG-1795549039] Employment dates show overlapping current roles on the public site
- [x] **Severity:** med
- **Area:** content, seo, resume
- **File(s):** app/lib/pages.ts, app/lib/html.ts, app/lib/pages.test.ts, app/lib/html.test.ts, public/Victor_Ivanov_Resume.pdf
- **Observation:** After FEAT-1795547687, `/`, `/about`, `/resume`, `public/Victor_Ivanov_Resume.pdf`, and schema.org `Person` microdata listed both SCCI (October 2026–present) and Paradigm Testing (May 2024–present) as current roles.
- **Expected:** Present a clean sequential employment timeline on the website: SCCI (October 2026–present) as current employer and Paradigm Testing ending in October 2026, with `personMicrodata()` listing only SCCI under `worksFor`.
- **Repro / Notes:** Inspect `/`, `/about`, `/resume`, `public/Victor_Ivanov_Resume.pdf`, and `worksFor` microdata.
- **Bump:** patch
- **Fix:** Updated `/`, `/about`, `/resume`, `personMicrodata()`, and the regenerated `public/Victor_Ivanov_Resume.pdf` so SCCI is listed as the current role (October 2026–present) and Paradigm Testing is listed as May 2024–October 2026. Added unit regressions in `app/lib/html.test.ts` and `app/lib/pages.test.ts`.
- **Status:** fixed-pending-migration

### [BUG-1795799183] Resume page and PDF do not match the owner's resume and render poorly
- [x] **Severity:** med
- **Area:** content, frontend, resume
- **File(s):** app/lib/pages.ts, app/lib/pages.test.ts, public/retro.css, public/Victor_Ivanov_Resume.pdf, scripts/render-resume.mjs, package.json, README.md
- **Observation:** `/resume` rendered as a generic retro article (Times, dates and education years on their own lines, skills last, a placeholder SCCI bullet), and `public/Victor_Ivanov_Resume.pdf` was a scaled print of that page, so neither looked like or matched the owner's one-page application resume (Arial, header lines `Title | Company | Location | Dates`, skills first).
- **Expected:** The site serves the public copy of the owner's resume as the PDF, and `/resume` shows the same content in the same layout.
- **Repro / Notes:** Compare `/resume` and the downloaded PDF with the owner's current `VI_Resume.pdf`. Owner decisions 2026-11-27: the public copy keeps Sterling, VA and drops the phone number (this supersedes FEAT-1795547687's no-Sterling rule for the resume only; home, about, metadata and microdata stay at Virginia); MailIt stays off and the resume lists Linky, Billington, Citybase and Fix YouTube; Georgia Tech is the Artificial Intelligence track, in progress.
- **Bump:** patch
- **Fix:** The owner's resume source now also builds `VI_Resume_Public` (no phone, no internal product names); that one-page PDF is `public/Victor_Ivanov_Resume.pdf`. `resumeBody()` renders the same content as an Arial letter sheet, styled for desktop, phone and print in `public/retro.css`. `scripts/render-resume.mjs` and `npm run resume-pdf` are removed so the HTML can no longer overwrite the owner's PDF. Unit tests cover section order, header format, Sterling only on the resume, and no phone or internal names.
- **Status:** fixed-pending-migration

### [BUG-1795799184] WebKit mobile cannot keyboard-scroll the token burner daily table
- [ ] **Severity:** low
- **Area:** frontend, a11y, tests
- **File(s):** app/lib/pages.ts, public/retro.css, e2e/site.spec.ts
- **Observation:** `e2e/site.spec.ts` "the daily table can be reached and scrolled with the keyboard" fails on `webkit-mobile`: the region's `scrollLeft` stays 0 (line 151). It fails on unmodified `main` at `c5ed402` too; the other 44 E2E tests pass.
- **Expected:** The focused table region scrolls horizontally with the arrow keys on mobile WebKit, as on Chromium.
- **Repro / Notes:** `npx playwright test -g "daily table"` against a local production build.
- **Bump:** patch
- **Status:** open

### [BUG-1798759600] GitHub repository listing lacks pagination bounds, deduplication, item validation, and stale-while-error caching
- [x] **Severity:** med
- **Area:** github-api, performance, frontend
- **File(s):** app/lib/github.ts, app/lib/pages.ts, app/projects/route.ts, app/lib/github.test.ts, app/lib/pages.test.ts, app/projects/route.test.ts
- **Observation:** `fetchPaginatedRepos` loops `while (true)` without a page bound or ID deduplication, `fetchRepoList` reads `r.owner.login` and `r.pushed_at` without validating item shape (a single malformed element or `pushed_at: null` empty repository throws `TypeError` and breaks `/projects`), and transient GitHub failures during ISR revalidation replace the repository list with an empty 200 response cached for a full hour (`revalidate = 3600`) instead of serving a last-known-good cache or using conditional `ETag` (`304 Not Modified`) revalidation.
- **Expected:** Validate and sanitize each repository item safely (including nullable `pushed_at` and HTTP(S) `html_url`), cap pagination and deduplicate IDs across pages, coalesce concurrent requests, use conditional `If-None-Match` (`304`) to save rate-limit quota, fall back to last-known-good cached repos on transient upstream failure, and shorten `Cache-Control` when serving a degraded empty state.
- **Repro / Notes:** Synthetic Vitest regressions for `pushed_at: null`, malformed elements, duplicate IDs across pages, repeating full pages, concurrent calls, `304 Not Modified`, transient 500/429 stale fallback, and cold-start degraded `Cache-Control` on `/projects`.
- **Bump:** patch
- **Fix:** Added per-item schema validation (`normalizeRepo`), nullable `pushed_at` fallback (`updated_at` -> `created_at` -> `""`), disabled-repo filtering, bounded pagination (`MAX_PAGES = 10`), cross-page ID deduplication with repeating-page early exit, single-flight coalescing, conditional `If-None-Match`/`304 Not Modified` revalidation, fresh TTL + 24h last-known-good stale fallback (`fetchRepoListWithStatus`), and status-aware `Cache-Control` in `app/projects/route.ts` (`max-age=30` on degraded empty, `max-age=60` on stale fallback). Hardened `projectsBody()` for blank descriptions, non-HTTP(S) `htmlUrl`, and empty `pushedAt`. Verified with synthetic Vitest suites in `app/lib/github.test.ts`, `app/lib/pages.test.ts`, and `app/projects/route.test.ts`.
- **Status:** fixed-pending-migration

### [BUG-1798769073] WebKit skips repository links during keyboard navigation
- [x] **Severity:** med
- **Area:** frontend, accessibility, tests
- **File(s):** app/lib/pages.ts, e2e/site.spec.ts
- **Observation:** In Windows Playwright WebKit at 320 px, Tab from the public repository scroll region skips all its native links. The same default skips the new month index and return links.
- **Expected:** Keyboard users can reach the jump links and tab from the repository list to the first project or reach the fallback link.
- **Repro / Notes:** Use a fictional project list and press Tab from the named region. The browser moves focus to the document. Explicit zero tab indices keep these links in document order under this WebKit setting.
- **Fix:** Set `tabindex="0"` on work and usage navigation links, repository and demo links, and the empty-state link. Tested keyboard focus into the repository list, through the month index and back at 320 px in Chromium and WebKit.
- **Bump:** patch
- **Status:** fixed-pending-migration

### [BUG-1798794037] Cold-load check counts the browser tab icon as a new page resource
- [x] **Severity:** med
- **Area:** performance, tests, docs
- **File(s):** e2e/performance.spec.ts, VERIFICATION.md, README.md
- **Observation:** Full Chromium requests /favicon.svg after navigation. All six cold-load checks report one extra request on that channel. The headless shell omits it. The test comment also assumes uncompressed local HTML, but the current server enables compression.
- **Expected:** Both browser variants enforce the same page limits. Count all transferred bytes, limit the browser to one tab icon, and fail if another resource loads.
- **Repro / Notes:** Run the six cold-load checks with Playwright Chromium, then repeat with channel set to chromium. The only extra request in the fixture is the tab icon.
- **Fix:** Count at most one browser icon separately from page requests, keep its bytes inside the full transfer limit and describe the encoded body size. All six cold loads passed in both Chromium variants.
- **Bump:** patch
- **Status:** fixed-pending-migration

### [BUG-1798794340] Case variants of page links lost the 404 stylesheet in the route CSS trial
- [x] **Severity:** med
- **Area:** frontend, tests
- **File(s):** app/[...slug]/route.ts, app/lib/html.ts, next.config.js, e2e/site.spec.ts
- **Observation:** The first per-route style build returned 404 HTML for /Projects and /SHOP. Next matched the page headers without regard to case, so those responses authorized the normal page's CSS instead of the shared error style.
- **Expected:** Both unknown and differently capitalized URLs show a styled 404 with only its own stylesheet hash.
- **Repro / Notes:** Compare the inline style hash on /Projects, /SHOP and /nope with the content security policy in their response headers.
- **Fix:** Select the 404 stylesheet with the same case-insensitive path that Next uses to choose page headers. Keep 404 metadata and status unchanged. Both browser projects verified the inline hash on /Projects, /SHOP and /nope.
- **Bump:** patch
- **Status:** fixed-pending-migration

## Migrated to changelog

Entries below have been ticked off and copied as a one-liner into `CHANGELOG.md`.
They are kept here so each `BUG-NNN` stays resolvable.

### [BUG-1781501120] Projects never render in production ("No projects to display")
- [x] **Severity:** high
- **Area:** github-api, frontend, deploy
- **File(s):** app/lib/github.ts, app/page.tsx, app/api/repos/route.ts
- **Observation:** The production site (victorivanov.engineer) "Work" timeline always showed the empty state "No projects to display." `fetchAllRepos()` was returning `[]` because the GitHub repos-list request came back non-OK (the Vercel `GITHUB_TOKEN` was stale/invalid → 401, with unauthenticated fallback rate-limited at 60-req/hr on Vercel's shared serverless IPs). A prior commit (`25784ea`) misdiagnosed this as a timeout problem and additionally left the timeout `AbortError` uncaught in `fetchPaginatedRepos`, which could crash the render instead of degrading gracefully.
- **Expected:** The Work timeline renders the public GitHub repositories (36 non-fork public repos).
- **Repro / Notes:** Confirmed fixed end-to-end: `/` no longer contains "No projects to display"; `/api/repos` returns 36 repos across 2026/2025/2023; `/api/readme/...` returns real content.
- **Fix:** Replaced the stale Vercel `GITHUB_TOKEN` (Production) with a valid PAT and redeployed (root cause). Hardened `app/lib/github.ts` (commit `59ce141`): wrapped the paginated repos fetch in try/catch so a timeout/abort degrades to the empty state instead of throwing; fall back to the public repos endpoint when the authenticated request yields nothing; added a timeout + graceful fallback to `fetchReadme`.
- **Bump:** patch
- **Status:** fixed-pending-migration

### [BUG-1781501121] Orphaned StatementSection breaks 4 E2E "statement" tests
- [x] **Severity:** med
- **Area:** tests, ui
- **File(s):** app/components/StatementSection.tsx, app/components/ClientPage.tsx, e2e/centering.spec.ts
- **Observation:** `e2e/centering.spec.ts` asserts a `[data-testid="statement"] > div` is centered across all 4 viewports, but `ClientPage.tsx` never imports or renders `StatementSection`. The component is orphaned (nothing references it). The 4 `statement` centering tests therefore time out / fail.
- **Expected:** Either the statement section is part of the page, or it has been intentionally retired and both the component and its E2E coverage should be removed. The E2E suite must be green.
- **Repro / Notes:** `npm run test:e2e` — the 4 `statement inner div is centered` cases fail.
- **Fix:** Deleted the orphaned `app/components/StatementSection.tsx` and removed the 4 `statement` centering assertions from `e2e/centering.spec.ts`. E2E suite is now green (16/16, was 4 red).
- **Bump:** patch
- **Status:** fixed-pending-migration

### [BUG-1781504214] Outdated dependency tree includes high-severity advisories
- [x] **Severity:** high
- **Area:** ci, deploy
- **File(s):** package.json, package-lock.json
- **Observation:** `npm audit` reports a high-severity set of Next.js advisories on the installed Next 15.5.x (HTTP request smuggling in rewrites, several DoS vectors, middleware/proxy bypass, cache poisoning, XSS in App Router CSP nonces, image-optimization DoS, SSRF via WebSocket upgrades), plus a moderate postcss XSS (`<8.5.10`). Surfaced during the motion batch (`npm i lenis`); **not** introduced by Lenis (its dependency tree is clean).
- **Expected:** No high/moderate dependency CVEs; dependencies on patched versions.
- **Repro / Notes:** `npm audit`. Fix is a Next.js upgrade to a patched release plus a postcss bump (`npm audit fix` proposes it). Deliberately deferred from the motion batch (out of scope; bumping Next mid-feature is risky). Handle via a focused dependency-bump run + re-run `VERIFICATION.md`; good candidate for `/security-audit`.
- **Bump:** patch
- **Status:** fixed-pending-migration

- **September 5 follow-up:** Baseline `npm audit` reports seven high-severity package findings. Refresh current supported dependencies, migrate Next.js/ESLint configuration, and validate the room UI, API routes, image quality, unit tests and browser suites. Keep TypeScript and ESLint within the published compatibility ranges of their integrations.
- **Fix:** Updated the framework, runtime/test packages and compatible transitive dependencies; migrated Next/ESLint/tsParticles configuration and preserved image quality. Clean npm ci and npm audit report zero vulnerabilities. Lint, build/type checking, 68 unit tests and 54 browser tests pass under Node 24.19.0. Compatibility holds are documented in docs/dependency-update.md.

### [BUG-1788662454] WebKit compatibility mouse events cancel the touch-motion reset
- [x] **Severity:** med
- **Area:** animation, tests
- **File(s):** app/components/room/useRoomMotion.ts, app/components/room/useRoomMotion.test.tsx
- **Observation:** The updated WebKit browser fails the real-tap/scroll E2E test consistently: room attention remains at x=0.4359, y=-0.5174 instead of returning to zero. Event tracing shows synthetic mouse pointerleave/pointermove after the touch and scroll cancel the pending 950ms touch reset.
- **Expected:** A touch response returns to neutral and releases its animation frame loop while scrolling remains available.
- **Repro / Notes:** Run the WebKit `a real touch tap` case in e2e/room-motion.spec.ts. Preserve its assertions; model the observed synthetic mouse event sequence in a unit regression.
- **Bump:** patch
- **Status:** fixed-pending-migration
- **Fix:** Preserve the pending touch reset through compatibility mouse move/down/leave events. Two unit regressions failed before the fix and pass afterward; all 54 Chromium/WebKit browser cases now pass, including the original reproducible WebKit tap/scroll failure.

### [BUG-1788653836] Dialog focus trap includes inputs disabled by a fieldset
- [x] **Severity:** med
- **Area:** frontend, accessibility
- **File(s):** app/components/room/ComputerFocus.tsx, ComputerFocus.test.tsx
- **Observation:** Browser QA of a pending roulette spin found Tab could leave the close button because the focus list included radio inputs disabled through their fieldset.
- **Expected:** Tab wraps among enabled controls inside the open dialog.
- **Repro / Notes:** A dialog containing one close button and a disabled fieldset reproduces the incorrect boundary list.
- **Bump:** patch
- **Status:** fixed-pending-migration
- **Fix:** Exclude controls matching :disabled, including fieldset descendants; regression covers forward and reverse Tab wrapping.

### [BUG-1788655093] Standalone typecheck rejects injected browser test helper assertion
- [x] **Severity:** low
- **Area:** tests
- **File(s):** e2e/room-motion.spec.ts
- **Observation:** Standalone tsc reports TS2352 for the roomFrameSnapshot helper injected by the test setup, because the DOM Window type does not declare the injected function.
- **Expected:** Typecheck the existing browser test helper without weakening the application types.
- **Fix:** Assert through unknown before the narrow injected-helper type; runtime behavior is unchanged.
- **Bump:** patch
- **Status:** fixed-pending-migration

### [BUG-1788655652] Evening caption loses contrast and room computer is off center
- [x] **Severity:** med
- **Area:** ui, accessibility
- **File(s):** app/room.css, app/components/room/room-mobile.css, related browser tests
- **Observation:** Evening wash darkens the room behind the unchanged dark location caption and extends behind the introduction without matching the scene’s top fade. Browser geometry measured the monitor center7.96px right of room center at1280px.
- **Expected:** Readable labels in evening and a horizontally centered computer at desktop/mobile sizes.
- **Repro / Notes:** Toggle Evening; inspect caption and compare computer/room bounding-box centers.
- **Bump:** patch
- **Status:** fixed-pending-migration
- **Fix:** Centered the computer using its shared width variable, added a high-contrast evening caption plate, and tapered the night wash below the overlapping introduction. Browser checks found less than 0.01px stationary center offset, readable evening copy, and no mobile overflow.

### [BUG-1788656593] Interrupted ambient audio cannot resume with an existing scheduler
- [x] **Severity:** med
- **Area:** frontend, tests
- **File(s):** app/lib/room-audio.ts, app/lib/room-audio.test.ts, app/components/room/RoomAudio.test.tsx
- **Observation:** setVisible(true) returns early while a timer exists even if the browser has externally suspended or interrupted its AudioContext. Review also found mismatched retry instructions, silent settings reporting playback, and gesture listeners retained for already-running contexts. The default-audio test fixture encountered Node's partial localStorage global instead of usable browser storage.
- **Expected:** A fresh visitor gesture resumes an interrupted context without duplicating its scheduler; status and retry instructions match behavior; fallback listeners detach after playback starts; preference tests have isolated, usable storage.
- **Repro / Notes:** Start the engine, externally suspend its context, then call setVisible(true) while its timer remains allocated.
- **Bump:** patch
- **Status:** fixed-pending-migration
- **Fix:** Resume now checks actual running state before returning early; the real-engine regression verifies one scheduler after interruption/recovery. Audio status and retry instructions match actual behavior, successful playback removes gesture fallback listeners, and preference tests use isolated storage. All 99 unit/component tests pass.

### [BUG-1788663409] Room documentation describes retired interactions and audio defaults
- [x] **Severity:** low
- **Area:** docs
- **File(s):** README.md, VERIFICATION.md, bugs.md
- **Observation:** After merging the professional room and roulette work, the README still described poker, eleven narrative close-ups, and sound starting only after explicit enablement. The active verification checklist retained those expectations and the prior 68-test baseline. Union merge also detached two existing fix notes from their bug entries.
- **Expected:** Current documentation describes the shared desktop/mobile roulette, direct lamp/window controls, reading and diploma notes, professional projects, and quiet default audio with remembered preferences. Historical results remain tied to their original builds.
- **Repro / Notes:** Compare README and current acceptance coverage with Workspace, ObjectDetail, FeaturedProjects and RoomAudio; inspect fix-note placement under BUG-1788655652 and BUG-1788656593.
- **Bump:** patch
- **Status:** fixed-pending-migration
- **Fix:** Updated current behavior and acceptance descriptions, recorded the confirmed 104-unit-test baseline across 11 files, and restored the two fix notes to their owning entries. Final browser/deployment evidence is recorded separately after its checks complete.

### [BUG-1788663454] Combined desktop features fail current lint and browser checks
- [x] **Severity:** med
- **Area:** frontend, tests, ci
- **File(s):** app/components/room/RouletteToy.tsx, app/components/room/RoomAudio.tsx, e2e/projects.spec.ts, e2e/room.spec.ts, e2e/room-audio.spec.ts
- **Observation:** Integrating the professional room branch with the updated toolchain exposed synchronous-state effect lint findings, two browser locators using retired display labels, and a blocked-autoplay probe that allowed native playback to run.
- **Expected:** Preserve the requested desktop behavior on mobile and pass the current lint, unit, build, and browser checks without weakening runtime assertions.
- **Repro / Notes:** The first combined run passed 104 unit tests and 61 of 64 browser cases; the three browser failures identify project naming, the experience link label, and autoplay emulation.
- **Bump:** patch
- **Status:** fixed-pending-migration

- **Fix:** Settle paused roulette in the triggering event or conditional prop adjustment and preserve hydration-safe audio preference sync. Match the current project/action labels; gate the autoplay test on trusted pointer/key events. Lint, standalone typecheck, build, 104 unit tests, and all 64 Chromium/WebKit browser cases pass.

### [BUG-1790801366] Resume and featured projects lag the September resume
- [x] **Severity:** med
- **Area:** docs, content
- **File(s):** app/components/room/DesktopWindow.tsx, app/components/room/FeaturedProjects.tsx
- **Observation:** The Resume app uses August content and omits current metrics; the first featured card differs from the resume.
- **Expected:** Use the supplied September 2026 content and feature MailIt.
- **Repro / Notes:** Verify with targeted unit/browser checks and the full acceptance suite from the audit task.
- **Bump:** patch
- **Status:** fixed-pending-migration
- **Fix:** Replaced the Resume app with the supplied September 2026 experience, metrics, projects, education and labelled skills; featured MailIt first while retaining Billington on the shelf. Unit content checks and all acceptance commands pass.

### [BUG-1790801367] Project shelf and README links expose junk content
- [x] **Severity:** med
- **Area:** content
- **File(s):** app/components/room/DesktopWindow.tsx, app/components/room/ProjectReadme.tsx
- **Observation:** The shelf includes empty-description and profile repos; README anchors point to local development servers.
- **Expected:** Filter junk repos and render local development links as plain text.
- **Repro / Notes:** Verify with targeted unit/browser checks and the full acceptance suite from the audit task.
- **Bump:** patch
- **Status:** fixed-pending-migration
- **Fix:** Filter empty presented descriptions and case-insensitive owner/profile repo names; remove fallback copy and render local README destinations as plain spans, including encoded IPv6 links. Unit regressions and full browser suite pass.

### [BUG-1790801368] Skip link does not skip the header
- [x] **Severity:** med
- **Area:** accessibility
- **File(s):** app/layout.tsx, app/components/room/Workspace.tsx, app/not-found.tsx
- **Observation:** The skip link targets main before the header.
- **Expected:** Target focusable content after the header, including on 404.
- **Repro / Notes:** Verify with targeted unit/browser checks and the full acceptance suite from the audit task.
- **Bump:** patch
- **Status:** fixed-pending-migration
- **Fix:** Target focusable content after the room header and the 404 primary content, with no target outline. Keyboard Tab/Enter/Tab browser checks pass on both routes.

### [BUG-1790801370] App text fails WCAG AA contrast
- [x] **Severity:** med
- **Area:** accessibility
- **File(s):** app/room.css
- **Observation:** Thirteen audited text elements fall below AA contrast.
- **Expected:** Darken the listed hues to at least 4.6:1 against actual backgrounds.
- **Repro / Notes:** Verify with targeted unit/browser checks and the full acceptance suite from the audit task.
- **Bump:** patch
- **Status:** fixed-pending-migration
- **Fix:** Darkened only the listed text hues to at least 4.6:1, including sidebar hover. The temporary Node WCAG script verifies every pair; the installed axe-core passes scoped rendered checks in About, Resume and Contact.

### [BUG-1790822531] DesktopWindow local-link test times out on cold README import
- [x] **Severity:** low
- **Area:** tests
- **File(s):** app/components/room/DesktopWindow.test.tsx
- **Observation:** "renders local development links as plain text while preserving public links" failed once in a full `npm test -- --run` with "Unable to find an element with the text: Local 0", then passed in isolation and on rerun. It is the first test in the file to open a project, so its `findByText` (1s default) also covers the cold `next/dynamic` import of `ProjectReadme` (react-markdown + remark-gfm): 272ms isolated vs ~40ms for the same flow in later tests, and past 1s under full-suite worker contention.
- **Expected:** The test is deterministic regardless of file order or suite load, with its assertions unchanged.
- **Repro / Notes:** `npx vitest run app/components/room/DesktopWindow.test.tsx --reporter=verbose` shows the cold-import cost on that test only.
- **Bump:** patch
- **Status:** fixed-pending-migration
- **Fix:** `beforeAll` awaits `import("./ProjectReadme")` so the module is cached before any test opens a project; assertions and timeouts unchanged. Test time 272ms to ~100ms; file passed 20/20 looped runs and the full suite (147/147) passes.

### [BUG-1790964596] next 16.3.4 is vulnerable to remote code execution (GHSA-vcvr-r3jv-pc5j)
- [x] **Severity:** high
- **Area:** security, dependencies
- **File(s):** package.json, package-lock.json
- **Observation:** `npm audit` reports a critical advisory for next >=16.2.0 <16.3.6 (remote code execution in `next/og` ImageResponse), plus a high brace-expansion denial-of-service in the eslint toolchain. The live site ran next 16.3.4 with `next/og` image routes.
- **Expected:** No known critical or high advisories in the dependency tree.
- **Repro / Notes:** `npm audit` on main at FEAT-1790963490.
- **Bump:** patch
- **Status:** fixed-pending-migration
- **Fix:** next and eslint-config-next 16.3.8; `npm audit fix` for brace-expansion. `npm audit` reports 0 vulnerabilities; lint, unit, build and E2E pass.

### [BUG-1790966738] Structured data dropped and 404 page canonicalizes to home
- [x] **Severity:** med
- **Area:** seo
- **File(s):** app/lib/html.ts, app/lib/pages.ts, app/[...slug]/route.ts
- **Observation:** FEAT-1790963490 removed the Person/WebSite/BreadcrumbList JSON-LD that disambiguated Victor from Viktor Petrovich Ivanov (seo-audit.json). The 404 page emits `<link rel="canonical" href="https://victorivanov.engineer">` and no noindex.
- **Expected:** Person (with sameAs, jobTitle, worksFor, address, alumniOf, knowsAbout) and WebSite structured data, expressed as HTML microdata so no `<script>` ships; /about is a ProfilePage; the 404 page has `noindex` and no canonical.
- **Repro / Notes:** `curl -s https://victorivanov.engineer/nope | grep canonical`.
- **Bump:** patch
- **Fix:** `personMicrodata()` in `app/lib/html.ts` emits the Person (name, jobTitle, url, image, GitHub/LinkedIn sameAs, worksFor, address, alumniOf UMBC, knowsAbout) as `<meta>`/`<link>` microdata; Home adds a WebSite, About wraps the Person as a ProfilePage mainEntity. `page()` gives paths outside `PAGES` `noindex` and drops their canonical and og:url. Unit and E2E tests cover both.
- **Status:** fixed-pending-migration

### [BUG-1790972091] Marquee wraps onto two static lines under reduced motion
- [x] **Severity:** low
- **Area:** ui
- **File(s):** public/retro.css, e2e/site.spec.ts
- **Observation:** With the OS animation setting off (prefers-reduced-motion), the banner stops scrolling and its text wraps onto two left-aligned lines, which looks broken (owner report, Windows Chrome).
- **Expected:** Reduced motion shows one static, centred line in the banner, truncated with an ellipsis if it does not fit.
- **Repro / Notes:** Chrome DevTools > Rendering > Emulate prefers-reduced-motion: reduce, any page.
- **Bump:** patch
- **Fix:** The reduced-motion rule keeps `nowrap` and renders the span as a centred block with `text-overflow: ellipsis`; the reduced-motion E2E now asserts a single line.
- **Status:** fixed-pending-migration

### [BUG-1790979920] VERIFICATION.md still describes a script-free site and the old test baseline
- [x] **Severity:** med
- **Area:** docs
- **File(s):** VERIFICATION.md
- **Observation:** After FEAT-1790968447 and FEAT-1790968448, VERIFICATION.md still says every route ships HTML and CSS only, that no page has a script and every CSP is `script-src 'none'`, and records a baseline of 28 Vitest and 22 Playwright cases. /projects now loads the Codelings game under `script-src 'self'` and the suites are larger.
- **Expected:** The checklist covers the game (build step, /projects CSP exception, game E2E, test-only query parameters, mobile checks) and the current baseline from the test runners.
- **Repro / Notes:** Compare VERIFICATION.md "Current baseline" and "Runtime and deployment checks" with `npm test` / `npx playwright test` output and `curl -sI /projects`.
- **Bump:** patch
- **Fix:** VERIFICATION.md now scopes the game (build step, /projects-only `script-src 'self'` and single module script, game boot/overworld/save/battle/Codex E2E, test-only params) and records the runner baseline: 146 Vitest cases in 12 files, 40 Playwright cases in 2 files (20 Chromium, 20 WebKit).
- **Status:** fixed-pending-migration

### [BUG-1790991960] Handheld D-pad left and right arrows render as emoji on phones
- [x] **Severity:** med
- **Area:** projects, game, mobile
- **File(s):** app/lib/pages.ts, public/retro.css
- **Observation:** The D-pad labels are text glyphs: up/down use U+25B2/U+25BC, left/right use U+25C0/U+25B6. U+25C0 and U+25B6 are emoji-capable, so iOS and Android draw them as coloured emoji tiles in a different size and position from the up/down triangles. The owner reports the left and right arrows "don't look right".
- **Expected:** All four arrows are identical, centred triangles in the D-pad colour on every platform, scaling with the button.
- **Repro / Notes:** Open /projects on an iPhone; compare the left/right arrows with up/down. Fix: draw the arrows in CSS (clip-path triangles) instead of text glyphs; aria-labels already name the buttons.
- **Bump:** patch
- **Fix:** The D-pad buttons carry no glyph text (their aria-labels name them); each draws a CSS `clip-path` triangle in `currentColor` sized 36% of the button, so all four arrows match and scale in fullscreen, and the pressed arrow brightens. The up arm's shadow no longer draws a seam across the centre. Verified by screenshots (desktop Chromium, iPhone 15 WebKit, page and fullscreen) and game E2E on Chromium and iPhone.
- **Status:** fixed-pending-migration

### [BUG-1791851972] WebKit blocks the speculation rules fetch under script-src 'none'
- [x] **Severity:** med
- **Area:** frontend, tests
- **File(s):** next.config.js, playwright.config.ts, .github/workflows/ci.yml, e2e/site.spec.ts, README.md, VERIFICATION.md, docs/game-design.md
- **Observation:** After FEAT-1791849858, every page except /projects logs "Refused to load http://localhost:3000/speculation-rules because it does not appear in the script-src directive of the Content Security Policy." in WebKit. WebKit checks the header-delivered rules fetch against `script-src`; Chromium does not, so the Chromium-only E2E missed it. Found by the FEAT-1791849859 CSP console check.
- **Expected:** No page reports a CSP violation in any supported browser (FEAT-1791849858 acceptance: "no CSP violations").
- **Repro / Notes:** `npx playwright test e2e/site.spec.ts --project=webkit-mobile` with a console-error filter for "Content Security Policy".
- **Bump:** patch
- **Fix:** Pages without scripts now allow exactly `script-src <origin>/speculation-rules` instead of `'none'`; the file is JSON served with `nosniff`, so nothing can execute. `SITE_ORIGIN` (default `https://victorivanov.engineer`) sets the origin; Playwright's web server and the CI build set it to `http://localhost:3000`. New E2E "no page reports a Content Security Policy violation" runs on Chromium and WebKit; the per-page test matches the new directive. Docs updated. Verified: lint, tsc, 251 Vitest, build, full Playwright suite.
- **Status:** fixed-pending-migration

### [BUG-1791949998] VERIFICATION.md build and E2E commands diverge from CI
- [x] **Severity:** med
- **Area:** docs, ci
- **File(s):** VERIFICATION.md
- **Observation:** Steps 3-4 build with a plain `npm run build` and run Playwright against `npm run start -- -p 3100` via `PLAYWRIGHT_BASE_URL`. Since BUG-1791851972 the page CSP names `<SITE_ORIGIN>/speculation-rules`; a build without `SITE_ORIGIN` names production, so the WebKit CSP console check fails against localhost. CI builds with `SITE_ORIGIN=http://localhost:3000` and runs `npm run test:e2e`. Found by the `/protocol-v-and-v` command-fidelity audit.
- **Expected:** Every VERIFICATION.md command matches the CI command for its layer.
- **Repro / Notes:** Follow VERIFICATION.md steps 3-4 verbatim; `e2e/site.spec.ts` "no page reports a Content Security Policy violation" fails on `webkit-mobile`.
- **Bump:** patch
- **Fix:** Steps 3-5 now use `SITE_ORIGIN=http://localhost:3000 npm run build` and `CI=1 npm run test:e2e` (port 3000, as in `.github/workflows/ci.yml`); a Stage 2 baseline table lists each layer's runner, count and CI command. Applied in the approved VERIFICATION.md compaction.
- **Status:** fixed-pending-migration

### [BUG-1791949999] CLAUDE.md cites VERIFICATION.md sections that do not exist
- [x] **Severity:** low
- **Area:** docs
- **File(s):** CLAUDE.md
- **Observation:** The cycle-file rules say to append the Verified entry "per `VERIFICATION.md § 6.5`" and bump counts in "`VERIFICATION.md § 2`". VERIFICATION.md has no numbered sections; the Verified entry shape is owned by `/protocol-v-and-v`.
- **Expected:** Instruction-file references resolve.
- **Repro / Notes:** `grep -n "§" VERIFICATION.md` returns nothing.
- **Bump:** patch
- **Fix:** CLAUDE.md now points at the `/protocol-v-and-v` Verified entry shape and the VERIFICATION.md Stage 2 baseline table.
- **Status:** fixed-pending-migration

### [BUG-1791980560] Resume and About page describe a Secret clearance as pending eligibility
- [x] **Severity:** med
- **Area:** content, resume
- **File(s):** app/lib/pages.ts, app/lib/html.ts, public/Victor_Ivanov_Resume.pdf, README.md
- **Observation:** The About page, the HTML resume and the downloadable PDF say "DoD Secret eligibility (DCSA 2026)", and both resume summaries open with "Secret-eligible". Victor holds an active Secret clearance (DoD CAS eligibility granted 2026-09-02). The PDF also kept internal names the HTML resume had already replaced ("Vantage", "Rosalyn's vendor team", "Inf/Sec", "ktest validation"), and the HTML resume omitted "U.S. Citizen" from the PDF header. Reported by the owner.
- **Expected:** Site and PDF state an active DoD Secret clearance and make the same claims in the same public wording.
- **Repro / Notes:** `curl -s https://victorivanov.engineer/resume | grep -o "Secret[^<]*"`; `pdftotext public/Victor_Ivanov_Resume.pdf - | grep -i secret`.
- **Bump:** patch
- **Fix:** The About page and HTML resume say "Active DoD Secret clearance", the resume header adds "U.S. Citizen", and the summary opens with "Secret-cleared". The resume page and its description are dated October 2026. The PDF was regenerated from a copy of the owner's September 21 `VI_Resume.docx` with the same clearance wording, the phone number left out as before, and the public wording for the billing and proctoring bullets; the source files are unchanged. README updated.
- **Status:** fixed-pending-migration

### [BUG-1791991388] Four shipped Codelings tickets sit inside the features.md lifecycle text
- [x] **Severity:** low
- **Area:** docs
- **File(s):** features.md
- **Observation:** Since 35aeea8 (2026-10-02), FEAT-1790991961 through FEAT-1790991964 sat inside step 4 of `features.md / ## Lifecycle`, splitting "move to `## Shipped`" in two. Being outside `## Open`, they were skipped by the 6ec878b migration and never reached `CHANGELOG.md`. Found by the `/protocol-v-and-v` run at 1344f04.
- **Expected:** Lifecycle step 4 reads as one line, and shipped tickets are migrated like the others.
- **Repro / Notes:** `grep -n "4. \*\*Migrate" features.md` shows a ticket heading on the same line.
- **Bump:** patch
- **Fix:** Lifecycle step 4 restored; the four tickets moved to `## Shipped` and copied to `CHANGELOG.md / Unreleased / Added` in the 1344f04 migration.
- **Status:** fixed-pending-migration
