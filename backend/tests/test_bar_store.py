"""Tests for the daily bar store (DuckDB).

Each test gets a fresh database file in pytest's temporary folder: no keys,
no network, and nothing touches the real data/ folder.
"""

from datetime import UTC, date, datetime

import duckdb
import pytest

from green_bull.bar_store import DailyBarStore
from green_bull.market_data import DailyBar

T1 = datetime(2026, 12, 1, 22, 0, tzinfo=UTC)
T2 = datetime(2026, 12, 2, 22, 0, tzinfo=UTC)


def bar(symbol: str, day: date, close: float, vwap: float | None = None) -> DailyBar:
    return DailyBar(symbol=symbol, date=day, open=close - 1, high=close + 1,
                    low=close - 2, close=close, volume=1000.0, vwap=vwap)


class Clock:
    """A settable 'now', so tests can check fetched_at."""

    def __init__(self, moment: datetime) -> None:
        self.moment = moment

    def __call__(self) -> datetime:
        return self.moment


@pytest.fixture
def clock() -> Clock:
    return Clock(T1)


@pytest.fixture
def store(tmp_path, clock):
    with DailyBarStore(tmp_path / "bars.duckdb", now=clock) as s:
        yield s


def count_rows(store: DailyBarStore) -> int:
    return sum(row.rows for row in store.summary())


# ---------------------------------------------------------------- schema


def test_creates_the_database_file_and_its_folder(tmp_path):
    path = tmp_path / "nested" / "folder" / "bars.duckdb"
    with DailyBarStore(path):
        pass
    assert path.exists()


def test_reopening_an_existing_database_keeps_the_rows(tmp_path):
    path = tmp_path / "bars.duckdb"
    with DailyBarStore(path) as s:
        s.upsert([bar("SPY", date(2026, 12, 1), 600.0)], adjustment="raw")
    with DailyBarStore(path) as s:  # CREATE TABLE IF NOT EXISTS must not wipe anything
        assert len(s.read("SPY", adjustment="raw")) == 1


def test_unknown_adjustment_is_rejected(store):
    with pytest.raises(ValueError):
        store.upsert([bar("SPY", date(2026, 12, 1), 600.0)], adjustment="bogus")


# ---------------------------------------------------------------- upsert


def test_upserting_the_same_bars_twice_adds_no_duplicates(store):
    bars = [bar("SPY", date(2026, 12, d), 600.0 + d) for d in (1, 2, 3)]
    assert store.upsert(bars, adjustment="raw") == 3
    store.upsert(bars, adjustment="raw")
    assert count_rows(store) == 3


def test_upsert_overwrites_a_restated_value_and_its_fetched_at(store, clock):
    day = date(2026, 12, 1)
    store.upsert([bar("SPY", day, 600.0)], adjustment="all")

    clock.moment = T2  # a later run: a dividend restated the adjusted close
    store.upsert([bar("SPY", day, 597.5, vwap=597.0)], adjustment="all")

    [stored] = store.read("SPY", adjustment="all")
    assert stored.close == 597.5
    assert stored.vwap == 597.0
    assert store.fetched_at("SPY", day, adjustment="all") == T2
    assert count_rows(store) == 1


def test_duplicate_keys_in_one_batch_keep_the_last(store):
    # DuckDB doesn't promise which duplicate wins inside one INSERT, so the store
    # removes duplicates itself. "Last one wins" matches a later fetch winning.
    day = date(2026, 12, 1)
    written = store.upsert([bar("SPY", day, 1.0), bar("SPY", day, 2.0)], adjustment="raw")
    assert written == 1
    [stored] = store.read("SPY", adjustment="raw")
    assert stored.close == 2.0


def test_raw_and_adjusted_rows_for_the_same_day_coexist(store):
    day = date(2026, 12, 1)
    store.upsert([bar("SPY", day, 600.0)], adjustment="raw")
    store.upsert([bar("SPY", day, 590.0)], adjustment="all")
    assert store.read("SPY", adjustment="raw")[0].close == 600.0
    assert store.read("SPY", adjustment="all")[0].close == 590.0


def test_empty_upsert_is_a_no_op(store):
    assert store.upsert([], adjustment="raw") == 0


def test_null_vwap_round_trips(store):
    store.upsert([bar("SPY", date(2026, 12, 1), 600.0, vwap=None)], adjustment="raw")
    assert store.read("SPY", adjustment="raw")[0].vwap is None


# ---------------------------------------------------------------- read


def test_read_filters_by_symbol_and_date_range_oldest_first(store):
    days = [date(2026, 12, d) for d in (4, 1, 3, 2)]  # inserted out of order
    store.upsert([bar("SPY", d, 600.0) for d in days], adjustment="all")
    store.upsert([bar("QQQ", d, 500.0) for d in days], adjustment="all")

    got = store.read("SPY", start=date(2026, 12, 2), end=date(2026, 12, 3), adjustment="all")

    assert [b.date for b in got] == [date(2026, 12, 2), date(2026, 12, 3)]
    assert {b.symbol for b in got} == {"SPY"}
    assert isinstance(got[0], DailyBar)


def test_read_unknown_symbol_returns_empty_list(store):
    assert store.read("NOPE", adjustment="all") == []


# ---------------------------------------------------------------- latest / earliest / summary


def test_latest_and_earliest_dates_per_symbol(store):
    store.upsert([bar("SPY", date(2026, 12, d), 600.0) for d in (1, 2, 3)], adjustment="raw")
    store.upsert([bar("QQQ", date(2026, 12, d), 500.0) for d in (2, 5)], adjustment="raw")
    store.upsert([bar("IWM", date(2026, 12, 9), 200.0)], adjustment="all")  # other adjustment

    assert store.latest_dates("raw") == {"SPY": date(2026, 12, 3), "QQQ": date(2026, 12, 5)}
    assert store.earliest_dates("raw") == {"SPY": date(2026, 12, 1), "QQQ": date(2026, 12, 2)}


def test_latest_dates_on_an_empty_store_is_empty(store):
    assert store.latest_dates("raw") == {}


def test_summary_counts_rows_and_date_range(store):
    store.upsert([bar("SPY", date(2026, 12, d), 600.0) for d in (1, 2, 3)], adjustment="raw")
    store.upsert([bar("SPY", date(2026, 12, d), 590.0) for d in (2, 3)], adjustment="all")

    rows = {(r.symbol, r.adjustment): r for r in store.summary()}

    assert rows[("SPY", "raw")].rows == 3
    assert rows[("SPY", "raw")].first == date(2026, 12, 1)
    assert rows[("SPY", "raw")].last == date(2026, 12, 3)
    assert rows[("SPY", "all")].rows == 2


# ---------------------------------------------------------------- safety


def test_symbol_values_are_bound_not_pasted_into_sql(store):
    # A hostile "symbol" is stored as plain text and the table survives.
    evil = "X'); DROP TABLE daily_bars; --"
    store.upsert([bar(evil, date(2026, 12, 1), 1.0)], adjustment="raw")
    assert store.read(evil, adjustment="raw")[0].symbol == evil
    assert count_rows(store) == 1


# ---------------------------------------------------------------- read-only (used by the API)


def test_read_only_store_reads_existing_rows(tmp_path):
    path = tmp_path / "bars.duckdb"
    with DailyBarStore(path) as writer:
        writer.upsert([bar("SPY", date(2026, 12, 1), 600.0)], adjustment="raw")

    with DailyBarStore(path, read_only=True) as reader:
        assert [b.close for b in reader.read("SPY", adjustment="raw")] == [600.0]


def test_read_only_store_cannot_write(tmp_path):
    path = tmp_path / "bars.duckdb"
    DailyBarStore(path).close()  # create an empty database

    with DailyBarStore(path, read_only=True) as reader:
        with pytest.raises(duckdb.Error):
            reader.upsert([bar("SPY", date(2026, 12, 1), 600.0)], adjustment="raw")


def test_read_only_store_does_not_create_a_missing_file(tmp_path):
    path = tmp_path / "folder" / "bars.duckdb"

    with pytest.raises(duckdb.Error):
        DailyBarStore(path, read_only=True)

    assert not path.exists()
    assert not path.parent.exists()  # not even the folder

