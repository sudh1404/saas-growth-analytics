# Synthetic data: how it was generated and how to read the results

CloudDesk is a **fictional company**. Every row in this project is produced by `scripts/generate_data.py`
(fixed seed 42, 24 months: Jan 2024 to Dec 2025). Nothing here is real customer data, and no number in this
repository should be read as an industry benchmark.

Synthetic data was chosen on purpose. A realistic B2B SaaS dataset with subscriptions, invoices, payment retries,
product events, marketing spend and a randomised experiment is not publicly available. Generating it also gives a rare
advantage: **the true effects are known**, so the analysis can be checked against the ground truth.

## What the generator simulates

| Area | How it is generated |
|---|---|
| Signups | Poisson arrivals per day; volume grows linearly over the 2 years, with monthly seasonality and 40% fewer weekend signups |
| Channels | 6 channels (organic, paid search, paid social, referral, content, partner) with different visit-to-signup rates |
| Marketing | Daily spend, clicks and impressions per campaign derived from channel traffic, CPC and CTR assumptions |
| Funnel | Signup → onboarding → project created → teammate invited ("activated") → paid at the end of a 14-day trial |
| Plans | Starter $29, Pro $79, Business $199 per month (Free plan exists but is not billed); plan mix depends on company size |
| Lifecycle | Month by month per paying account: invoice, up to 3 payment attempts, then churn, upgrade, downgrade or stay |
| Usage | Monthly seats and sessions, driven by an account "engagement" score |
| Support | Support tickets per month (Poisson) |
| Experiment | Accounts signing up Jul–Sep 2025 are randomised 50/50 to pricing page A or B |

## Effects deliberately built into the data

These are the mechanisms the analysis is expected to find. The "Recovered" column is measured by the pipeline
on the full dataset (seed 42).

| Built-in effect (ground truth) | Where it shows up | Recovered by the analysis |
|---|---|---|
| Pricing page B multiplies trial-to-paid conversion by **1.15** (+15% relative) | A/B test | +18.4% relative, 95% bootstrap CI +5.5% to +32.6%. The CI contains the true +15%; the point estimate overshoots, as the readout's winner's-curse note warns |
| Activated accounts (invited a teammate) have **0.7×** the churn hazard and higher engagement | Funnel, retention, churn model | 20.0% of activated payers churned vs 28.0% of non-activated (ratio 0.71) |
| Channel churn multipliers: referral 0.75, partner 0.85, organic 1.00, paid search 1.05, content 1.10, paid social 1.30 | Retention by channel, LTV/CAC | Same order: partner/referral churn least (≈20%), paid social most (29%) |
| Base monthly churn by plan: Starter 2.6%, Pro 1.8%, Business 1.0%; ×1.5 in the first 2 months; ×1.2 for 1–10-person companies | Cohorts, churn analysis | Starter churns 3.58%/month vs 1.64% for Business; 30% of churners leave within 2 months |
| A failed final payment attempt causes involuntary churn with 50% probability; first-attempt failure is higher for small companies and Brazil | Churn reasons, churn model | 28% of churn is involuntary (payment failure) |
| Voluntary churners' usage fades over their last 3 months, and their support tickets rise from 0.25 to 0.9 per month | Churn model features | Tickets in the last 90 days and sessions per seat are the top two model drivers |
| Visit-to-signup rate highest for referral (8%) and partner (6%), lowest for paid social (1.8%) | Funnel by channel | Referral has the best visit-to-paid rate |
| Pricing page variant has **no** effect on churn | A/B guardrails | The 60-day churn difference (6.8% vs 3.4%) is not significant after Bonferroni, and the readout treats it as noise. That is correct |

## Deliberate data-quality problems

The generator injects messiness so that cleaning and testing have real work to do. All of it is fixed in the dbt
staging layer and checked by tests.

| Problem | Share | Handled in |
|---|---|---|
| Missing country | 1% of accounts | `stg_accounts` → "Unknown" |
| Country aliases (USA, U.K., Deutschland, Brasil…) | 3% | `stg_accounts` mapping |
| Upper-case channel names | 2% | `stg_accounts` lower-casing |
| Stray whitespace in industry | 1% | `stg_accounts` trim |
| Missing company size | 0.5% | `stg_accounts` → "Unknown" |
| Double-fired tracking events | 0.4% of events | `stg_events` de-duplication |
| Re-delivered ad-platform rows | 0.5% of spend rows | `stg_marketing_spend` de-duplication; `assert_spend_reconciles` test |
| Tracking outage: usage missing for 4% of accounts in Mar 2025 | 1 month | kept as NULL, counted as `missing_usage_months` in the churn model |

Before anything is loaded, `scripts/validate_raw.py` runs 26 hard checks on the raw files (see
`reports/data_quality/raw_validation.md`). After loading, 128 dbt tests check keys, relationships, accepted
values and business rules such as "the MRR bridge reconciles" and "GRR never exceeds NRR".

## What this means for interpreting the results

- **Methods are the point, not the numbers.** The results show that the pipeline, SQL, statistics and model work
  correctly end to end. They say nothing about how real SaaS companies behave.
- **Effects are cleaner than in reality.** Because the drivers were designed in, the analysis finds them more easily
  than it would in real data. Real churn has drivers that are not recorded anywhere.
- **The churn model's strength is bounded by the generator.** Tickets and usage are strong predictors *because* the
  generator links them to churn. On real data the same pipeline would need new feature work.
- **The forecast is helped by the data's shape.** Signups grow linearly in the generator, which suits the
  bridge model's linear new-MRR assumption. That partly explains its low backtest error.
- **The A/B test is the strongest credibility check.** It is the one place where a single true effect is known
  exactly, and the confidence interval contains it.

Tests that confirm the generated data still behaves this way are in `tests/test_synthetic_effects.py`.
