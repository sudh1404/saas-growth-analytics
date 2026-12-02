"""
Feature and label SQL for the churn model, kept separate so tests can check it for temporal leakage.

Rule: every feature for a snapshot at cutoff T may only use rows stamped on or before T (usage: only complete
months, i.e. usage_month <= T - 1 month). Only the label (churned_next_3m) looks past T.
tests/test_churn_split.py proves this by deleting all data after T and checking the features do not change.
"""

FEATURES_SQL = """
with cutoffs as (
    select cast(d + interval 1 month - interval 1 day as date) as t
    from generate_series(date '{first}', date '{last}', interval 1 month) g(d)
),
active as (
    select c.t, m.account_id, m.plan_id, m.mrr
    from cutoffs c
    join marts.fct_mrr m on m.month = date_trunc('month', c.t) and m.mrr > 0
),
usage as (
    select a.t, a.account_id,
           avg(case when u.usage_month >  date_trunc('month', a.t) - interval 4 month then u.sessions_per_seat end) as sps_3m,
           avg(case when u.usage_month <= date_trunc('month', a.t) - interval 4 month
                     and u.usage_month >  date_trunc('month', a.t) - interval 7 month then u.sessions_per_seat end) as sps_prior_3m,
           avg(case when u.usage_month >  date_trunc('month', a.t) - interval 4 month then u.active_seats end)      as seats_3m,
           count(case when u.usage_month > date_trunc('month', a.t) - interval 4 month and u.sessions is null then 1 end) as missing_usage_months
    from active a
    join marts.fct_usage_monthly u
      on u.account_id = a.account_id and u.usage_month <= date_trunc('month', a.t) - interval 1 month
    group by 1, 2
),
pays as (
    select a.t, a.account_id,
           count(case when not p.is_success and p.attempted_at > a.t - interval 90 day then 1 end) as failed_attempts_90d,
           count(case when not p.is_success then 1 end)                                           as failed_attempts_total
    from active a join marts.fct_payments p on p.account_id = a.account_id and p.attempted_at <= a.t
    group by 1, 2
),
tickets as (
    select a.t, a.account_id,
           count(case when e.event_ts > a.t - interval 90 day then 1 end) as tickets_90d,
           count(*)                                                       as tickets_total
    from active a join marts.fct_product_events e
      on e.account_id = a.account_id and e.event_name = 'support_ticket_opened' and e.event_ts <= a.t
    group by 1, 2
),
activation as (                                     -- activated = first teammate invite ON OR BEFORE the cutoff
    select a.t, a.account_id, 1 as is_activated
    from active a join marts.fct_product_events e
      on e.account_id = a.account_id and e.event_name = 'teammate_invited' and e.event_ts <= a.t
    group by 1, 2
),
changes as (
    select a.t, a.account_id,
           count(case when s.start_reason = 'upgrade' then 1 end)   as upgrades,
           count(case when s.start_reason = 'downgrade' then 1 end) as downgrades
    from active a join staging.stg_subscriptions s on s.account_id = a.account_id and s.start_date <= a.t
    group by 1, 2
)
select
    a.t                                                         as cutoff,
    a.account_id,
    cast(a.plan_id as varchar)                                  as plan,
    a.mrr,
    d.company_size,
    d.acquisition_channel,
    d.country,
    coalesce(v.is_activated, 0)                                 as is_activated,
    datediff('month', d.first_paid_date, a.t)                   as tenure_months,
    coalesce(u.sps_3m, -1)                                      as sessions_per_seat_3m,      -- -1 = no complete usage month yet
    (u.sps_3m is null)::int                                     as no_usage_history,
    coalesce(u.sps_3m / nullif(u.sps_prior_3m, 0), 1)           as usage_trend,
    ln(1 + coalesce(u.seats_3m, 0))                             as log_seats,
    coalesce(u.missing_usage_months, 0)                         as missing_usage_months,
    coalesce(p.failed_attempts_90d, 0)                          as failed_attempts_90d,
    coalesce(p.failed_attempts_total, 0)                        as failed_attempts_total,
    coalesce(k.tickets_90d, 0)                                  as tickets_90d,
    coalesce(k.tickets_total, 0)                                as tickets_total,
    coalesce(c.upgrades, 0)                                     as upgrades,
    coalesce(c.downgrades, 0)                                   as downgrades,
    (d.churned_date is not null and d.churned_date > a.t
       and d.churned_date <= a.t + interval 3 month)::int       as churned_next_3m
from active a
join marts.dim_accounts d using (account_id)
left join usage   u using (t, account_id)
left join pays    p using (t, account_id)
left join tickets k using (t, account_id)
left join changes c using (t, account_id)
left join activation v using (t, account_id)
order by a.t, a.account_id      -- deterministic row order => reproducible model fits
"""

NUM = ["mrr", "is_activated", "tenure_months", "sessions_per_seat_3m", "no_usage_history", "usage_trend", "log_seats",
       "missing_usage_months", "failed_attempts_90d", "failed_attempts_total", "tickets_90d", "tickets_total",
       "upgrades", "downgrades"]
CAT = ["plan", "company_size", "acquisition_channel", "country"]
TARGET = "churned_next_3m"
