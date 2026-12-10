"""Smoke test: snapshots and recent daily bars for the whole watchlist, from Alpaca.

Run from the backend/ folder:  uv run python -m scripts.check_market_data
Output goes to the terminal only; nothing is stored (data licensing, ARCHITECTURE.md section 5).
"""

import sys
from datetime import timedelta

from green_bull.credentials import MissingSettingError
from green_bull.market_data import AlpacaMarketData, MarketDataError
from green_bull.settings import Settings
from green_bull.watchlist import load_watchlist

SHOW = ["SPY", "QQQ", "XLK", "AAPL", "BRK.B"]  # a few rows to eyeball; counts cover all
BAR_DAYS = 10  # calendar days of history: about a week of sessions


def main() -> int:
    symbols = load_watchlist().tradable_symbols()
    try:
        provider = AlpacaMarketData.from_settings(Settings())
        snapshots = provider.get_snapshots(symbols)
        start = provider.today() - timedelta(days=BAR_DAYS)
        bars = provider.get_daily_bars(symbols, start=start)
    except (MissingSettingError, MarketDataError) as err:
        print(err)
        return 1

    print(f"Snapshots (IEX): {len(snapshots.data)}/{len(symbols)} symbols")
    for symbol in SHOW:
        s = snapshots.data.get(symbol)
        if s is None:
            print(f"  {symbol:6} -")
            continue
        change = f"{s.change_pct:+.2f}%" if s.change_pct is not None else "n/a"
        print(f"  {symbol:6} {s.price:>10,.2f}  {change:>8}  at {s.as_of.isoformat()}")

    print(f"\nDaily bars (SIP, adjusted, since {start}): {len(bars.data)}/{len(symbols)} symbols")
    for symbol in SHOW:
        series = bars.data.get(symbol, [])
        if series:
            last = series[-1]
            print(f"  {symbol:6} {len(series)} bars, last {last.date} close {last.close:,.2f}")
        else:
            print(f"  {symbol:6} -")

    for label, missing in (("snapshots", snapshots.missing), ("bars", bars.missing)):
        if missing:
            print(f"\nMissing {label}: {', '.join(missing)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
