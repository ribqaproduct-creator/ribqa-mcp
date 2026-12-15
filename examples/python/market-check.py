"""Read a ticker and the "Before you trade" market block from the ribqa MCP server.

Standard library only. These tools need no key; set SENTINEL_MCP_KEY to send one anyway.
Usage: python market-check.py [SYMBOL]   (default BTCUSDT)
"""

from __future__ import annotations

import json
import os
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from urllib.parse import urlparse

LOCAL_HOSTS = {"localhost", "127.0.0.1", "::1"}
PROTOCOL_VERSION = "2025-11-25"

# A wrong or revoked key will not fix itself; 429 and 5xx are retried.
FATAL_STATUSES = {401, 403}
MAX_ATTEMPTS = 4
MAX_DELAY = 60


def checked_url(url: str) -> str:
    """A key may travel in a header: refuse plain http:// except locally."""
    parsed = urlparse(url)
    if parsed.scheme == "https" or (parsed.scheme == "http" and parsed.hostname in LOCAL_HOSTS):
        return url
    raise SystemExit(f"refusing {url}: use https:// so the API key is not sent in clear text")


def retry_after_seconds(value: str | None) -> float:
    """Retry-After as seconds: a number of seconds or an HTTP date; 0 when absent or unreadable."""
    if not value:
        return 0
    value = value.strip()
    if value.isdigit():
        return float(value)
    try:
        when = parsedate_to_datetime(value)
    except (TypeError, ValueError):
        return 0
    if when.tzinfo is None:
        when = when.replace(tzinfo=timezone.utc)
    return max(0.0, (when - datetime.now(timezone.utc)).total_seconds())


class Client:
    def __init__(self, url: str, key: str | None) -> None:
        self.url = url
        self.headers = {
            "Content-Type": "application/json",
            "Accept": "application/json, text/event-stream",
            "User-Agent": "ribqa-mcp-example/1.0",
        }
        if key:
            self.headers["Authorization"] = f"Bearer {key}"
        self.next_id = 0

    def post(self, payload: dict) -> dict | None:
        body = json.dumps(payload).encode()
        delay = 1.0
        for attempt in range(1, MAX_ATTEMPTS + 1):
            request = urllib.request.Request(self.url, data=body, headers=self.headers, method="POST")
            try:
                with urllib.request.urlopen(request, timeout=30) as response:
                    raw = response.read()
                    return json.loads(raw) if raw else None  # a notification gets 202 and no body
            except urllib.error.HTTPError as error:
                if error.code in FATAL_STATUSES:
                    raise SystemExit(f"refused: HTTP {error.code}; check SENTINEL_MCP_KEY") from error
                if error.code != 429 and error.code < 500:
                    raise SystemExit(f"HTTP {error.code}: {error.read()[:300]!r}") from error
                wait = max(delay, retry_after_seconds(error.headers.get("Retry-After")))
                reason = f"HTTP {error.code}"
            except urllib.error.URLError as error:
                wait, reason = delay, f"network error ({error.reason})"
            if attempt == MAX_ATTEMPTS:
                raise SystemExit(f"{reason}; giving up after {attempt} attempts")
            print(f"{reason}; retrying in {wait:g}s", file=sys.stderr)
            time.sleep(wait)
            delay = min(delay * 2, MAX_DELAY)
        return None

    def request(self, method: str, params: dict | None = None) -> dict:
        self.next_id += 1
        reply = self.post({"jsonrpc": "2.0", "id": self.next_id, "method": method, "params": params or {}})
        if not reply or "error" in reply:
            raise SystemExit(f"{method} failed: {reply and reply.get('error')}")
        return reply["result"]

    def notify(self, method: str) -> None:
        self.post({"jsonrpc": "2.0", "method": method})

    def call_tool(self, name: str, arguments: dict) -> dict:
        result = self.request("tools/call", {"name": name, "arguments": arguments})
        data = result.get("structuredContent")
        if data is None:  # fall back to the text block
            data = json.loads(result["content"][0]["text"])
        if result.get("isError"):
            raise SystemExit(f"{name}: {data.get('error', data)}")
        return data


def leaf_status(block: dict) -> list[tuple[str, str, str]]:
    """Each leaf of the market block carries status and as_of; some sit one level down."""
    rows = []
    for name, value in block.items():
        if not isinstance(value, dict):
            continue
        if "status" in value:
            rows.append((name, value["status"], value.get("as_of", "")))
            continue
        for child, inner in value.items():
            if isinstance(inner, dict) and "status" in inner:
                rows.append((f"{name}.{child}", inner["status"], inner.get("as_of", "")))
    return rows


def main() -> None:
    symbol = (sys.argv[1] if len(sys.argv) > 1 else "BTCUSDT").upper()
    client = Client(
        checked_url(os.getenv("SENTINEL_MCP_URL", "https://ribqa.com/api/v1/mcp")),
        os.getenv("SENTINEL_MCP_KEY") or None,
    )

    info = client.request("initialize", {
        "protocolVersion": PROTOCOL_VERSION,
        "capabilities": {},
        "clientInfo": {"name": "ribqa-mcp-example", "version": "1.0"},
    })
    client.notify("notifications/initialized")
    server = info.get("serverInfo", {})
    print(f"server {server.get('title') or server.get('name')} {server.get('version')}, "
          f"protocol {info.get('protocolVersion')}")

    ticker = client.call_tool("get_ticker", {"symbol": symbol, "window_hours": 24})
    print(f"\n{ticker['symbol']} last {ticker['price']}  open {ticker['open']}  high {ticker['high']}  "
          f"low {ticker['low']}  change {ticker['change_pct']:.2f}% over {ticker['candles_used']} 4h candles "
          f"(as of {ticker['timestamp']})")

    byt = client.call_tool("get_before_you_trade", {"section": "market", "lang": "en"})
    print(f"\nBefore you trade, market block (generated {byt.get('generated_at')}):")
    for name, status, as_of in leaf_status(byt.get("market", {})):
        print(f"  {name:<28} {status:<12} {as_of}")
    if byt.get("disclosure"):
        print(f"\n{byt['disclosure']}")


if __name__ == "__main__":
    main()
