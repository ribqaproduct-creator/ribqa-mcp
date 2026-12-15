// Read a ticker and the "Before you trade" market block from the ribqa MCP server.
// Uses the fetch built into Node 18+. These tools need no key; set SENTINEL_MCP_KEY to send one anyway.
// Usage: npm start -- [SYMBOL]   (default BTCUSDT)

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
const PROTOCOL_VERSION = "2025-11-25";

// A wrong or revoked key will not fix itself; 429 and 5xx are retried.
const FATAL_STATUSES = new Set([401, 403]);
const MAX_ATTEMPTS = 4;
const MAX_DELAY_MS = 60_000;

type Json = Record<string, unknown>;

interface ToolResult {
  content?: { type: string; text?: string }[];
  structuredContent?: Json;
  isError?: boolean;
}

/** A key may travel in a header: refuse plain http:// except locally. */
function checkedUrl(raw: string): string {
  const url = new URL(raw);
  if (url.protocol === "https:" || (url.protocol === "http:" && LOCAL_HOSTS.has(url.hostname))) {
    return raw;
  }
  throw new Error(`refusing ${raw}: use https:// so the API key is not sent in clear text`);
}

/** Retry-After as milliseconds: seconds or an HTTP date; 0 when absent or unreadable. */
function retryAfterMs(header: string | null): number {
  const value = header?.trim();
  if (!value) {
    return 0;
  }
  if (/^\d+$/.test(value)) {
    return Number(value) * 1000;
  }
  const when = Date.parse(value);
  return Number.isNaN(when) ? 0 : Math.max(0, when - Date.now());
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const endpoint = checkedUrl(process.env.SENTINEL_MCP_URL ?? "https://ribqa.com/api/v1/mcp");
const key = process.env.SENTINEL_MCP_KEY;
const headers: Record<string, string> = {
  "Content-Type": "application/json",
  Accept: "application/json, text/event-stream",
  "User-Agent": "ribqa-mcp-example/1.0",
};
if (key) {
  headers.Authorization = `Bearer ${key}`;
}

let nextId = 0;

async function post(payload: Json): Promise<Json | null> {
  let delayMs = 1_000;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    let reason: string;
    let waitMs = delayMs;
    try {
      const response = await fetch(endpoint, { method: "POST", headers, body: JSON.stringify(payload) });
      if (response.ok) {
        const text = await response.text();
        return text ? (JSON.parse(text) as Json) : null; // a notification gets 202 and no body
      }
      if (FATAL_STATUSES.has(response.status)) {
        throw new Error(`refused: HTTP ${response.status}; check SENTINEL_MCP_KEY`);
      }
      if (response.status !== 429 && response.status < 500) {
        throw new Error(`HTTP ${response.status}: ${(await response.text()).slice(0, 300)}`);
      }
      waitMs = Math.max(delayMs, retryAfterMs(response.headers.get("retry-after")));
      reason = `HTTP ${response.status}`;
    } catch (error) {
      if (!(error instanceof TypeError)) {
        throw error; // fetch throws TypeError for network failures; anything else is final
      }
      reason = `network error (${error.message})`;
    }
    if (attempt === MAX_ATTEMPTS) {
      throw new Error(`${reason}; giving up after ${attempt} attempts`);
    }
    console.warn(`${reason}; retrying in ${waitMs / 1000}s`);
    await sleep(waitMs);
    delayMs = Math.min(delayMs * 2, MAX_DELAY_MS);
  }
  return null;
}

async function request<T>(method: string, params: Json = {}): Promise<T> {
  const reply = await post({ jsonrpc: "2.0", id: ++nextId, method, params });
  if (!reply || "error" in reply) {
    throw new Error(`${method} failed: ${JSON.stringify(reply?.error)}`);
  }
  return reply.result as T;
}

async function callTool(name: string, args: Json): Promise<Json> {
  const result = await request<ToolResult>("tools/call", { name, arguments: args });
  const data = result.structuredContent ?? (JSON.parse(result.content?.[0]?.text ?? "{}") as Json);
  if (result.isError) {
    throw new Error(`${name}: ${String(data.error ?? JSON.stringify(data))}`);
  }
  return data;
}

/** Each leaf of the market block carries status and as_of; some sit one level down. */
function leafStatus(block: Json): [string, string, string][] {
  const rows: [string, string, string][] = [];
  for (const [name, value] of Object.entries(block)) {
    if (!value || typeof value !== "object") {
      continue;
    }
    const leaf = value as Json;
    if ("status" in leaf) {
      rows.push([name, String(leaf.status), String(leaf.as_of ?? "")]);
      continue;
    }
    for (const [child, inner] of Object.entries(leaf)) {
      if (inner && typeof inner === "object" && "status" in inner) {
        const sub = inner as Json;
        rows.push([`${name}.${child}`, String(sub.status), String(sub.as_of ?? "")]);
      }
    }
  }
  return rows;
}

async function main(): Promise<void> {
  const symbol = (process.argv[2] ?? "BTCUSDT").toUpperCase();

  const info = await request<{ protocolVersion?: string; serverInfo?: Json }>("initialize", {
    protocolVersion: PROTOCOL_VERSION,
    capabilities: {},
    clientInfo: { name: "ribqa-mcp-example", version: "1.0" },
  });
  await post({ jsonrpc: "2.0", method: "notifications/initialized" });
  const server = info.serverInfo ?? {};
  console.log(`server ${String(server.title ?? server.name)} ${String(server.version)}, protocol ${info.protocolVersion}`);

  const t = await callTool("get_ticker", { symbol, window_hours: 24 });
  console.log(
    `\n${t.symbol} last ${t.price}  open ${t.open}  high ${t.high}  low ${t.low}  ` +
      `change ${Number(t.change_pct).toFixed(2)}% over ${t.candles_used} 4h candles (as of ${t.timestamp})`,
  );

  const byt = await callTool("get_before_you_trade", { section: "market", lang: "en" });
  console.log(`\nBefore you trade, market block (generated ${byt.generated_at}):`);
  for (const [name, status, asOf] of leafStatus((byt.market ?? {}) as Json)) {
    console.log(`  ${name.padEnd(28)} ${status.padEnd(12)} ${asOf}`);
  }
  if (byt.disclosure) {
    console.log(`\n${byt.disclosure}`);
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
