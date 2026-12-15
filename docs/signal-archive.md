# Signal archive

ribqa.com published trade signals from 28 Jul to 3 Nov 2026 and then stopped. The MCP server keeps those signals as an archive. No new signals are published, and none are planned.

The archive is a historical record. It is not a set of instructions, and it does not show that any signal method works going forward.

## Tools that read it

| Tool | What you get now |
|---|---|
| `get_signal_ledger` | `matured_book`: one row per Zurich month (July to November 2026) with published, entered, take-profit and stop-loss counts, and net P&L after the cost model, with and without the BTC regime veto closes. |
| `get_open_signals` | Answers, normally with an empty list |
| `get_vetoed_signals` | Covers the last 7 days only, so the list is empty |

The ledger's daily counters (`headline`, `pnl`, `by_engine`) and the settled-outcome export at `recent_settled.export_path` restart every day at 00:00 Zurich, so with no new signals they stay empty. Read `matured_book` for the record.

## Reading the numbers

- P&L is percentage points summed per trade. It is not an account return.
- Win rates are null below 20 matured outcomes.
- Vetoed and scratched signals are not in the win rate. The veto closes are reported in their own fields.
- Costs follow the ledger's `cost_model`: spot and futures fees per side, plus an estimate of funding on futures.

## Related withdrawals

The BTC chart read stopped giving a direction call on 31 Oct 2026. `get_btc_chart_read` still returns structure and levels; reads from before that date keep their graded calls as part of the record.

The signal events on the WebSocket channel (`signal`, `signal.veto`, `signal.entry`, `signal.stop_to_entry`, `signal.closed`) stopped with the signals.
