# Victor Ivanov's home page

[victorivanov.engineer](https://victorivanov.engineer)

A 1990s personal home page with a beveled directory sidebar, quick links, a
0-JS-bytes odometer, blue links, a CSS marquee, an under-construction notice, a
site-ring footer, and browser badges. Pages ship hand-written HTML and one CSS
file, with no JavaScript in the browser.

## Pages

- Home (`/`): welcome and updates.
- About Me (`/about`): biography and work and project history.
- Projects (`/projects`): three interactive examples at `/projects#workbench`, the token burner (AI coding-agent token usage) and a table of public GitHub repositories.
- Resume (`/resume`): experience, projects, education, skills, and a PDF download.
- TCG Shop (`/shop`): GoStopTCG overview, stocked games, fulfillment info, and direct TCGplayer and CardTrader storefront links.
- Contact (`/contact`): email, GitHub, LinkedIn, and an email guestbook.

`/interests` and `/off-the-clock` permanently redirect to `/shop`. Unknown paths return
an HTML 404 with a link home.

## Run locally

Use Node 24.15 or later within Node 24 (`.nvmrc`; `nvm use` if using nvm) and
npm with the committed `package-lock.json`. CI reads the same Node version file.
Install dependencies and start development:

```sh
npm ci
npm run dev
```

The site runs at `http://localhost:3000`. Copy [.env.example](.env.example) to
`.env.local` to configure the optional GitHub token. Set production variables
in Vercel; never commit secrets.

| Variable | Purpose |
| --- | --- |
| `GITHUB_TOKEN` | Optional, server-only token for higher GitHub API rate limits. The site always lists LLRHook's public repositories. |
| `SITE_ORIGIN` | Origin used in the build's Content Security Policy. Defaults to `https://victorivanov.engineer`; use `http://localhost:3000` for local production checks. |
| `PLAYWRIGHT_BASE_URL` | Optional deployment URL for Playwright. When set, the tests use that deployment and skip local server startup. |

## Scripts and checks

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the development server. |
| `npm run build` | Create a Next.js production build. |
| `npm run start` | Serve the production build. |
| `npm run lint` | Run ESLint. |
| `npm test` | Run Vitest unit tests. |
| `npm run test:watch` | Watch and rerun unit tests. |
| `npx tsc --noEmit` | Run the standalone TypeScript check. |
| `npm run test:e2e` | Run Playwright site checks in Chromium and WebKit, plus Chromium performance checks. |
| `npm run assets` | Regenerate the committed favicons and share card. |
| `npm run optimize-images` | Regenerate the committed 1x/2x AVIF and WebP portrait variants. |
| `npm run token-stats` | Rebuild the public token-usage snapshot from available local logs; see [Token stats](#token-stats). |

Install browser engines with `npx playwright install chromium webkit` before
running E2E tests. Playwright reuses a local production server or builds and
starts one. CI builds first. Set `PLAYWRIGHT_BASE_URL` to test a deployment
without starting a local server. For a fresh local production check, leave port
3000 free and use the build's matching origin. In Bash:

```sh
npm run lint
npx tsc --noEmit
npm test
npx playwright install chromium webkit
SITE_ORIGIN=http://localhost:3000 npm run build
CI=1 npm run test:e2e
```

In PowerShell, use the same first four commands, then:

```powershell
$env:SITE_ORIGIN = 'http://localhost:3000'
npm run build
$env:CI = '1'
npm run test:e2e
Remove-Item Env:CI, Env:SITE_ORIGIN
```

[VERIFICATION.md](VERIFICATION.md) records the complete release checklist and
performance budgets. To inspect dependency advisories, run `npm audit` for the
whole tree or `npm audit --omit=dev` for production dependencies. Dependency
maintenance and compatibility holds are recorded in
[the dependency guide](docs/dependency-update.md) and
[the October security follow-up](docs/dependency-security-2026-10-22.md).

## Implementation

Next.js App Router route handlers return complete HTML documents as
`Response` objects. There are no React page components, layouts, or web fonts.
No page loads a script. Every page's Content Security Policy uses
`script-src <origin>/speculation-rules`: no script can run, and WebKit may still fetch the
speculation rules JSON (`SITE_ORIGIN` sets the origin; production by default). The policy limits
images to the same origin and styles to the inlined stylesheet's hash. CSS provides the marquee and blinking
NEW label, disables both for reduced motion, and supplies print styles.

- `app/lib/html.ts`: escaping, page metadata, schema.org Person microdata, navigation, document shell, responses.
- `app/lib/pages.ts`: pure body renderers and resume content.
- `app/lib/github.ts`: repository listing, bounded/deduplicated pagination, item validation, authentication, public fallback, single-flight coalescing, conditional `ETag` (`304`) revalidation, and last-known-good stale fallback.
- `app/lib/projectPresentation.ts`: display names and descriptions for selected repos.
- `public/retro.css`: the site's only stylesheet. At build time `scripts/minify-css.mjs` selects shared rules and the groups for the current page. Put `/* @routes /projects /shop */` on a line of its own between complete rules to target both pages. Use `/* @routes * */` to resume shared rules. Each page inlines one minified stylesheet whose SHA-256 hash matches its content security policy.
- Static HTML pages send `Cache-Control: public, max-age=300, stale-while-revalidate=86400` in production (`/projects` shortens caching on stale or degraded empty responses). Public images (including AVIF/WebP portrait variants generated by `scripts/optimize-images.mjs`), icons and the resume PDF use a one-day cache with one week of stale-while-revalidate in production.
- `app/speculation-rules/route.ts`: speculation rules sent through a `Speculation-Rules` response header on every page (no `<script>`). Chromium prerenders a same-origin page when its link is hovered or pressed; other browsers ignore the header.
- `scripts/render-assets.mjs`: regenerates the committed favicon set and 1200x630 share card (`npm run assets`).
- `app/route.ts` and the route folders: Home, About, Projects, Resume, TCG Shop, Contact, and the catch-all 404.
- `app/sitemap.ts` and `app/robots.ts`: crawler metadata.
- `e2e/site.spec.ts`: HTML, navigation, headers, routing, narrow layouts, and reduced motion.
- `e2e/performance.spec.ts` (Chromium, runs in CI): cold-load request and byte limits, first paint and load time budgets under a throttled connection, and prerendering of hovered links. Budgets are recorded in [VERIFICATION.md](VERIFICATION.md).

## GitHub data

Open **Try three projects** on Home and choose an answer about ticket sales, paper size or a quiz. Each example works in the browser with native disclosures even when the repository list is unavailable. The examples use fixed numbers and send no input to the projects.

The Projects table is generated on the server and revalidated hourly. It shows
public, non-fork repositories with descriptions, excluding the profile repo.
Rows sort by the most recent push and include language, stars, update date, and
HTTP(S) demo links. Requests always list LLRHook's public repositories; an optional
token supplies rate-limit headroom. An empty or failed authenticated listing is
retried without credentials, so an expired token does not hide public projects.
Page timeouts include reading the response body, pagination is bounded and
deduplicated by repository ID, malformed items or nullable `pushed_at` values
are sanitized without breaking the table, and a failed page preserves
repositories already fetched. Concurrent requests coalesce into one upstream
fetch, conditional `If-None-Match` (`304 Not Modified`) revalidation avoids
rate-limit spend when unchanged, and transient upstream failures fall back to
the last-known-good cached list (up to 24 hours). An unavailable cold-start list
shows a direct GitHub link with a shortened cache window so recovery is prompt.
No language, commit, or README requests are made per repository.

## Token stats

`scripts/token-stats.mjs` (Node built-ins only) ports the owner's usage-widget
parsing. It reads Claude Code logs in `~/.claude/projects` and Codex logs in
`~/.codex/sessions` and `~/.codex/archived_sessions`.
Claude Code assistant messages are counted once per message id, at the
largest usage logged for that id (Claude Code logs partial usage while a message
streams), and Codex token counts are summed as per-event deltas of each rollout's cumulative
totals. The CLI streams both plain `.jsonl` and Zstandard `.jsonl.zst` logs.
It retains unfinished records, message totals for deduplication and a set of
rollout names. Duplicate plain, compressed and archived copies count once.
Malformed lines are skipped. A broken archive stops the export before it
replaces the public snapshot. The CLI writes
`data/token-stats.json`: lifetime and 30-day totals, a Claude Code / Codex split,
the top six models, and 90 local
days, each split into input, output, cache-write and cache-read tokens with an
API-equivalent estimate from the script's dated table. The 2027-01-01 additions
cover [GPT-6.3 Astra and GPT-6.1 Terra](https://developers.openai.com/api/docs/pricing),
[GPT-6.2 Astra](https://developers.openai.com/api/docs/models/gpt-6.2-astra) and
[Claude Opus and Sonnet 5.6](https://platform.claude.com/docs/en/build-with-claude/prompt-caching).
The estimate uses global Standard text rates and assumes 30-minute OpenAI cache
writes. Input above 272,000 tokens including cached input uses long context rates
for the full OpenAI request. Subscription charges and accelerated processing
can differ. Unknown names remain grouped under Other and add no cost.
It covers
all available Claude Code and Codex sessions on the machine; deleting source logs
removes their usage from later exports. The file holds no paths, project
names, session ids, prompts or tool names, and is rewritten only when it changes.
`app/lib/tokenStats.ts` defines its type and validator.

`/projects` imports the committed snapshot at build time and renders it as the
token burner panel above the repository table: four stat tiles, the Claude Code /
Codex split, per-model bars and a 90-day chart. Bars and the chart are inline SVG
sized by attributes (the CSP allows no inline styles), each bar has a `<title>`,
and a `<details>` table lists every day as text. Open **Daily numbers as a table**
to jump by month. Each group shows the date range inside the 90-day window
and its token subtotal. A link like `/projects#usage-YYYY-MM` works while that
month is in the window. Use `/projects#activity` for the rolling chart or
`/projects#repositories` for the work list. An invalid snapshot omits the
panel and its jump links. Run `npm run token-stats` and commit `data/token-stats.json` to refresh it.
The public site reads this committed file; it does not read local agent logs.
Export and publication automation is tracked in
[features.md](features.md#open).

## Content and resume

`public/Victor_Ivanov_Resume.pdf` is the public copy of the owner's resume
(`VI_Resume_Public.pdf`, built by the owner's `build_resume.py` outside this repo): the
one-page application resume without the phone number or internal product names. The
`/resume` HTML mirrors that file's content and layout (Arial letter sheet) and prints the
same way. The portrait comes from the public GitHub profile. Public images have no EXIF or
XMP metadata.

## Project records

| Document | Purpose |
| --- | --- |
| [Requirements](docs/SRS.md) | Product requirements and constraints. |
| [Bug tracker](bugs.md) | Known issues and fixes awaiting verification or migration. |
| [Feature tracker](features.md) | Planned work and implementation records. |
| [Changelog](CHANGELOG.md) | Release history, changes, and verification evidence. |
| [Verification](VERIFICATION.md) | Release checks, test baselines, and performance budgets. |

## Release

The existing GitHub integration deploys `main` to the Vercel `my-website`
project and `victorivanov.engineer`. Follow [VERIFICATION.md](VERIFICATION.md)
before release and inspect deployment status afterward. Roll back with a
normal revert and the same deployment path.
