import { fetchRepoListWithStatus } from "../lib/github";
import { render } from "../lib/html";
import { projectsBody, tokenBurner } from "../lib/pages";
import { parseTokenStats } from "../lib/tokenStats";
import type { RepoSummary } from "../lib/types";
import snapshot from "../../data/token-stats.json";

// Committed by `npm run token-stats`; an invalid snapshot omits the panel.
// Pre-rendered once at module load so ISR refreshes never rebuild the 90-day SVG and table.
const stats = parseTokenStats(snapshot);
const burnerHtml = tokenBurner(stats);

const FRESH_CACHE_CONTROL = "public, max-age=300, stale-while-revalidate=86400";
const STALE_CACHE_CONTROL = "public, max-age=60, stale-while-revalidate=3600";
const DEGRADED_CACHE_CONTROL = "public, max-age=30, stale-while-revalidate=300";

export const revalidate = 3600;
export async function GET() {
  let repos: RepoSummary[] = [];
  let cacheControl = FRESH_CACHE_CONTROL;
  try {
    const result = await fetchRepoListWithStatus();
    repos = result.repos;
    if (result.source === "stale") {
      cacheControl = STALE_CACHE_CONTROL;
    } else if (result.source === "empty" && result.degraded) {
      cacheControl = DEGRADED_CACHE_CONTROL;
    }
  } catch (error) {
    console.error("[projects] Repo list failed:", error);
    cacheControl = DEGRADED_CACHE_CONTROL;
  }
  return render("/projects", projectsBody(repos, stats, burnerHtml), 200, {
    "cache-control": cacheControl,
  });
}
