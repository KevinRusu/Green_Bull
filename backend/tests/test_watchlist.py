"""Tests for the watchlist models and loader.

Rule tests build small watchlists from dicts. Two tests load the real
`watchlist.yaml` as a sanity check on the data we ship.
"""

import pytest
from pydantic import ValidationError

from green_bull.watchlist import Watchlist, load_watchlist


def make(**overrides) -> dict:
    """A minimal valid watchlist as a dict; tests change one part at a time."""
    data = {
        "indices": [{"name": "S&P 500", "etf": "SPY"}],
        "end_of_day_indices": [{"name": "VIX", "symbol": "VIX"}],
        "sectors": [
            {"name": "Technology", "etf": "XLK", "stocks": ["AAPL", "MSFT"]},
        ],
        "global_etfs": [{"name": "Japan", "symbol": "EWJ"}],
    }
    data.update(overrides)
    return data


def test_valid_watchlist_loads():
    assert Watchlist.model_validate(make()).sectors[0].etf == "XLK"


def test_tradable_symbols_excludes_end_of_day_indices():
    symbols = Watchlist.model_validate(make()).tradable_symbols()
    assert symbols == ["SPY", "XLK", "AAPL", "MSFT", "EWJ"]
    assert "VIX" not in symbols


def test_duplicate_symbol_across_sections_is_rejected():
    data = make(global_etfs=[{"name": "Again", "symbol": "SPY"}])
    with pytest.raises(ValidationError, match="SPY"):
        Watchlist.model_validate(data)


def test_duplicate_stock_in_one_sector_is_rejected():
    data = make(sectors=[{"name": "T", "etf": "XLK", "stocks": ["AAPL", "AAPL"]}])
    with pytest.raises(ValidationError, match="AAPL"):
        Watchlist.model_validate(data)


@pytest.mark.parametrize("bad", ["aapl", "", " AAPL", "TOOLONGSYMBOL", "AA PL"])
def test_bad_symbol_format_is_rejected(bad):
    data = make(sectors=[{"name": "T", "etf": "XLK", "stocks": [bad]}])
    with pytest.raises(ValidationError):
        Watchlist.model_validate(data)


def test_class_share_symbol_with_dot_is_allowed():
    data = make(sectors=[{"name": "F", "etf": "XLF", "stocks": ["BRK.B"]}])
    assert "BRK.B" in Watchlist.model_validate(data).tradable_symbols()


def test_sector_without_stocks_is_rejected():
    data = make(sectors=[{"name": "T", "etf": "XLK", "stocks": []}])
    with pytest.raises(ValidationError):
        Watchlist.model_validate(data)


def test_unknown_field_is_rejected():
    data = make(sectors=[{"name": "T", "etf": "XLK", "stocks": ["AAPL"], "stoks": []}])
    with pytest.raises(ValidationError):
        Watchlist.model_validate(data)


def test_load_watchlist_reads_a_yaml_file(tmp_path):
    path = tmp_path / "w.yaml"
    path.write_text(
        "indices: [{name: S&P 500, etf: SPY}]\n"
        "end_of_day_indices: []\n"
        "sectors: [{name: Tech, etf: XLK, stocks: [AAPL]}]\n"
        "global_etfs: []\n"
    )
    assert load_watchlist(path).tradable_symbols() == ["SPY", "XLK", "AAPL"]


def test_shipped_watchlist_is_valid_and_complete():
    watchlist = load_watchlist()
    assert len(watchlist.sectors) == 11
    assert all(len(sector.stocks) == 5 for sector in watchlist.sectors)
    assert len(watchlist.tradable_symbols()) == 76
    assert "VIX" not in watchlist.tradable_symbols()
