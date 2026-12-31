import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { CACHE_TTL_MS, resetRepoCache } from "../lib/github";
import { GET } from "./route";

beforeEach(() => {
  delete process.env.GITHUB_TOKEN;
  resetRepoCache();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  delete process.env.GITHUB_TOKEN;
  resetRepoCache();
});

const syntheticRepo = {
  id: 42,
  name: "synthetic-tool",
  full_name: "LLRHook/synthetic-tool",
  description: "Offline synthetic fixture repository",
  html_url: "https://github.com/LLRHook/synthetic-tool",
  homepage: "https://example.com/synthetic-tool",
  language: "Rust",
  stargazers_count: 12,
  fork: false,
  private: false,
  pushed_at: "2026-12-15T00:00:00Z",
  created_at: "2026-01-01T00:00:00Z",
  topics: [],
  owner: { login: "LLRHook" },
};

describe("GET /projects", () => {
  it("renders synthetic repos with normal browser caching and zero client scripts", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        headers: new Headers({ etag: 'W/"p1"' }),
        json: async () => [syntheticRepo],
      })
    );

    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(response.headers.get("cache-control")).toBe("public, max-age=300, stale-while-revalidate=86400");

    const html = await response.text();
    expect(html).not.toContain("<script");
    expect(html).toContain("synthetic-tool");
    expect(html).toContain('id="burner"');
  });

  it("shortens Cache-Control on cold-start degraded empty response so outages recover quickly", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 503,
        statusText: "Service Unavailable",
        headers: new Headers(),
        json: async () => ({ message: "down" }),
      })
    );

    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("public, max-age=30, stale-while-revalidate=300");

    const html = await response.text();
    expect(html).toContain('class="notice"');
    expect(html).not.toContain("<script");
  });

  it("serves last-known-good repos with a short stale Cache-Control when a refresh fails", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-31T00:00:00Z"));

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: new Headers({ etag: 'W/"p1"' }),
        json: async () => [syntheticRepo],
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 429,
        statusText: "Too Many Requests",
        headers: new Headers(),
        json: async () => ({ message: "rate limited" }),
      });
    vi.stubGlobal("fetch", fetchMock);

    const live = await GET();
    expect(live.headers.get("cache-control")).toBe("public, max-age=300, stale-while-revalidate=86400");
    expect(await live.text()).toContain("synthetic-tool");

    vi.advanceTimersByTime(CACHE_TTL_MS + 1000);
    const stale = await GET();
    expect(stale.status).toBe(200);
    expect(stale.headers.get("cache-control")).toBe("public, max-age=60, stale-while-revalidate=3600");
    const staleHtml = await stale.text();
    expect(staleHtml).toContain("synthetic-tool");
    expect(staleHtml).not.toContain('class="notice"');
  });
});
