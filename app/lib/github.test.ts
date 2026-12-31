import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  CACHE_TTL_MS,
  MAX_PAGES,
  STALE_TTL_MS,
  fetchRepoList,
  fetchRepoListWithStatus,
  resetRepoCache,
} from "./github";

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

describe("fetchRepoList", () => {
  const ghRepo = {
    id: 7,
    name: "proj",
    full_name: "o/proj",
    description: "d",
    html_url: "https://github.com/o/proj",
    homepage: null,
    language: "Go",
    stargazers_count: 5,
    fork: false,
    private: false,
    pushed_at: "2026-01-01T00:00:00Z",
    created_at: "2025-01-01T00:00:00Z",
    topics: ["cli"],
    owner: { login: "o" },
  };

  function stubFetch(
    route: (
      url: string,
      init?: RequestInit
    ) => { ok: boolean; body: unknown; status?: number; headers?: Record<string, string> }
  ) {
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const { ok, body, status, headers } = route(String(input), init);
        return Promise.resolve({
          ok,
          status: status ?? (ok ? 200 : 404),
          headers: new Headers(headers),
          json: () => Promise.resolve(body),
          text: () =>
            Promise.resolve(typeof body === "string" ? body : JSON.stringify(body)),
        } as Response);
      })
    );
  }

  it("lists the portfolio owner's public repositories even when a token is configured", async () => {
    process.env.GITHUB_TOKEN = "test-token";
    stubFetch((url) => {
      expect(url).toContain("/users/LLRHook/repos?type=owner");
      return { ok: true, body: [ghRepo] };
    });
    expect(await fetchRepoList()).toHaveLength(1);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        headers: {
          Accept: "application/vnd.github.v3+json",
          Authorization: "Bearer test-token",
        },
        next: { revalidate: 3600 },
      })
    );
  });

  it("falls back to public when authenticated listing is empty", async () => {
    process.env.GITHUB_TOKEN = "test-token";
    stubFetch((_url, init) => ({
      ok: true,
      body: new Headers(init?.headers).has("Authorization") ? [] : [ghRepo],
    }));
    expect(await fetchRepoList()).toHaveLength(1);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch).toHaveBeenLastCalledWith(
      expect.stringContaining("/users/LLRHook/repos?type=owner"),
      expect.any(Object)
    );
  });

  it("uses public listing without a token", async () => {
    stubFetch((url) => {
      expect(url).toContain("/users/LLRHook/repos?type=owner");
      return { ok: true, body: [ghRepo] };
    });
    await fetchRepoList();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ headers: { Accept: "application/vnd.github.v3+json" } })
    );
  });

  it("filters forks, private repos, and disabled repos", async () => {
    stubFetch(() => ({
      ok: true,
      body: [
        ghRepo,
        { ...ghRepo, id: 8, fork: true },
        { ...ghRepo, id: 9, private: true },
        { ...ghRepo, id: 10, disabled: true },
      ],
    }));
    expect((await fetchRepoList()).map((repo) => repo.id)).toEqual([7]);
  });

  it("maps all summary fields without fetching per-repo data", async () => {
    stubFetch(() => ({ ok: true, body: [ghRepo] }));
    expect(await fetchRepoList()).toEqual([
      {
        id: 7,
        name: "proj",
        owner: "o",
        description: "d",
        htmlUrl: "https://github.com/o/proj",
        homepage: null,
        language: "Go",
        stars: 5,
        pushedAt: "2026-01-01T00:00:00Z",
      },
    ]);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("paginates full batches and deduplicates overlapping repo IDs across pages", async () => {
    stubFetch((url) => ({
      ok: true,
      body: url.includes("page=1&")
        ? Array.from({ length: 100 }, (_, id) => ({ ...ghRepo, id }))
        : [{ ...ghRepo, id: 99 }, { ...ghRepo, id: 100 }],
    }));
    const repos = await fetchRepoList();
    expect(repos).toHaveLength(101);
    expect(new Set(repos.map((r) => r.id)).size).toBe(101);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("caps pagination at MAX_PAGES to prevent runaway loops", async () => {
    stubFetch((url) => {
      const page = Number(new URL(url).searchParams.get("page"));
      return {
        ok: true,
        body: Array.from({ length: 100 }, (_, idx) => ({ ...ghRepo, id: (page - 1) * 100 + idx + 1 })),
      };
    });
    const repos = await fetchRepoList();
    expect(fetch).toHaveBeenCalledTimes(MAX_PAGES);
    expect(repos).toHaveLength(MAX_PAGES * 100);
  });

  it("stops early when an upstream repeats identical page IDs", async () => {
    const repeated = Array.from({ length: 100 }, (_, id) => ({ ...ghRepo, id }));
    stubFetch(() => ({ ok: true, body: repeated }));
    const repos = await fetchRepoList();
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(repos).toHaveLength(100);
  });

  it("skips malformed items and handles nullable pushed_at without discarding valid repos", async () => {
    stubFetch(() => ({
      ok: true,
      body: [
        null,
        "bad",
        { id: 1, name: "no-owner", html_url: "https://github.com/o/no-owner" },
        { ...ghRepo, id: 2, html_url: "javascript:alert(1)" },
        { ...ghRepo, id: 3, pushed_at: null, updated_at: "2026-02-03T00:00:00Z", description: "  trimmed  " },
        { ...ghRepo, id: 4, pushed_at: null, updated_at: null, created_at: "2025-05-06T00:00:00Z" },
      ],
    }));
    expect(await fetchRepoList()).toEqual([
      {
        id: 3,
        name: "proj",
        owner: "o",
        description: "trimmed",
        htmlUrl: "https://github.com/o/proj",
        homepage: null,
        language: "Go",
        stars: 5,
        pushedAt: "2026-02-03T00:00:00Z",
      },
      {
        id: 4,
        name: "proj",
        owner: "o",
        description: "d",
        htmlUrl: "https://github.com/o/proj",
        homepage: null,
        language: "Go",
        stars: 5,
        pushedAt: "2025-05-06T00:00:00Z",
      },
    ]);
  });

  it("degrades to an empty list on a failed listing", async () => {
    stubFetch(() => ({ ok: false, body: null }));
    const result = await fetchRepoListWithStatus();
    expect(result).toEqual({ repos: [], source: "empty", degraded: true });
  });

  it.each([401, 403])("recovers from HTTP %i without reusing rejected credentials", async (status) => {
    process.env.GITHUB_TOKEN = "rejected-token";
    stubFetch((_url, init) =>
      new Headers(init?.headers).has("Authorization")
        ? { ok: false, status, body: { message: "Bad credentials" } }
        : { ok: true, body: [ghRepo] }
    );

    expect(await fetchRepoList()).toHaveLength(1);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch).toHaveBeenLastCalledWith(
      expect.stringContaining("/users/LLRHook/repos?type=owner"),
      expect.objectContaining({ headers: { Accept: "application/vnd.github.v3+json" } })
    );
  });

  it("preserves already fetched repositories when a later response has invalid JSON", async () => {
    const firstPage = Array.from({ length: 100 }, (_, id) => ({ ...ghRepo, id }));
    vi.stubGlobal(
      "fetch",
      vi.fn()
        .mockResolvedValueOnce({ ok: true, status: 200, json: async () => firstPage })
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => {
            throw new SyntaxError("Truncated JSON");
          },
        })
    );

    expect(await fetchRepoList()).toHaveLength(100);
  });

  it("degrades to an empty list when a successful response is not an array", async () => {
    stubFetch(() => ({ ok: true, body: { message: "Unexpected response" } }));
    expect(await fetchRepoList()).toEqual([]);
  });

  it("keeps the timeout active while reading the response body", async () => {
    vi.useFakeTimers();
    let signal: AbortSignal;
    let finishBody!: (value: unknown) => void;
    vi.stubGlobal(
      "fetch",
      vi.fn((_url: string, init: RequestInit) => {
        signal = init.signal!;
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () =>
            new Promise((resolve) => {
              finishBody = resolve;
            }),
        });
      })
    );

    const result = fetchRepoList();
    await vi.advanceTimersByTimeAsync(8000);
    const bodyAborted = signal!.aborted;
    finishBody([]);
    await result;
    expect(bodyAborted).toBe(true);
  });

  it("serves fresh cached repos within TTL without issuing another network request", async () => {
    stubFetch(() => ({ ok: true, body: [ghRepo], headers: { etag: 'W/"abc"' } }));
    const t0 = 1_700_000_000_000;

    const first = await fetchRepoListWithStatus({ now: t0 });
    const second = await fetchRepoListWithStatus({ now: t0 + CACHE_TTL_MS - 1000 });

    expect(first).toMatchObject({ source: "live", degraded: false });
    expect(second).toEqual({ repos: first.repos, source: "cache", degraded: false });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("coalesces concurrent requests into a single in-flight upstream fetch", async () => {
    let resolveFetch!: (value: Response) => void;
    vi.stubGlobal(
      "fetch",
      vi.fn(
        () =>
          new Promise<Response>((resolve) => {
            resolveFetch = resolve;
          })
      )
    );

    const p1 = fetchRepoListWithStatus({ now: 1_000 });
    const p2 = fetchRepoListWithStatus({ now: 1_000 });
    const p3 = fetchRepoListWithStatus({ now: 1_000 });
    expect(fetch).toHaveBeenCalledTimes(1);

    resolveFetch({
      ok: true,
      status: 200,
      headers: new Headers(),
      json: async () => [ghRepo],
    } as Response);

    const results = await Promise.all([p1, p2, p3]);
    expect(results.map((r) => r.repos.length)).toEqual([1, 1, 1]);
  });

  it("revalidates with If-None-Match and refreshes cache on 304 Not Modified without JSON parsing", async () => {
    let calls = 0;
    const jsonSpy = vi.fn(async () => [ghRepo]);
    vi.stubGlobal(
      "fetch",
      vi.fn((_url: string, init?: RequestInit) => {
        calls++;
        if (calls === 1) {
          return Promise.resolve({
            ok: true,
            status: 200,
            headers: new Headers({ etag: 'W/"v1"' }),
            json: jsonSpy,
          } as unknown as Response);
        }
        expect(new Headers(init?.headers).get("If-None-Match")).toBe('W/"v1"');
        return Promise.resolve({
          ok: false,
          status: 304,
          headers: new Headers({ etag: 'W/"v1"' }),
          json: () => {
            throw new Error("304 must not read response body");
          },
        } as unknown as Response);
      })
    );

    const t0 = 1_700_000_000_000;
    const first = await fetchRepoListWithStatus({ now: t0 });
    const second = await fetchRepoListWithStatus({ now: t0 + CACHE_TTL_MS + 1 });

    expect(first.source).toBe("live");
    expect(second).toEqual({ repos: first.repos, source: "cache", degraded: false });
    expect(calls).toBe(2);
    expect(jsonSpy).toHaveBeenCalledTimes(1);
  });

  it("falls back to last-known-good stale cache on transient 429/500 failure and expires after STALE_TTL_MS", async () => {
    let fail = false;
    stubFetch(() =>
      fail ? { ok: false, status: 429, body: { message: "rate limit" } } : { ok: true, body: [ghRepo] }
    );
    const t0 = 1_700_000_000_000;

    const live = await fetchRepoListWithStatus({ now: t0 });
    expect(live.source).toBe("live");

    fail = true;
    const stale = await fetchRepoListWithStatus({ now: t0 + CACHE_TTL_MS + 1 });
    expect(stale).toEqual({ repos: live.repos, source: "stale", degraded: true });

    const expired = await fetchRepoListWithStatus({ now: t0 + STALE_TTL_MS + 1 });
    expect(expired).toEqual({ repos: [], source: "empty", degraded: true });
  });
});
