"""Smoke test: print SPY's latest trade price from Alpaca.

Run from the backend/ folder:  uv run python -m scripts.check_alpaca
Output goes to the terminal only; nothing is stored (data licensing, ARCHITECTURE.md section 5).
"""

import sys

from alpaca.common.exceptions import APIError
from alpaca.data.enums import DataFeed
from alpaca.data.historical import StockHistoricalDataClient
from alpaca.data.requests import StockLatestTradeRequest

from green_bull.credentials import MissingSettingError, require_alpaca_keys
from green_bull.settings import Settings

SYMBOL = "SPY"
# The free plan only gets IEX data. Set explicitly, as Alpaca advises, so the
# result doesn't depend on a server-side default.
FEED = DataFeed.IEX


def main() -> int:
    try:
        key, secret = require_alpaca_keys(Settings())
    except MissingSettingError as err:
        print(err)
        return 1

    client = StockHistoricalDataClient(key, secret)
    try:
        trades = client.get_stock_latest_trade(
            StockLatestTradeRequest(symbol_or_symbols=SYMBOL, feed=FEED)
        )
    except APIError as err:
        # Print the HTTP status only, never the request (it carries the keys).
        print(f"Alpaca rejected the request (HTTP {err.status_code}). Check your keys.")
        return 1

    trade = trades[SYMBOL]
    print(f"{SYMBOL} last trade: ${trade.price:,.2f} at {trade.timestamp.isoformat()} (feed: {FEED.value})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
