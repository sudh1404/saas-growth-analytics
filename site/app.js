/* CloudDesk web dashboard. Data: data/dashboard.json, built by scripts/build_web_dashboard.py. */
(async function () {
  const { fmt, SERIES } = D;
  D.setupChartDefaults();
  let data;
  try { data = await D.loadJSON("data/dashboard.json"); } catch (e) { return D.fail(e); }

  const unpack = (t) => t.rows.map((r) => Object.fromEntries(t.cols.map((c, i) => [c, r[i]])));
  const sum = (a, f) => a.reduce((s, x) => s + (f ? f(x) : x), 0);
  const NAMES = { saas_bridge: "SaaS bridge", mrr: "MRR", tickets_90d: "Support tickets (90 days)", sessions_per_seat_3m: "Sessions per seat (3 months)",
    failed_attempts_90d: "Failed payments (90 days)", tenure_months: "Tenure (months)", tickets_total: "Support tickets (all time)",
    failed_attempts_total: "Failed payments (all time)", usage_trend: "Usage trend", is_activated: "Activated", log_seats: "Seats (log)",
    no_usage_history: "No usage history", missing_usage_months: "Missing usage months" };
  const nice = (s) => NAMES[s] || String(s).replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
  const CHANNELS = ["organic", "paid_search", "paid_social", "referral", "content", "partner"];
  const chColor = Object.fromEntries(CHANNELS.map((c, i) => [c, SERIES[i]]));
  const PLANS = ["Starter", "Pro", "Business"];
  const k = data.kpis_monthly, last = k[k.length - 1], yearAgo = k[k.length - 13];
  const monthLabels = k.map((r) => fmt.month(r.month));
  const moneyAxis = { ticks: { callback: (x) => fmt.compact(x, "$") } };
  const pctAxis = (d = 0) => ({ ticks: { callback: (x) => fmt.pct(x, d) } });

  /* ============ OVERVIEW ============ */
  function overview() {
    D.kpis("#ov-kpis", [
      { label: "MRR (Dec 2025)", value: fmt.money(last.mrr), sub: `+${fmt.pct(last.mrr / yearAgo.mrr - 1, 0)} vs Dec 2024`, tone: "good" },
      { label: "ARR run-rate", value: fmt.compact(last.arr, "$"), sub: "MRR × 12" },
      { label: "Active customers", value: fmt.int(last.active_customers), sub: `${fmt.int(last.new_customers)} new in Dec` },
      { label: "Net revenue retention", value: fmt.pct(last.nrr_12m, 0), sub: "trailing 12 months, below 100%", tone: "bad" },
      { label: "Gross revenue retention", value: fmt.pct(last.grr_12m, 0), sub: "trailing 12 months" },
      { label: "ARPA", value: fmt.money(last.arpa, 2), sub: "MRR per paying account" },
      { label: "Paid CAC", value: fmt.money(last.paid_cac), sub: "Dec 2025, media cost only" },
    ]);
    const months = [...new Set(data.mrr_by_plan.map((r) => r.month))].sort();
    D.chart("ov-mrr", {
      type: "bar",
      data: { labels: months.map(fmt.month), datasets: PLANS.map((p, i) => ({
        label: p, backgroundColor: SERIES[i], borderColor: "#fff", borderWidth: { top: 2 }, borderSkipped: "start",
        data: months.map((m) => (data.mrr_by_plan.find((r) => r.month === m && r.plan === p) || {}).mrr || 0) })) },
      options: { scales: { x: { stacked: true, grid: { display: false } }, y: { stacked: true, ...moneyAxis } },
        interaction: { mode: "index", intersect: false },
        plugins: { tooltip: { callbacks: { label: (c) => ` ${c.dataset.label}: ${fmt.money(c.raw)}`,
          footer: (items) => `Total: ${fmt.money(sum(items, (i) => i.raw))}` } } } },
    });
    const y25 = k.filter((r) => r.month.startsWith("2025"));
    const newM = sum(y25, (r) => r.new_mrr), lost = -sum(y25, (r) => r.churned_mrr + r.contraction_mrr);
    const biz = data.mrr_by_plan.filter((r) => r.month === months[months.length - 1]);
    const bizShare = (biz.find((r) => r.plan === "Business") || {}).mrr / sum(biz, (r) => r.mrr);
    document.getElementById("ov-findings").innerHTML = [
      `<b>Growth is strong but slowing:</b> month-over-month MRR growth fell from ${fmt.pct(y25[0].mrr_growth_rate)} (Jan 2025) to ${fmt.pct(last.mrr_growth_rate)} (Dec).`,
      `<b>Retention is the constraint:</b> NRR ${fmt.pct(last.nrr_12m, 0)}, GRR ${fmt.pct(last.grr_12m, 0)}. Churn and contraction removed ${fmt.money(lost)} of MRR in 2025, ${fmt.pct(lost / newM, 0)} of new MRR.`,
      `<b>Business plan carries revenue:</b> ${fmt.pct(bizShare, 0)} of MRR.`,
      `<b>Biggest levers:</b> activation (see Acquisition), payment-failure churn (see Retention) and the pricing-page change (see A/B test).`,
    ].map((x) => `<li>${x}</li>`).join("");

    const parts = [["new_mrr", "New", 0], ["expansion_mrr", "Expansion", 2], ["reactivation_mrr", "Reactivation", 6],
      ["contraction_mrr", "Contraction", 3], ["churned_mrr", "Churned", 7]];
    D.chart("ov-bridge", {
      type: "bar",
      data: { labels: monthLabels, datasets: [
        ...parts.map(([key, label, ci]) => ({ type: "bar", label, data: k.map((r) => r[key]), backgroundColor: SERIES[ci], stack: "s", borderColor: "#fff", borderWidth: 1 })),
        { type: "line", label: "Net new MRR", data: k.map((r) => r.net_new_mrr), borderColor: "#1f2329", backgroundColor: "#1f2329", pointRadius: 2 } ] },
      options: { scales: { x: { stacked: true, grid: { display: false } }, y: { stacked: true, ...moneyAxis } },
        interaction: { mode: "index", intersect: false },
        plugins: { tooltip: { callbacks: { label: (c) => ` ${c.dataset.label}: ${fmt.money(c.raw)}` } } } },
    });
    document.getElementById("ov-bridge-note").innerHTML =
      `In 2025 new MRR was <b>${fmt.money(newM)}</b>; the existing base lost <b>${fmt.money(lost)}</b> to churn and contraction and added ${fmt.money(sum(y25, (r) => r.expansion_mrr))} in expansion. Growth is driven by new customers.`;
  }

  /* ============ ACQUISITION ============ */
  const funnel = unpack(data.funnel);
  const quarters = [...new Set(funnel.map((r) => r.quarter))].sort();
  function setupAcq() {
    D.options("#ac-channel", ["", ...CHANNELS], (x) => (x ? nice(x) : "All channels"));
    D.options("#ac-size", ["", "1-10", "11-50", "51-200", "201+", "Unknown"], (x) => (x ? x + " employees" : "All sizes").replace("Unknown employees", "Unknown"));
    D.options("#ac-from", quarters, (x) => x.replace("-", " "), quarters[0]);
    D.options("#ac-to", quarters, (x) => x.replace("-", " "), quarters[quarters.length - 1]);
    ["ac-channel", "ac-size", "ac-from", "ac-to"].forEach((id) => document.getElementById(id).addEventListener("change", acquisition));
    document.getElementById("ac-reset").addEventListener("click", () => {
      ["ac-channel", "ac-size"].forEach((id) => (document.getElementById(id).value = ""));
      document.getElementById("ac-from").value = quarters[0]; document.getElementById("ac-to").value = quarters[quarters.length - 1];
      acquisition();
    });
    const ch = data.channels;
    D.table("#ac-table", [
      { key: "channel", label: "Channel", render: (x) => nice(x) },
      { key: "channel_type", label: "Type" },
      { key: "signups", label: "Signups", num: true, render: fmt.int },
      { key: "signup_to_paid_rate", label: "Signup → paid", num: true, render: (x) => fmt.pct(x) },
      { key: "new_customers", label: "Customers", num: true, render: fmt.int },
      { key: "spend", label: "Spend", num: true, render: (x) => (x ? fmt.money(x) : "–") },
      { key: "cac", label: "CAC", num: true, render: (x) => (x ? fmt.money(x) : "–") },
      { key: "ltv", label: "LTV", num: true, render: (x) => fmt.money(x) },
      { key: "ltv_to_cac", label: "LTV / CAC", num: true, render: (x) => (x ? fmt.num(x) + "×" : "–") },
      { key: "cac_payback_months", label: "Payback (months)", num: true, render: (x) => (x ? fmt.num(x) : "–") },
      { key: "share_of_current_mrr", label: "Share of MRR", num: true, render: (x) => fmt.pct(x) },
    ], ch, { sort: "ltv_to_cac", dir: -1 });
    const paid = ["paid_search", "paid_social", "content", "partner"];
    const months = [...new Set(data.spend_monthly.map((r) => r.month))].sort();
    D.chart("ac-spend", {
      type: "bar",
      data: { labels: months.map(fmt.month), datasets: paid.map((c) => ({ label: nice(c), backgroundColor: chColor[c], borderColor: "#fff", borderWidth: 1,
        data: months.map((m) => (data.spend_monthly.find((r) => r.month === m && r.channel === c) || {}).spend || 0) })) },
      options: { scales: { x: { stacked: true, grid: { display: false } }, y: { stacked: true, ...moneyAxis } },
        interaction: { mode: "index", intersect: false },
        plugins: { tooltip: { callbacks: { label: (c) => ` ${c.dataset.label}: ${fmt.money(c.raw)}` } } } },
    });
  }
  function acquisition() {
    const c = document.getElementById("ac-channel").value, s = document.getElementById("ac-size").value;
    const q0 = document.getElementById("ac-from").value, q1 = document.getElementById("ac-to").value;
    const inPeriod = (r) => r.quarter >= q0 && r.quarter <= q1 && (!s || r.size === s);
    const rows = funnel.filter((r) => inPeriod(r) && (!c || r.channel === c));
    const t = (f) => sum(rows, (r) => r[f]);
    const S = t("signups"), A = t("activated"), P = t("paid");
    D.kpis("#ac-kpis", [
      { label: "Signups", value: fmt.int(S) },
      { label: "Onboarding completed", value: fmt.pct(t("onboarded") / S), sub: "of signups" },
      { label: "Activation rate", value: fmt.pct(A / S), sub: "invited a teammate" },
      { label: "Signup → paid", value: fmt.pct(P / S), sub: `${fmt.int(P)} paying customers` },
    ]);
    const steps = [["Signed up", S], ["Completed onboarding", t("onboarded")], ["Created a project", t("project")], ["Invited a teammate (activated)", A], ["Became paying", P]];
    D.chart("ac-funnel", {
      type: "bar",
      data: { labels: steps.map((x) => x[0]), datasets: [{ label: "Share of signups", data: steps.map((x) => x[1] / S),
        backgroundColor: steps.map((_, i) => (i === 4 ? SERIES[2] : SERIES[0])), counts: steps.map((x) => x[1]) }] },
      options: { indexAxis: "y", scales: { x: { max: 1, ...pctAxis() }, y: { grid: { display: false } } },
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => ` ${fmt.pct(c.raw)} · ${fmt.int(c.dataset.counts[c.dataIndex])} accounts` } } },
        tableFormat: (x) => fmt.pct(x) },
    });
    const lost = 1 - A / t("project");
    document.getElementById("ac-funnel-note").innerHTML =
      `<b>${fmt.pct(lost, 0)}</b> of accounts that create a project never invite a teammate, the largest in-product leak. "Became paying" counts all converters, including those who never activated.`;
    const byCh = CHANNELS.map((ch) => { const r = funnel.filter((x) => inPeriod(x) && x.channel === ch);
      return { ch, rate: sum(r, (x) => x.paid) / Math.max(1, sum(r, (x) => x.signups)) }; }).sort((a, b) => b.rate - a.rate);
    D.chart("ac-conv", {
      type: "bar",
      data: { labels: byCh.map((x) => nice(x.ch)), datasets: [{ label: "Signup → paid", data: byCh.map((x) => x.rate),
        backgroundColor: byCh.map((x) => (c && x.ch !== c ? "#d5dbe3" : chColor[x.ch])) }] },
      options: { indexAxis: "y", scales: { x: pctAxis(), y: { grid: { display: false } } },
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: (q) => ` ${fmt.pct(q.raw)}` } } }, tableFormat: (x) => fmt.pct(x) },
    });
  }

  /* ============ RETENTION ============ */
  const cohorts = unpack(data.cohorts);
  function setupRet() {
    D.options("#re-channel", ["", ...CHANNELS], (x) => (x ? nice(x) : "All channels"));
    ["re-channel", "re-measure"].forEach((id) => document.getElementById(id).addEventListener("change", retention));
    // retention curve by channel (logo, pooled)
    const K = Math.max(...cohorts.map((x) => x.months_since_start));
    D.chart("re-curve", {
      type: "line",
      data: { labels: [...Array(K + 1).keys()].map((m) => "M" + m), datasets: CHANNELS.map((ch) => ({ label: nice(ch), borderColor: chColor[ch], backgroundColor: chColor[ch],
        data: [...Array(K + 1).keys()].map((m) => { const r = cohorts.filter((x) => x.channel === ch && x.months_since_start === m);
          const n = sum(r, (x) => x.cohort_customers); return n ? sum(r, (x) => x.retained_customers) / n : null; }) })) },
      options: { scales: { y: { min: 0.5, max: 1, ...pctAxis() }, x: { grid: { display: false } } }, interaction: { mode: "index", intersect: false },
        plugins: { tooltip: { itemSort: (a, b) => b.raw - a.raw, callbacks: { label: (c) => ` ${c.dataset.label}: ${fmt.pct(c.raw)}` } } }, tableFormat: (x) => fmt.pct(x) },
    });
    const reasons = {};
    data.churn_reasons.forEach((r) => { reasons[r.churn_reason] = (reasons[r.churn_reason] || 0) + r.customers; });
    const rs = Object.entries(reasons).sort((a, b) => b[1] - a[1]), total = sum(rs, (x) => x[1]);
    D.chart("re-reasons", {
      type: "bar",
      data: { labels: rs.map((x) => nice(x[0])), datasets: [{ label: "Churned customers", data: rs.map((x) => x[1]),
        backgroundColor: rs.map((x) => (x[0] === "payment_failure" ? SERIES[7] : SERIES[0])) }] },
      options: { indexAxis: "y", scales: { y: { grid: { display: false } } },
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => ` ${fmt.int(c.raw)} customers (${fmt.pct(c.raw / total, 0)})` } } } },
    });
    const kk = k.filter((r) => r.nrr_12m != null);
    D.chart("re-nrr", {
      type: "line",
      data: { labels: kk.map((r) => fmt.month(r.month)), datasets: [
        { label: "NRR", data: kk.map((r) => r.nrr_12m), borderColor: SERIES[0], backgroundColor: SERIES[0], pointRadius: 2 },
        { label: "GRR", data: kk.map((r) => r.grr_12m), borderColor: SERIES[1], backgroundColor: SERIES[1], pointRadius: 2 }] },
      options: { scales: { y: pctAxis(), x: { grid: { display: false } } }, interaction: { mode: "index", intersect: false },
        plugins: { tooltip: { callbacks: { label: (c) => ` ${c.dataset.label}: ${fmt.pct(c.raw)}` } } }, tableFormat: (x) => fmt.pct(x) },
    });
  }
  function retention() {
    const ch = document.getElementById("re-channel").value, measure = document.getElementById("re-measure").value;
    const rows = cohorts.filter((r) => !ch || r.channel === ch);
    const months = [...new Set(rows.map((r) => r.cohort_month))].sort();
    const maxK = Math.max(...rows.map((r) => r.months_since_start));
    const cell = {};
    rows.forEach((r) => { const key = r.cohort_month + "|" + r.months_since_start; const c = cell[key] || (cell[key] = [0, 0, 0, 0]);
      c[0] += r.retained_customers; c[1] += r.cohort_customers; c[2] += r.retained_mrr; c[3] += r.cohort_start_mrr; });
    const val = (c) => (!c ? null : measure === "logo" ? c[0] / c[1] : c[2] / c[3]);
    const values = months.map((m) => [...Array(maxK + 1).keys()].map((i) => val(cell[m + "|" + i])));
    D.heatmap("#re-heat", months.map(fmt.month), [...Array(maxK + 1).keys()].map((i) => "M" + i), values,
      { min: measure === "logo" ? 0.55 : 0.6, max: measure === "logo" ? 1 : 1.1, corner: "Cohort" });
    const pooled = (m) => { const r = rows.filter((x) => x.months_since_start === m);
      return measure === "logo" ? sum(r, (x) => x.retained_customers) / sum(r, (x) => x.cohort_customers) : sum(r, (x) => x.retained_mrr) / sum(r, (x) => x.cohort_start_mrr); };
    const inv = data.churn_reasons.filter((r) => !ch || r.channel === ch);
    const invShare = sum(inv.filter((r) => r.churn_type === "involuntary"), (r) => r.customers) / sum(inv, (r) => r.customers);
    D.kpis("#re-kpis", [
      { label: "NRR (12 months)", value: fmt.pct(last.nrr_12m, 0), sub: "all channels" },
      { label: "GRR (12 months)", value: fmt.pct(last.grr_12m, 0), sub: "all channels" },
      { label: `Month-6 ${measure === "logo" ? "logo" : "revenue"} retention`, value: fmt.pct(pooled(6)), sub: "cohorts pooled" },
      { label: `Month-12 ${measure === "logo" ? "logo" : "revenue"} retention`, value: fmt.pct(pooled(12)), sub: "cohorts pooled" },
      { label: "Involuntary churn", value: fmt.pct(invShare, 0), sub: "of churned customers: failed payments", tone: "bad" },
    ]);
  }

  /* ============ CHURN RISK ============ */
  const scores = unpack(data.churn_scores);
  const cm = data.churn_model;
  const baseRate = sum(Object.values(cm.splits), (x) => x.rows * x.churn_rate) / sum(Object.values(cm.splits), (x) => x.rows);
  function setupChurn() {
    D.options("#ch-plan", ["", ...PLANS], (x) => x || "All plans");
    D.options("#ch-channel", ["", ...CHANNELS], (x) => (x ? nice(x) : "All channels"));
    ["ch-tier", "ch-plan", "ch-channel"].forEach((id) => document.getElementById(id).addEventListener("change", churn));
    document.getElementById("ch-reason").addEventListener("input", churn);
    document.getElementById("ch-reset").addEventListener("click", () => {
      ["ch-tier", "ch-plan", "ch-channel", "ch-reason"].forEach((id) => (document.getElementById(id).value = "")); churn(); });
    const imp = Object.entries(cm.importance).filter((x) => x[1] > 0.001).sort((a, b) => b[1] - a[1]).slice(0, 10);
    D.chart("ch-imp", {
      type: "bar",
      data: { labels: imp.map((x) => nice(x[0])), datasets: [{ label: "PR-AUC drop", data: imp.map((x) => x[1]), backgroundColor: SERIES[0] }] },
      options: { indexAxis: "y", scales: { y: { grid: { display: false } } }, plugins: { legend: { display: false } } },
    });
    const t = cm.test[cm.selected_model], base = cm.test.baseline_majority, sp = cm.splits, w = cm.split_windows;
    document.getElementById("ch-model").innerHTML = `
      <p class="muted" style="margin-top:0">Target: a paying customer churns within 3 months of a month-end cutoff. Model: <b>${nice(cm.selected_model)}</b>, chosen on validation PR-AUC before the test set was scored once.</p>
      <table class="data"><thead><tr><th>Set</th><th>Cutoffs</th><th>Labels observed until</th><th class="num">Snapshots</th><th class="num">Customers</th><th class="num">Churn rate</th></tr></thead><tbody>
      ${["train", "validation", "test"].map((s) => `<tr><td>${nice(s)}</td><td>${w[s].first_cutoff} → ${w[s].last_cutoff}</td><td>${w[s].labels_observed_until}</td><td class="num">${fmt.int(sp[s].rows)}</td><td class="num">${fmt.int(sp[s].customers)}</td><td class="num">${fmt.pct(sp[s].churn_rate)}</td></tr>`).join("")}
      </tbody></table>
      <div class="insight">A <b>${cm.purge_gap_months}-month purge gap</b> separates the sets, so no training label observes the validation or test months.
      Test results: ROC-AUC <b>${fmt.num(t.roc_auc, 3)}</b> (95% CI ${fmt.num(cm.test_ci.roc_auc_95ci[0], 2)}–${fmt.num(cm.test_ci.roc_auc_95ci[1], 2)}),
      PR-AUC <b>${fmt.num(t.pr_auc, 3)}</b> (CI ${fmt.num(cm.test_ci.pr_auc_95ci[0], 2)}–${fmt.num(cm.test_ci.pr_auc_95ci[1], 2)}) against a ${fmt.pct(base.pr_auc)} base rate.
      At the ${fmt.num(cm.threshold, 2)} action threshold it catches ${fmt.pct(t.recall, 0)} of churners at ${fmt.pct(t.precision, 0)} precision.
      This is a prototype on synthetic data, not a production model.</div>`;
  }
  function churn() {
    const tier = document.getElementById("ch-tier").value, plan = document.getElementById("ch-plan").value;
    const ch = document.getElementById("ch-channel").value, reason = document.getElementById("ch-reason").value.toLowerCase().trim();
    const rows = scores.filter((r) => (!tier || r.risk_tier === tier) && (!plan || r.plan_name === plan) && (!ch || r.acquisition_channel === ch) && (!reason || r.risk_reasons.toLowerCase().includes(reason)));
    const hi = rows.filter((r) => r.risk_tier === "High");
    D.kpis("#ch-kpis", [
      { label: "Customers in view", value: fmt.int(rows.length), sub: `${fmt.money(sum(rows, (r) => r.mrr))} MRR` },
      { label: "High risk", value: fmt.int(hi.length), sub: `${fmt.money(sum(hi, (r) => r.mrr))} MRR`, tone: "bad" },
      { label: "Expected MRR loss (3 months)", value: fmt.money(sum(rows, (r) => r.expected_mrr_loss)), sub: "probability × MRR" },
      { label: "Average churn probability", value: fmt.pct(sum(rows, (r) => r.churn_probability) / Math.max(1, rows.length)), sub: `high-risk threshold ${fmt.num(cm.threshold, 2)}` },
    ]);
    const bins = [...Array(14).keys()].map((i) => i * 0.05);
    const inBin = (r, b, i) => r.churn_probability >= b && (i === bins.length - 1 || r.churn_probability < b + 0.05);
    D.chart("ch-hist", {
      type: "bar",
      data: { labels: bins.map((b, i) => (i === bins.length - 1 ? `${Math.round(b * 100)}%+` : `${Math.round(b * 100)}–${Math.round(b * 100 + 5)}%`)),
        datasets: [["Low", 0], ["Medium", 3], ["High", 7]].map(([t, ci]) => ({ label: t + " risk", backgroundColor: SERIES[ci], borderColor: "#fff", borderWidth: 1,
          data: bins.map((b, i) => rows.filter((r) => r.risk_tier === t && inBin(r, b, i)).length) })) },
      options: { scales: { x: { stacked: true, grid: { display: false }, title: { display: true, text: "predicted probability of churning in the next 3 months" } }, y: { stacked: true } },
        interaction: { mode: "index", intersect: false } },
    });
    document.getElementById("ch-hist-note").innerHTML = `Most customers are low risk. The <b>${fmt.int(hi.length)}</b> high-risk customers (probability ≥ ${fmt.pct(cm.threshold, 0)}) are the CSM call list; medium risk (above the ${fmt.pct(baseRate, 1)} historical base rate) gets automated re-engagement.`;
    D.table("#ch-table", [
      { key: "account_id", label: "Account" },
      { key: "risk_tier", label: "Tier", render: (x) => `<span class="pill ${x.toLowerCase()}">${x}</span>`, sortValue: (r) => r.churn_probability },
      { key: "churn_probability", label: "Probability", num: true, render: (x) => fmt.pct(x) },
      { key: "plan_name", label: "Plan" },
      { key: "mrr", label: "MRR", num: true, render: (x) => fmt.money(x) },
      { key: "acquisition_channel", label: "Channel", render: nice },
      { key: "tenure_months", label: "Tenure (mo)", num: true },
      { key: "tickets_90d", label: "Tickets 90d", num: true },
      { key: "failed_attempts_90d", label: "Failed payments 90d", num: true },
      { key: "risk_reasons", label: "Why flagged" },
    ], rows, { sort: "churn_probability", dir: -1, pageSize: 15 });
  }

  /* ============ A/B TEST ============ */
  function experiment() {
    const ab = data.ab_test, p = ab.primary, s = ab.sample;
    D.kpis("#ab-kpis", [
      { label: "Conversion A (control)", value: fmt.pct(p.conv_A, 2), sub: `${fmt.int(s.n_A)} accounts` },
      { label: "Conversion B (banner)", value: fmt.pct(p.conv_B, 2), sub: `${fmt.int(s.n_B)} accounts` },
      { label: "Relative lift", value: "+" + fmt.pct(p.rel_lift), sub: `95% CI +${fmt.pct(p.rel_lift_ci95_bootstrap[0])} to +${fmt.pct(p.rel_lift_ci95_bootstrap[1])}`, tone: "good" },
      { label: "p-value", value: fmt.num(p.p_value, 4), sub: `z = ${fmt.num(p.z, 2)}` },
      { label: "P(B better than A)", value: fmt.pct(p.bayes_prob_B_better), sub: "Bayesian, flat prior" },
    ]);
    const ci = (x, n) => { const se = Math.sqrt(x * (1 - x) / n); return [x - 1.96 * se, x + 1.96 * se]; };
    const ca = ci(p.conv_A, s.n_A), cb = ci(p.conv_B, s.n_B);
    D.chart("ab-conv", {
      type: "bar",
      data: { labels: ["A · current page", "B · annual-discount banner"], datasets: [
        { label: "Conversion", data: [p.conv_A, p.conv_B], backgroundColor: [SERIES[0], SERIES[2]], barPercentage: 0.5, order: 2 },
        { type: "bar", label: "95% CI", data: [ca, cb], backgroundColor: "#1f2329", barPercentage: 0.03, borderRadius: 0, borderSkipped: false, grouped: false, hideInTable: true, order: 1 }] },
      options: { scales: { y: { min: 0, ...pctAxis() }, x: { grid: { display: false } } },
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => (Array.isArray(c.raw) ? ` 95% CI: ${fmt.pct(c.raw[0])} – ${fmt.pct(c.raw[1])}` : ` ${fmt.pct(c.raw, 2)}`) } } },
        tableFormat: (x) => fmt.pct(x, 2) },
    });
    const pw = ab.power, im = ab.impact;
    document.getElementById("ab-decision").innerHTML = `
      <p style="margin-top:0;font-size:22px;font-weight:700;color:var(--good)">${ab.decision.recommendation || "SHIP"}</p>
      <ul class="list">
        <li>Sample-ratio check passed (p = ${fmt.num(s.srm_p_value, 2)}): randomisation looks healthy.</li>
        <li>Absolute lift +${fmt.pct(p.abs_lift, 2)} (95% CI +${fmt.pct(p.abs_lift_ci95[0], 2)} to +${fmt.pct(p.abs_lift_ci95[1], 2)}); the whole interval is above zero.</li>
        <li>Power for the observed effect: ${fmt.pct(pw.achieved_power_observed_effect, 0)}. Minimum detectable effect at 80% power: +${fmt.pct(pw.mde_rel_80pct_power, 0)} relative.</li>
        <li>If real, adds about <b>${fmt.money(im.incremental_new_mrr_per_month_point)}</b> new MRR per month (95% CI ${fmt.money(im.ci95[0])}–${fmt.money(im.ci95[1])}).</li>
        <li><b>Winner's curse:</b> the observed lift is close to the MDE, so it likely overstates the true effect. Plan on the lower part of the interval.
          (The data generator's true effect is +15%, inside the interval.)</li>
      </ul>`;
    D.table("#ab-guard", [
      { key: "metric", label: "Guardrail" },
      { key: "A", label: "A", num: true, render: (x) => (Array.isArray(x) ? x.map((v) => fmt.pct(v, 0)).join(" / ") : x < 1 ? fmt.pct(x, 2) : fmt.money(x, 2)) },
      { key: "B", label: "B", num: true, render: (x) => (Array.isArray(x) ? x.map((v) => fmt.pct(v, 0)).join(" / ") : x < 1 ? fmt.pct(x, 2) : fmt.money(x, 2)) },
      { key: "test", label: "Test" },
      { key: "p_value", label: "p-value", num: true, render: (x) => fmt.num(x, 3) },
      { key: "status", label: "Status" },
    ], ab.guardrails);
  }

  /* ============ FORECAST ============ */
  function forecast() {
    const f = data.forecast.rows, end = f[f.length - 1];
    const hist = k.slice(-12);
    const labels = [...hist.map((r) => r.month), ...f.map((r) => r.month)].map(fmt.month);
    const pad = (arr) => [...Array(hist.length - 1).fill(null), last.mrr, ...arr];
    D.kpis("#fc-kpis", [
      { label: "MRR Dec 2025 (actual)", value: fmt.money(last.mrr) },
      { label: "Forecast Jun 2026", value: fmt.money(end.mrr_forecast), sub: `+${fmt.pct(end.mrr_forecast / last.mrr - 1, 0)} in 6 months`, tone: "good" },
      { label: "80% interval (Jun 2026)", value: `${fmt.compact(end.lower_80, "$")} – ${fmt.compact(end.upper_80, "$")}` },
      { label: "ARR run-rate (Jun 2026)", value: fmt.compact(end.arr_forecast, "$") },
      { label: "Backtest MAPE", value: fmt.pct(data.forecast.backtest[0].MAPE, 1), sub: `${nice(data.forecast.selected_model)}, horizons 1–6` },
    ]);
    D.chart("fc-line", {
      type: "line",
      data: { labels, datasets: [
        { label: "95% low", data: pad(f.map((r) => r.lower_95)), borderWidth: 0, pointRadius: 0, hideInTable: true },
        { label: "95% interval", data: pad(f.map((r) => r.upper_95)), borderWidth: 0, backgroundColor: "rgba(37,125,224,.12)", fill: "-1", pointRadius: 0 },
        { label: "80% low", data: pad(f.map((r) => r.lower_80)), borderWidth: 0, pointRadius: 0, hideInTable: true },
        { label: "80% interval", data: pad(f.map((r) => r.upper_80)), borderWidth: 0, backgroundColor: "rgba(37,125,224,.22)", fill: "-1", pointRadius: 0 },
        { label: "Actual MRR", data: [...hist.map((r) => r.mrr), ...f.map(() => null)], borderColor: "#1f2329", backgroundColor: "#1f2329" },
        { label: "Forecast", data: pad(f.map((r) => r.mrr_forecast)), borderColor: SERIES[0], backgroundColor: SERIES[0], borderDash: [6, 4] }] },
      options: { scales: { y: moneyAxis, x: { grid: { display: false } } }, interaction: { mode: "index", intersect: false },
        plugins: { legend: { labels: { filter: (i) => !i.text.endsWith("low") } },
          tooltip: { filter: (i) => i.raw != null && !i.dataset.label.endsWith("low"), callbacks: { label: (c) => ` ${c.dataset.label}: ${fmt.money(c.raw)}` } } } },
    });
    const bt = data.forecast.backtest.slice().sort((a, b) => a.MAPE - b.MAPE);
    D.chart("fc-backtest", {
      type: "bar",
      data: { labels: bt.map((r) => nice(r.model)), datasets: [{ label: "MAPE", data: bt.map((r) => r.MAPE),
        backgroundColor: bt.map((r) => (r.model === data.forecast.selected_model ? SERIES[0] : "#c9d3df")) }] },
      options: { indexAxis: "y", scales: { x: pctAxis(), y: { grid: { display: false } } },
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => ` MAPE ${fmt.pct(c.raw, 2)}` } } }, tableFormat: (x) => fmt.pct(x, 2) },
    });
  }

  /* ============ boot: draw each page the first time it is shown ============ */
  const drawn = {};
  const pages = { overview, acquisition: () => { setupAcq(); acquisition(); }, retention: () => { setupRet(); retention(); },
    churn: () => { setupChurn(); churn(); }, experiment, forecast, about: () => {} };
  D.tabs((id) => { if (!drawn[id] && pages[id]) { drawn[id] = true; pages[id](); } });
})();
