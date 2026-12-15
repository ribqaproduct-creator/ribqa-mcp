# Safety policy

Minimum rules for an agent that reads the ribqa MCP server.

- paper mode before live mode
- a daily loss cap
- a maximum number of open positions
- a cooldown per symbol
- an idempotency key per action
- a maximum data age, checked against `as_of`, `timestamp` or `data_age_seconds`

## Required rejections

- reject data whose `status` is not `ok`
- reject data older than your maximum age
- reject duplicate actions (same idempotency key)
- reject malformed prices, take-profit levels or stop-loss values
- reject unsupported symbols or venues
- reject actions that would exceed local risk limits

## Execution boundary

No tool on this server places, changes or cancels an order. Archived signals, backtests and the "Before you trade" read are research data, not execution commands. A live trading path needs local operator approval and execution controls owned by the agent operator.
