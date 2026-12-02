"""
The generator encodes known effects (docs/synthetic_data.md). These tests check the built warehouse still shows
them, so a change to the generator or the models that silently breaks the business logic is caught.
They need the full dataset (statistical power); on a --small run they are skipped.
"""
import json
from pathlib import Path

import duckdb
import pytest

ROOT = Path(__file__).resolve().parents[1]
DB = ROOT / "warehouse" / "saas.duckdb"
pytestmark = pytest.mark.skipif(not DB.exists(), reason="run `python run_pipeline.py` first")


@pytest.fixture(scope="module")
def con():
    with duckdb.connect(str(DB), read_only=True) as c:
        if c.sql("select count(*) from marts.dim_accounts").fetchall()[0][0] < 20000:
            pytest.skip("effect checks need the full dataset, not --small")
        yield c


def churn_share(con, where):
    return con.sql(f"""select avg((churned_date is not null)::int) from marts.dim_accounts
                       where first_paid_date is not null and {where}""").fetchall()[0][0]


def test_ab_confidence_interval_contains_true_effect():
    r = json.loads((ROOT / "reports" / "ab_test" / "ab_test_results.json").read_text(encoding="utf-8"))
    lo, hi = r["primary"]["rel_lift_ci95_bootstrap"]
    assert lo <= 0.15 <= hi            # generator: variant B multiplies conversion by 1.15


def test_activation_reduces_churn(con):
    assert churn_share(con, "is_activated") < churn_share(con, "not is_activated")


def test_channel_churn_order(con):
    assert churn_share(con, "acquisition_channel = 'paid_social'") > churn_share(con, "acquisition_channel = 'referral'")
    assert churn_share(con, "acquisition_channel = 'paid_social'") > churn_share(con, "acquisition_channel = 'organic'")


def test_business_plan_churns_least(con):
    rates = dict(con.sql("""
        with m as (select account_id, month, plan_id, movement_type,
                          lag(plan_id) over (partition by account_id order by month) as prev_plan_id
                   from marts.fct_mrr)
        select p.plan_name, avg(case when m.movement_type = 'churn' then 1.0 else 0 end)
        from m join marts.dim_plans p on p.plan_id = m.prev_plan_id      -- churn rows carry no plan: use last month's
        group by 1""").fetchall())
    assert rates["Business"] < rates["Pro"] < rates["Starter"]


def test_involuntary_churn_share_is_plausible(con):
    share = con.sql("""select avg((churn_type = 'involuntary')::int) from marts.dim_accounts
                       where churned_date is not null""").fetchall()[0][0]
    assert 0.15 < share < 0.45
