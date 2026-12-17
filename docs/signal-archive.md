# Signal archive

ribqa.com published trade signals from 28 Jul to 3 Nov 2026 and then stopped. No new signals are published, and none are planned.

On 17 Dec 2026 the three signal tools were removed from the MCP server: `get_open_signals`, `get_vetoed_signals` and `get_signal_ledger`. `tools/list` no longer returns them, so the signal archive can no longer be read over MCP. The public signal REST endpoint is retired as well: `GET https://ribqa.com/api/public/signals` answers HTTP 410 with a short note.

The WebSocket channel's signal events (`signal`, `signal.veto`, `signal.entry`, `signal.stop_to_entry`, `signal.closed`) have not been sent since 3 Nov 2026.

## What still works

The server keeps 14 tools: market data, the BTC chart read, news, the "Before you trade" read, and your own bots, strategies and backtests. See [mcp-tools.md](mcp-tools.md).

The BTC chart read stopped giving a direction call on 31 Oct 2026. `get_btc_chart_read` still returns structure and levels; reads from before that date keep their graded calls as part of the record.

In `get_before_you_trade`, the falling-knife block came from the signal scanner, which was retired on 17 Dec 2026. It is served with status `unavailable` and reason_code `scanner_retired`.
