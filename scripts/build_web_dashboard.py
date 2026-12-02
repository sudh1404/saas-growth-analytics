"""
Build the data file for the live web dashboard (site/data/dashboard.json).

The web dashboard (site/) is a static page served by GitHub Pages. It mirrors the Power BI report so it can be
explored in a browser without installing anything. Every number comes from the warehouse and report files built
earlier in the same pipeline run; nothing is typed by hand.
"""
import json
from pathlib import Path

import duckdb
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
DB = ROOT / "warehouse" / "saas.duckdb"
REPORTS = ROOT / "reports"
OUT = ROOT / "site" / "data" / "dashboard.json"


def records(df: pd.DataFrame, digits: int = 4) -> list:
    df = df.copy()
    for c in df.columns:
        if pd.api.types.is_datetime64_any_dtype(df[c]):
            df[c] = df[c].dt.strftime("%Y-%m-%d")
        elif pd.api.types.is_float_dtype(df[c]):
            df[c] = df[c].round(digits)
    return json.loads(df.to_json(orient="records"))


def columnar(df: pd.DataFrame, digits: int = 4) -> dict:
    """Compact column-oriented form for larger tables: {"cols": [...], "rows": [[...], ...]}."""
    rec = records(df, digits)
    cols = list(df.columns)
    return {"cols": cols, "rows": [[r[c] for c in cols] for r in rec]}


def main() -> None:
    with duckdb.connect(str(DB), read_only=True) as con:
        q = lambda sql: con.sql(sql).df()
        kpis = q("""select month, mrr, arr, active_customers, new_customers, churned_customers, logo_churn_rate,
                           new_mrr, expansion_mrr, reactivation_mrr, contraction_mrr, churned_mrr, net_new_mrr,
                           mrr_growth_rate, arpa, nrr_12m, grr_12m, visitors, signups, marketing_spend, paid_cac
                    from marts.agg_kpis_monthly order by month""")
        mrr_plan = q("""select m.month, p.plan_name as plan, sum(m.mrr) as mrr, count(*) filter (where m.mrr > 0) as customers
                        from marts.fct_mrr m join marts.dim_plans p using (plan_id)
                        where m.mrr > 0 group by 1, 2 order by 1, 2""")
        # funnel counts by channel x company size x signup quarter; paid only counts trials that ended by the snapshot
        funnel = q("""select acquisition_channel as channel, company_size as size,
                             strftime(date_trunc('quarter', signup_date), '%Y-Q') || quarter(signup_date) as quarter,
                             count(*) as signups, count(*) filter (where is_onboarded) as onboarded,
                             count(*) filter (where has_created_project) as project,
                             count(*) filter (where is_activated) as activated,
                             count(*) filter (where is_paying_customer) as paid
                      from marts.dim_accounts
                      where signup_date <= date '2025-12-31' - interval 14 day
                      group by all order by all""")
        channels = q("select * from marts.agg_channel_performance order by ltv_to_cac desc")
        spend = q("""select date_trunc('month', date) as month, channel, sum(spend) as spend, sum(new_customers) as new_customers,
                            sum(signups) as signups
                     from marts.fct_marketing_daily group by all order by all""")
        cohorts = q("""select cohort_month, acquisition_channel as channel, months_since_start,
                              cohort_customers, retained_customers, cohort_start_mrr, retained_mrr
                       from marts.agg_cohort_retention order by all""")
        reasons = q("""select churn_type, churn_reason, acquisition_channel as channel,
                              date_trunc('quarter', churned_date) as quarter, count(*) as customers
                       from marts.dim_accounts where churned_date is not null group by all order by all""")
        scores = pd.read_parquet(ROOT / "data" / "marts" / "churn_scores.parquet")
        seg = q("""select current_plan as plan, company_size, count(*) as customers, sum(current_mrr) as mrr
                   from marts.agg_customer_segments where current_mrr > 0 group by all order by all""")

    churn = json.loads((REPORTS / "churn_model" / "churn_model_results.json").read_text(encoding="utf-8"))
    ab = json.loads((REPORTS / "ab_test" / "ab_test_results.json").read_text(encoding="utf-8"))
    fc = json.loads((REPORTS / "forecast" / "forecast_results.json").read_text(encoding="utf-8"))
    forecast = pd.read_csv(REPORTS / "forecast" / "mrr_forecast.csv")
    backtest = pd.read_csv(REPORTS / "forecast" / "backtest_scores.csv")
    b03 = pd.read_csv(REPORTS / "sql_results" / "B03_retention_by_channel.csv")

    scores = scores.assign(churn_probability=scores.churn_probability.round(4),
                           expected_mrr_loss=scores.expected_mrr_loss.round(2),
                           sessions_per_seat_3m=scores.sessions_per_seat_3m.round(1),
                           usage_trend=scores.usage_trend.round(2))[
        ["account_id", "plan_name", "mrr", "company_size", "acquisition_channel", "country", "tenure_months",
         "sessions_per_seat_3m", "usage_trend", "failed_attempts_90d", "tickets_90d", "churn_probability",
         "risk_tier", "expected_mrr_loss", "risk_reasons"]]

    best = churn["selected_model"]
    data = {
        "meta": {"company": "CloudDesk (fictional)", "data": "synthetic", "snapshot": "2025-12-31",
                 "source": "https://github.com/sudh1404/saas-growth-analytics"},
        "kpis_monthly": records(kpis),
        "mrr_by_plan": records(mrr_plan),
        "funnel": columnar(funnel),
        "channels": records(channels),
        "spend_monthly": records(spend, 2),
        "cohorts": columnar(cohorts),
        "retention_by_channel": records(b03),
        "churn_reasons": records(reasons),
        "segments": records(seg),
        "churn_scores": columnar(scores),
        "churn_model": {
            "selected_model": best, "threshold": churn["threshold"], "splits": churn["splits"],
            "split_windows": churn["split_windows"], "purge_gap_months": churn["purge_gap_months"],
            "test": {k: {m: v for m, v in d.items()} for k, d in churn["test"].items()},
            "test_ci": churn["test_confidence_intervals"], "importance": churn["permutation_importance"],
            "tiers": churn["scored_tiers"], "assumptions": churn["assumptions"]},
        "ab_test": ab,
        "forecast": {"selected_model": fc.get("selected_model"), "rows": records(forecast), "backtest": records(backtest)},
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(data, separators=(",", ":"), default=str), encoding="utf-8")
    print(f"wrote {OUT.relative_to(ROOT)} ({OUT.stat().st_size / 1024:,.0f} KB)")


if __name__ == "__main__":
    main()
