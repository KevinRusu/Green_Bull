"""Backfill (or update) stored daily bars for the whole watchlist, from Alpaca.

Run from the backend/ folder:
    uv run python -m scripts.backfill_daily_bars                    # from 2016-01-01
    uv run python -m scripts.backfill_daily_bars --start 2020-01-01

Safe to re-run: raw bars continue from the newest stored day, adjusted bars are
refreshed over the whole stored range, and nothing is duplicated (ADR 0003).
The database is the file in DATABASE_PATH (default data/green_bull.duckdb,
git-ignored). Never commit it: Alpaca data is for personal use only.
"""

import argparse
import logging
import sys
from datetime import date, timedelta

from green_bull.bar_store import DailyBarStore
from green_bull.bar_sync import sync_daily_bars
from green_bull.credentials import MissingSettingError
from green_bull.market_data import AlpacaMarketData, MarketDataError
from green_bull.settings import REPO_ROOT, Settings
from green_bull.watchlist import load_watchlist

DEFAULT_START = date(2016, 1, 1)  # about where Alpaca's daily history begins


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--start", type=date.fromisoformat, default=DEFAULT_START,
                        help=f"first day for symbols not yet stored (default {DEFAULT_START})")
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    logging.basicConfig(level=logging.WARNING, format="%(levelname)s %(name)s: %(message)s")
    settings = Settings()
    symbols = load_watchlist().tradable_symbols()

    try:
        provider = AlpacaMarketData.from_settings(settings)
    except MissingSettingError as err:
        print(err)
        return 1
    end = provider.today() - timedelta(days=1)  # completed sessions only

    path = settings.database_path
    shown = path.relative_to(REPO_ROOT) if path.is_relative_to(REPO_ROOT) else path
    print(f"Database: {shown}")
    print(f"Syncing {len(symbols)} symbols, raw and adjusted, new symbols from {args.start}, up to {end}.")
    print("This pauses between calls to respect Alpaca's rate limit; a full backfill takes about a minute.\n")

    with DailyBarStore(path) as store:
        try:
            report = sync_daily_bars(provider, store, symbols, start=args.start, end=end)
        except MarketDataError as err:
            print(err)
            return 1
        ranges = {(r.symbol, r.adjustment): r for r in store.summary()}

    print(f"{'symbol':8}{'raw rows':>10}{'adj rows':>10}  {'first':10}  {'last':10}")
    for symbol in symbols:
        raw, adj = ranges.get((symbol, "raw")), ranges.get((symbol, "all"))
        if raw is None and adj is None:
            print(f"{symbol:8}{'-':>10}{'-':>10}")
            continue
        some = raw or adj
        print(f"{symbol:8}{raw.rows if raw else 0:>10}{adj.rows if adj else 0:>10}"
              f"  {some.first}  {some.last}")

    total_raw = sum(r.rows for (_, a), r in ranges.items() if a == "raw")
    total_adj = sum(r.rows for (_, a), r in ranges.items() if a == "all")
    print(f"\n{report.calls} API calls. Rows written this run: "
          f"raw {report.rows_written['raw']:,}, adjusted {report.rows_written['all']:,}.")
    print(f"Stored in total: raw {total_raw:,}, adjusted {total_adj:,}.")
    if report.no_data:
        print(f"No data stored for: {', '.join(report.no_data)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
