"""
Temporal-leakage and model-validity tests for the churn model.

* The split windows keep a 3-month purge gap, so no label in one set observes dates inside the next set.
* Features are point-in-time: deleting every row stamped after the cutoff must not change any feature value.
* The evaluated model beats the no-skill baseline on the untouched test set.
"""
import json
import sys
from pathlib import Path

import duckdb
import pandas as pd
import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "analysis"))

from churn_features import FEATURES_SQL, NUM, CAT, TARGET  # noqa: E402
from churn_split import (HORIZON_MONTHS, PURGE_MONTHS, WINDOWS, Window, assign_split, check_windows,  # noqa: E402
                         label_end)

DB = ROOT / "warehouse" / "saas.duckdb"
RESULTS = ROOT / "reports" / "churn_model" / "churn_model_results.json"
needs_pipeline = pytest.mark.skipif(not DB.exists(), reason="run `python run_pipeline.py` first")


# ---------------------------------------------------------------- split boundaries (no data needed)
def test_windows_are_ordered_and_purged():
    check_windows()
    for a, b in zip(WINDOWS, WINDOWS[1:]):
        assert a.last < b.first
        assert label_end(a.last) <= b.first, f"{a.name} labels reach into {b.name}"
        gap = (b.first.year - a.last.year) * 12 + (b.first.month - a.last.month)
        assert gap >= PURGE_MONTHS >= HORIZON_MONTHS


@pytest.mark.parametrize("windows", [
    # adjacent months: the old, leaky layout (train labels run into validation)
    (Window("train", pd.Timestamp("2024-06-30"), pd.Timestamp("2025-03-31")),
     Window("validation", pd.Timestamp("2025-04-30"), pd.Timestamp("2025-06-30"))),
    # overlapping windows
    (Window("train", pd.Timestamp("2024-06-30"), pd.Timestamp("2025-03-31")),
     Window("validation", pd.Timestamp("2025-02-28"), pd.Timestamp("2025-06-30"))),
    # test labels would run past the last day of data
    (Window("train", pd.Timestamp("2024-06-30"), pd.Timestamp("2024-12-31")),
     Window("test", pd.Timestamp("2025-03-31"), pd.Timestamp("2025-11-30"))),
])
def test_leaky_layouts_are_rejected(windows):
    with pytest.raises(ValueError):
        check_windows(windows)


def test_cutoffs_inside_gaps_are_purged():
    cutoffs = pd.Series(pd.date_range("2024-06-30", "2025-09-30", freq="ME"))
    split = assign_split(cutoffs)
    for w in WINDOWS:
        inside = (cutoffs >= w.first) & (cutoffs <= w.last)
        assert (split[inside] == w.name).all()
    gap_months = {"2025-01-31", "2025-02-28", "2025-06-30", "2025-07-31"}
    assert set(cutoffs[split == "purged"].dt.strftime("%Y-%m-%d")) == gap_months


# ---------------------------------------------------------------- point-in-time features
POINT_IN_TIME_VIEWS = {
    "marts.fct_mrr": "month <= date_trunc('month', date '{t}')",
    "marts.fct_usage_monthly": "usage_month <= date_trunc('month', date '{t}') - interval 1 month",
    "marts.fct_payments": "attempted_at <= date '{t}'",
    "marts.fct_product_events": "event_ts <= date '{t}'",
    "staging.stg_subscriptions": "start_date <= date '{t}'",
    "marts.dim_accounts": "true",   # static attributes; churned_date is used only by the label
}


@needs_pipeline
@pytest.mark.parametrize("cutoff", ["2024-12-31", "2025-05-31", "2025-09-30"])
def test_features_unchanged_when_future_data_is_deleted(cutoff):
    month = cutoff[:8] + "01"
    sql = FEATURES_SQL.format(first=month, last=month)
    with duckdb.connect(str(DB), read_only=True) as full:
        expected = full.sql(sql).df()
    with duckdb.connect() as con:
        con.execute(f"attach '{DB.as_posix()}' as w (read_only)")
        con.execute("create schema marts; create schema staging")
        for table, where in POINT_IN_TIME_VIEWS.items():
            con.execute(f"create view {table} as select * from w.{table} where {where.format(t=cutoff)}")
        truncated = con.sql(sql).df()
    assert len(expected) > 0
    cols = ["account_id"] + NUM + CAT
    pd.testing.assert_frame_equal(expected[cols].reset_index(drop=True), truncated[cols].reset_index(drop=True),
                                  check_dtype=False)
    assert TARGET in expected


# ---------------------------------------------------------------- model validity
@needs_pipeline
def test_results_record_purged_windows():
    r = json.loads(RESULTS.read_text(encoding="utf-8"))
    assert r["purge_gap_months"] >= 3
    for w in WINDOWS:
        first, last = r["splits"][w.name]["cutoffs"].split(" .. ")
        assert pd.Timestamp(first) >= w.first and pd.Timestamp(last) <= w.last


@needs_pipeline
def test_selected_model_beats_no_skill_baseline():
    r = json.loads(RESULTS.read_text(encoding="utf-8"))
    best, base = r["test"][r["selected_model"]], r["test"]["baseline_majority"]
    assert r["selection_metric"] == "validation PR-AUC"          # chosen on validation, not test
    assert best["roc_auc"] > 0.6
    assert best["pr_auc"] > 1.5 * base["pr_auc"]                 # base PR-AUC == churn rate
    ci = r["test_confidence_intervals"]
    assert ci["roc_auc_95ci"][0] > 0.5 and ci["pr_auc_95ci"][0] > base["pr_auc"]
