import type { RepoSummary } from "./types";

const GITHUB_API = "https://api.github.com";
const GITHUB_USERNAME = "LLRHook";
const FETCH_TIMEOUT_MS = 8000;
const PER_PAGE = 100;
export const MAX_PAGES = 10;
export const CACHE_TTL_MS = 3600 * 1000;
export const STALE_TTL_MS = 24 * 3600 * 1000;

export type RepoListSource = "live" | "cache" | "stale" | "empty";

export interface RepoListResult {
  repos: RepoSummary[];
  source: RepoListSource;
  degraded: boolean;
}

interface CacheEntry {
  repos: RepoSummary[];
  fetchedAt: number;
  etag: string | null;
  authenticated: boolean;
}

interface PageFetchResult {
  status: "ok" | "not-modified";
  items: unknown[];
  etag: string | null;
}

let cachedEntry: CacheEntry | null = null;
let inFlight: Promise<RepoListResult> | null = null;

export function resetRepoCache(): void {
  cachedEntry = null;
  inFlight = null;
}

function getHeaders(authenticate: boolean, etag?: string | null): HeadersInit {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github.v3+json",
  };
  if (authenticate && process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }
  if (etag) {
    headers["If-None-Match"] = etag;
  }
  return headers;
}

function nonEmptyString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeRepo(value: unknown): RepoSummary | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  if (raw.fork === true || raw.private === true || raw.disabled === true) return null;

  const id = raw.id;
  if (typeof id !== "number" || !Number.isSafeInteger(id) || id < 0) return null;

  const name = nonEmptyString(raw.name);
  const ownerObj = typeof raw.owner === "object" && raw.owner !== null && !Array.isArray(raw.owner)
    ? (raw.owner as Record<string, unknown>)
    : null;
  const owner = ownerObj ? nonEmptyString(ownerObj.login) : null;
  const htmlUrl = nonEmptyString(raw.html_url);
  if (!name || !owner || !htmlUrl || !/^https?:\/\//i.test(htmlUrl)) return null;

  const description = nonEmptyString(raw.description);
  const homepage = nonEmptyString(raw.homepage);
  const language = nonEmptyString(raw.language);
  const starsRaw = raw.stargazers_count;
  const stars = typeof starsRaw === "number" && Number.isFinite(starsRaw) && starsRaw >= 0
    ? Math.trunc(starsRaw)
    : 0;
  const pushedAt = nonEmptyString(raw.pushed_at)
    ?? nonEmptyString(raw.updated_at)
    ?? nonEmptyString(raw.created_at)
    ?? "";

  return { id, name, owner, description, htmlUrl, homepage, language, stars, pushedAt };
}

async function fetchRepoPage(
  input: string,
  init: RequestInit = {},
  timeoutMs = FETCH_TIMEOUT_MS
): Promise<PageFetchResult> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(input, {
      ...init,
      signal: controller.signal,
    });
    const etag = typeof response.headers?.get === "function" ? response.headers.get("etag") : null;
    if (response.status === 304) {
      return { status: "not-modified", items: [], etag };
    }
    if (!response.ok) {
      throw new Error(`GitHub responded ${response.status} ${response.statusText ?? ""}`.trim());
    }
    const batch: unknown = await response.json();
    if (!Array.isArray(batch)) {
      throw new Error("GitHub repository response is not an array");
    }
    return { status: "ok", items: batch, etag };
  } finally {
    clearTimeout(timeout);
  }
}

interface PaginatedFetchOutcome {
  repos: RepoSummary[];
  etag: string | null;
  notModified: boolean;
  failed: boolean;
  pagesFetched: number;
}

async function fetchPaginatedRepos(
  url: string,
  authenticate: boolean,
  conditionalEtag: string | null
): Promise<PaginatedFetchOutcome> {
  const repos: RepoSummary[] = [];
  const seenIds = new Set<number>();
  let page = 1;
  let singlePageEtag: string | null = null;
  let failed = false;

  while (page <= MAX_PAGES) {
    const separator = url.includes("?") ? "&" : "?";
    let result: PageFetchResult;
    try {
      result = await fetchRepoPage(
        `${url}${separator}per_page=${PER_PAGE}&page=${page}&sort=pushed`,
        {
          headers: getHeaders(authenticate, page === 1 ? conditionalEtag : null),
          next: { revalidate: 3600 },
        }
      );
    } catch (err) {
      // A timeout, network error or invalid body must not discard earlier pages.
      console.error(`[github] ${url} request failed (page ${page}):`, err);
      failed = true;
      break;
    }

    if (result.status === "not-modified" && page === 1) {
      return { repos: [], etag: result.etag ?? conditionalEtag, notModified: true, failed: false, pagesFetched: 1 };
    }

    if (result.items.length === 0) break;

    let addedNewId = 0;
    for (const item of result.items) {
      if (typeof item === "object" && item !== null && !Array.isArray(item)) {
        const rawId = (item as Record<string, unknown>).id;
        if (typeof rawId === "number" && Number.isSafeInteger(rawId)) {
          if (seenIds.has(rawId)) continue;
          seenIds.add(rawId);
          addedNewId++;
        }
      }
      const normalized = normalizeRepo(item);
      if (normalized) repos.push(normalized);
    }

    if (page === 1 && result.items.length < PER_PAGE) {
      singlePageEtag = result.etag;
      break;
    }
    // Stop early if a broken upstream repeats the exact same repository IDs.
    if (result.items.length < PER_PAGE || addedNewId === 0) break;
    page++;
  }

  return { repos, etag: singlePageEtag, notModified: false, failed, pagesFetched: page };
}

async function loadRepoList(now: number): Promise<RepoListResult> {
  const publicReposUrl = `${GITHUB_API}/users/${GITHUB_USERNAME}/repos?type=owner`;
  const hasToken = Boolean(process.env.GITHUB_TOKEN);
  const reusableStale = cachedEntry && now - cachedEntry.fetchedAt <= STALE_TTL_MS ? cachedEntry : null;
  const conditionalEtag = reusableStale && reusableStale.authenticated === hasToken ? reusableStale.etag : null;

  // The token supplies rate-limit headroom, never the identity being listed.
  let outcome = await fetchPaginatedRepos(publicReposUrl, hasToken, conditionalEtag);

  if (outcome.notModified && reusableStale) {
    cachedEntry = { ...reusableStale, fetchedAt: now, etag: outcome.etag ?? reusableStale.etag };
    return { repos: cachedEntry.repos, source: "cache", degraded: false };
  }

  let effectiveAuth = hasToken;
  if (hasToken && outcome.repos.length === 0) {
    // The token may be expired, missing scopes, or the request was rate
    // limited. Retry without credentials so the portfolio still
    // renders its public repos instead of an empty "No projects" state.
    console.warn(
      "[github] Authenticated repo fetch returned nothing — falling back to public repos for",
      GITHUB_USERNAME
    );
    const anonEtag = reusableStale && !reusableStale.authenticated ? reusableStale.etag : null;
    outcome = await fetchPaginatedRepos(publicReposUrl, false, anonEtag);
    effectiveAuth = false;

    if (outcome.notModified && reusableStale) {
      cachedEntry = { ...reusableStale, fetchedAt: now, etag: outcome.etag ?? reusableStale.etag, authenticated: false };
      return { repos: cachedEntry.repos, source: "cache", degraded: false };
    }
  }

  if (outcome.repos.length > 0) {
    cachedEntry = {
      repos: outcome.repos,
      fetchedAt: now,
      etag: outcome.failed ? null : outcome.etag,
      authenticated: effectiveAuth,
    };
    return { repos: outcome.repos, source: "live", degraded: outcome.failed };
  }

  if (reusableStale) {
    console.warn("[github] Falling back to last-known-good cached repo list after upstream failure");
    return { repos: reusableStale.repos, source: "stale", degraded: true };
  }

  console.warn("[github] No repos returned from GitHub API");
  return { repos: [], source: "empty", degraded: outcome.failed || true };
}

export async function fetchRepoListWithStatus(options: { bypassFreshCache?: boolean; now?: number } = {}): Promise<RepoListResult> {
  const now = options.now ?? Date.now();

  if (!options.bypassFreshCache && cachedEntry && now - cachedEntry.fetchedAt < CACHE_TTL_MS) {
    return { repos: cachedEntry.repos, source: "cache", degraded: false };
  }

  if (inFlight) {
    return inFlight;
  }

  inFlight = loadRepoList(now).finally(() => {
    inFlight = null;
  });
  return inFlight;
}

export async function fetchRepoList(): Promise<RepoSummary[]> {
  const { repos } = await fetchRepoListWithStatus();
  return repos;
}
