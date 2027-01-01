// Writes data/token-stats.json, the public "token burner" snapshot on /projects, from
// local coding-agent logs (`npm run token-stats`). Ports the parsing in the owner's
// usage-widget (widget.py scan_claude / scan_codex). The snapshot holds totals by day,
// tool and model only: no paths, project names, session ids, prompts or tool names.
import { createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { pipeline } from "node:stream/promises";
import { createZstdDecompress, zstdDecompressSync } from "node:zlib";

// API list prices in USD per million tokens, from
// https://platform.claude.com/docs/en/about-claude/pricing and
// https://developers.openai.com/api/docs/pricing (standard tier, global routing).
export const PRICES_AS_OF = "2027-01-01";
const CLAUDE_PRICES = {
  "claude-opus-5-6": { input: 4, write5m: 5, write1h: 8, read: 0.2, output: 20 },
  "claude-sonnet-5-6": { input: 2, write5m: 2.5, write1h: 4, read: 0.1, output: 10 },
  "claude-fable-5-2": { input: 8, write5m: 10, write1h: 16, read: 0.2, output: 40 },
  "claude-fable-5-1": { input: 10, write5m: 12.5, write1h: 20, read: 0.25, output: 50 },
  "claude-fable-5": { input: 10, write5m: 12.5, write1h: 20, read: 1, output: 50 },
  "claude-opus-5-5": { input: 4, write5m: 5, write1h: 8, read: 0.2, output: 20 },
  "claude-opus-5": { input: 5, write5m: 6.25, write1h: 10, read: 0.5, output: 25 },
  "claude-opus-4-8": { input: 5, write5m: 6.25, write1h: 10, read: 0.5, output: 25 },
  "claude-sonnet-5-5": { input: 2, write5m: 2.5, write1h: 4, read: 0.1, output: 10 },
  "claude-sonnet-5": { input: 2, write5m: 2.5, write1h: 4, read: 0.2, output: 10 },
  "claude-haiku-5-5": { input: 0.1, write5m: 0.125, write1h: 0.2, read: 0.01, output: 0.5,
    // Prompts over 100,000 tokens (input plus cache reads and writes) pay these instead.
    long: { over: 100_000, input: 0.5, write5m: 0.625, write1h: 1, read: 0.05, output: 2.5 } },
  "claude-haiku-4-5": { input: 1, write5m: 1.25, write1h: 2, read: 0.1, output: 5 },
};
// Requests over 272K input tokens pay the long-context row.
// The log has no retention field. Use the standard 30-minute cache write.
const OPENAI_PRICES = {
  "gpt-6.3-astra": { input: 8, read: 0.4, write: 10, output: 40, long: { over: 272_000, input: 16, read: 0.8, write: 20, output: 60 } },
  "gpt-6.2-astra": { input: 8, read: 0.4, write: 10, output: 40, long: { over: 272_000, input: 16, read: 0.8, write: 20, output: 60 } },
  "gpt-6.1-terra": { input: 1, read: 0.05, write: 1.25, output: 5, long: { over: 272_000, input: 2, read: 0.1, write: 2.5, output: 7.5 } },
  "gpt-6.2-sol": { input: 2, read: 0.1, write: 2.5, output: 10, long: { over: 272_000, input: 4, read: 0.2, write: 5, output: 15 } },
  "gpt-6.1-sol": { input: 2, read: 0.1, write: 2.5, output: 10, long: { over: 272_000, input: 4, read: 0.2, write: 5, output: 15 } },
  "gpt-6-astra": { input: 10, read: 1, write: 12.5, output: 50, long: { over: 272_000, input: 20, read: 2, write: 25, output: 75 } },
  "gpt-6-sol": { input: 2, read: 0.2, write: 2.5, output: 10, long: { over: 272_000, input: 4, read: 0.4, write: 5, output: 15 } },
  "gpt-6-luna": { input: 0.1, read: 0.01, write: 0.125, output: 0.5, long: { over: 272_000, input: 0.2, read: 0.02, write: 0.25, output: 0.75 } },
  "gpt-5.6-sol": { input: 4, read: 0.4, write: 5, output: 20, long: { over: 272_000, input: 8, read: 0.8, write: 10, output: 30 } },
  "gpt-5.6-terra": { input: 2, read: 0.2, write: 2.5, output: 12, long: { over: 272_000, input: 4, read: 0.4, write: 5, output: 18 } },
  "gpt-5.6-luna": { input: 0.2, read: 0.02, write: 0.25, output: 1.2, long: { over: 272_000, input: 0.4, read: 0.04, write: 0.5, output: 1.8 } },
  "gpt-5.5": { input: 5, read: 0.5, write: 0, output: 30, long: { over: 272_000, input: 10, read: 1, write: 0, output: 45 } },
};

export const DAILY_DAYS = 90;
const LAST_DAYS = 30;
const TOP_MODELS = 6;
const MILLION = 1_000_000;

const count = (value) => (Number.isSafeInteger(value) && value > 0 ? value : 0);
const pad = (value) => String(value).padStart(2, "0");

/** Local calendar day, YYYY-MM-DD. */
export function localDay(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
function shiftDay(day, days) {
  const [year, month, date] = day.split("-").map(Number);
  return localDay(new Date(year, month - 1, date + days));
}

/** Strips the context suffix ("[1m]") and snapshot date ("-20251001") from a model id. */
export function normalizeModel(model) {
  return String(model ?? "").toLowerCase().replace(/\[[^\]]*\]$/, "").replace(/-\d{8}$/, "");
}

// Own keys only, so an id such as "constructor" is not read off the prototype.
const priceOf = (prices, model) => (Object.hasOwn(prices, model) ? prices[model] : null);

/**
 * "claude-opus-5-5" -> "Claude Opus 5.5", "gpt-6.1-sol" -> "GPT-6.1 Sol". Only priced
 * models are named; any other id (a custom or proxy model) -> null, shown as Other.
 */
export function modelLabel(model) {
  if (!priceOf(CLAUDE_PRICES, model) && !priceOf(OPENAI_PRICES, model)) return null;
  const title = (word) => word[0].toUpperCase() + word.slice(1);
  const claude = /^claude-([a-z]+)-(\d+)(?:-(\d))?$/.exec(model);
  if (claude) return `Claude ${title(claude[1])} ${claude[2]}${claude[3] ? `.${claude[3]}` : ""}`;
  const gpt = /^gpt-(\d+(?:\.\d+)?)((?:-[a-z]+)*)$/.exec(model);
  if (gpt) return `GPT-${gpt[1]}${gpt[2].split("-").filter(Boolean).map((word) => ` ${title(word)}`).join("")}`;
  return null;
}

/** One Claude Code assistant message: token split and API-equivalent cost (null if unpriced). */
export function claudeUsage(model, usage) {
  const input = count(usage.input_tokens);
  const output = count(usage.output_tokens);
  const cacheWrite = count(usage.cache_creation_input_tokens);
  const cacheRead = count(usage.cache_read_input_tokens);
  // Claude Code splits cache writes by TTL; older logs have only the total (5-minute).
  const write1h = Math.min(count(usage.cache_creation?.ephemeral_1h_input_tokens), cacheWrite);
  const tokens = { input, output, cacheWrite, cacheRead, total: input + output + cacheWrite + cacheRead };
  const base = priceOf(CLAUDE_PRICES, model);
  if (!base) return { tokens, costUsd: null };
  const price = base.long && input + cacheWrite + cacheRead > base.long.over ? base.long : base;
  const costUsd = (input * price.input + (cacheWrite - write1h) * price.write5m + write1h * price.write1h
    + cacheRead * price.read + output * price.output) / MILLION;
  return { tokens, costUsd };
}

/** One Codex token_count delta. Cached and cache-write tokens are part of input_tokens. */
export function codexUsage(model, usage) {
  const allInput = count(usage.input_tokens);
  const cacheRead = Math.min(count(usage.cached_input_tokens), allInput);
  const cacheWrite = Math.min(count(usage.cache_write_input_tokens), allInput - cacheRead);
  const input = allInput - cacheRead - cacheWrite;
  const output = count(usage.output_tokens);
  const tokens = { input, output, cacheWrite, cacheRead, total: allInput + output };
  const base = priceOf(OPENAI_PRICES, model);
  if (!base) return { tokens, costUsd: null };
  const price = allInput > base.long.over ? base.long : base;
  return { tokens, costUsd: (input * price.input + cacheRead * price.read + cacheWrite * price.write + output * price.output) / MILLION };
}

function jsonlFiles(dir, match) {
  if (!dir || !existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true }).map(String).filter((file) => match.test(file.replace(/\\/g, "/"))).sort()
    // Prefer a live plain log when its compressed copy is also present.
    .filter((file) => !file.endsWith(".zst") || !existsSync(join(dir, file.slice(0, -4))))
    .map((file) => join(dir, file));
}

// Yields only the lines that contain one of the markers. Searching the raw buffer
// skips the large tool-result and transcript lines without decoding them.
function* markedRecords(buffer, needles) {
  // Next match of each needle, searched again only once passed, so a rare marker
  // does not rescan the rest of the file on every line.
  const next = needles.map(() => -2);
  let start = 0;
  while (start < buffer.length) {
    let hit = -1;
    needles.forEach((needle, index) => {
      if (next[index] !== -1 && next[index] < start) next[index] = buffer.indexOf(needle, start);
      if (next[index] !== -1 && (hit === -1 || next[index] < hit)) hit = next[index];
    });
    if (hit === -1) return;
    const lineStart = buffer.lastIndexOf(10, hit) + 1;
    let lineEnd = buffer.indexOf(10, hit);
    if (lineEnd === -1) lineEnd = buffer.length;
    start = lineEnd + 1;
    try {
      yield JSON.parse(buffer.toString("utf8", lineStart, lineEnd));
    } catch {
      // A malformed or truncated line is skipped, as in usage-widget.
    }
  }
}

function timestampDay(value) {
  const date = typeof value === "string" ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? localDay(date) : null;
}

function readBuffer({ file, markers, accept }) {
  const raw = readFileSync(file);
  const buffer = file.endsWith(".zst") ? zstdDecompressSync(raw) : raw;
  for (const record of markedRecords(buffer, markers)) accept(record);
}

// Each block passed to the parser starts at a record boundary. Keep partial
// lines as byte slices so split UTF-8 sequences and markers remain intact.
// Concatenate just once per split line, even when it spans many chunks.
async function readStream({ file, markers, accept }) {
  const blockSize = 256 * 1024;
  const input = createReadStream(file, { highWaterMark: blockSize });
  const decode = file.endsWith(".zst") ? [createZstdDecompress({ chunkSize: blockSize })] : [];
  const parse = buffer => {
    for (const record of markedRecords(buffer, markers)) accept(record);
  };
  await pipeline(input, ...decode, async (source) => {
    const pending = [];
    for await (let chunk of source) {
      if (pending.length) {
        const end = chunk.indexOf(10);
        if (end < 0) {
          pending.push(chunk);
          continue;
        }
        pending.push(chunk.subarray(0, end));
        parse(Buffer.concat(pending));
        pending.length = 0;
        chunk = chunk.subarray(end + 1);
      }
      const boundary = chunk.lastIndexOf(10) + 1;
      if (boundary) parse(chunk.subarray(0, boundary));
      if (boundary < chunk.length) pending.push(chunk.subarray(boundary));
    }
    if (pending.length) parse(Buffer.concat(pending));
  });
}

const claudeMarkers = [Buffer.from('"usage"')];
const codexMarkers = [Buffer.from('"turn_context"'), Buffer.from('"token_count"')];

function* claudeSources(dir, add) {
  // Multiple content blocks for the same message repeat its usage. Keep the
  // largest total until all files have been read, preserving first-seen order.
  const byId = new Map();
  function accept(record) {
    const message = record?.message;
    const usage = message?.usage;
    if (!usage || typeof usage !== "object") return;
    const day = timestampDay(record.timestamp);
    if (!day) return;
    const model = normalizeModel(message.model);
    const result = claudeUsage(model, usage);
    if (!result.tokens.total) return;
    const id = typeof message.id === "string" && message.id ? message.id : null;
    if (!id) add(day, "claudeCode", model, result);
    else if ((byId.get(id)?.result.tokens.total ?? -1) < result.tokens.total) byId.set(id, { day, model, result });
  }
  for (const file of jsonlFiles(dir, /\.jsonl(?:\.zst)?$/)) {
    yield { file, markers: claudeMarkers, accept };
  }
  for (const { day, model, result } of byId.values()) add(day, "claudeCode", model, result);
}

const fields = ["input_tokens", "cached_input_tokens", "cache_write_input_tokens", "output_tokens"];

function* codexSources(dir, add) {
  const seen = new Set();
  const dirs = Array.isArray(dir) ? dir : [dir];
  for (const file of dirs.flatMap((root) => jsonlFiles(root, /(^|\/)rollout-[^/]*\.jsonl(?:\.zst)?$/))) {
    // An active rollout takes precedence over an archived copy.
    const name = basename(file).replace(/\.zst$/, "");
    if (seen.has(name)) continue;
    seen.add(name);
    const previous = {};
    let model = "";
    function accept(record) {
      const payload = record?.payload ?? {};
      if (record?.type === "turn_context") model = normalizeModel(payload.model) || model;
      if (record?.type !== "event_msg" || payload.type !== "token_count") return;
      const total = payload.info?.total_token_usage;
      if (!total || typeof total !== "object") return;
      // Each counter is cumulative within its rollout and can reset independently.
      const delta = {};
      for (const key of fields) {
        const value = count(total[key]);
        const last = previous[key] ?? 0;
        delta[key] = value >= last ? value - last : value;
        previous[key] = value;
      }
      const day = timestampDay(record.timestamp);
      if (!day) return;
      const result = codexUsage(model, delta);
      if (result.tokens.total) add(day, "codex", model, result);
    }
    yield { file, markers: codexMarkers, accept };
  }
}

// Preserve the synchronous entry points for callers and small fixture tests.
export function scanClaude(dir, add) {
  for (const source of claudeSources(dir, add)) readBuffer(source);
}

export function scanCodex(dir, add) {
  for (const source of codexSources(dir, add)) readBuffer(source);
}

const emptyCounts = () => ({ input: 0, output: 0, cacheWrite: 0, cacheRead: 0, total: 0 });
const tokenFields = Object.keys(emptyCounts());
const emptyUsage = () => ({ tokens: emptyCounts(), costUsd: 0 });
function addUsage(target, { tokens, costUsd }) {
  for (const key of tokenFields) target.tokens[key] += tokens[key];
  target.costUsd += costUsd ?? 0;
}
const cents = (usage) => ({ tokens: usage.tokens, costUsd: Math.round(usage.costUsd * 100) / 100 });

function collector(today) {
  const snapshot = snapshotBuilder(today);
  const unpriced = new Set();
  const add = (day, tool, model, usage) => {
    if (usage.costUsd === null) unpriced.add(model || "(none)");
    snapshot.add(day, tool, model, usage);
  };
  return { add, finish: () => ({ snapshot: snapshot.finish(), unpriced: [...unpriced].sort() }) };
}

export function collect({ claudeDir, codexDir, codexArchiveDir = "", today }) {
  const { add, finish } = collector(today);
  scanClaude(claudeDir, add);
  scanCodex([codexDir, codexArchiveDir], add);
  return finish();
}

export async function collectStreaming({ claudeDir, codexDir, codexArchiveDir = "", today }) {
  const { add, finish } = collector(today);
  for (const source of claudeSources(claudeDir, add)) await readStream(source);
  for (const source of codexSources([codexDir, codexArchiveDir], add)) await readStream(source);
  return finish();
}

export function buildSnapshot(rows, today) {
  const snapshot = snapshotBuilder(today);
  for (const { day, tool, model, usage } of rows) snapshot.add(day, tool, model, usage);
  return snapshot.finish();
}

// Format each known model just once. Unrecognized log values never become keys.
const labels = new Map([...Object.keys(CLAUDE_PRICES), ...Object.keys(OPENAI_PRICES)]
  .map(model => [model, modelLabel(model)]));

function snapshotBuilder(today) {
  const firstDaily = shiftDay(today, 1 - DAILY_DAYS);
  const firstLast = shiftDay(today, 1 - LAST_DAYS);
  const lifetime = emptyUsage();
  const last30 = emptyUsage();
  const byTool = { claudeCode: emptyUsage(), codex: emptyUsage() };
  const byModel = new Map();
  const daily = new Map();
  for (let day = firstDaily; day <= today; day = shiftDay(day, 1)) daily.set(day, emptyUsage());
  let since = today;
  function add(day, tool, model, usage) {
    if (day > today) return;
    if (day < since) since = day;
    addUsage(lifetime, usage);
    addUsage(byTool[tool], usage);
    if (day >= firstLast) addUsage(last30, usage);
    if (daily.has(day)) addUsage(daily.get(day), usage);
    const label = labels.get(model) ?? "Other";
    byModel.set(label, (byModel.get(label) ?? 0) + usage.tokens.total);
  }
  function finish() {
    const ranked = [...byModel].filter(([label]) => label !== "Other").sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    const other = ranked.slice(TOP_MODELS).reduce((sum, [, tokens]) => sum + tokens, byModel.get("Other") ?? 0);
    const models = [...ranked.slice(0, TOP_MODELS), ...(other ? [["Other", other]] : [])];
    const share = (tokens) => (lifetime.tokens.total ? Math.round((tokens / lifetime.tokens.total) * 10_000) / 10_000 : 0);
    return {
      asOf: today,
      since,
      pricesAsOf: PRICES_AS_OF,
      lifetime: cents(lifetime),
      last30: cents(last30),
      byTool: { claudeCode: cents(byTool.claudeCode), codex: cents(byTool.codex) },
      byModel: models.map(([model, tokens]) => ({ model, tokens, share: share(tokens) })),
      daily: [...daily].map(([date, usage]) => ({ date, tokens: usage.tokens.total, costUsd: cents(usage).costUsd })),
    };
  }
  return { add, finish };
}

async function main() {
  const started = Date.now();
  const out = join(dirname(fileURLToPath(import.meta.url)), "..", "data", "token-stats.json");
  const home = homedir();
  const { snapshot, unpriced } = await collectStreaming({
    claudeDir: join(home, ".claude", "projects"),
    codexDir: join(home, ".codex", "sessions"),
    codexArchiveDir: join(home, ".codex", "archived_sessions"),
    today: localDay(new Date()),
  });
  if (unpriced.length) console.warn(`No list price for ${unpriced.join(", ")}: tokens counted, cost excluded.`);
  const text = `${JSON.stringify(snapshot, null, 2)}\n`;
  // Compare without line endings: a Windows checkout may hold the committed file as CRLF.
  const unchanged = existsSync(out) && readFileSync(out, "utf8").replace(/\r\n/g, "\n") === text;
  if (!unchanged) {
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, text);
  }
  console.log(`${unchanged ? "Unchanged" : "Wrote"} data/token-stats.json: ${snapshot.lifetime.tokens.total.toLocaleString("en-US")} tokens, `
    + `$${snapshot.lifetime.costUsd.toLocaleString("en-US")} API-equivalent, in ${((Date.now() - started) / 1000).toFixed(1)} s.`);
}

if (import.meta.main) await main();
