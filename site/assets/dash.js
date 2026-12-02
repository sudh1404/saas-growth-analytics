/* Shared dashboard helpers: formatting, tabs, KPI cards, Chart.js defaults, sortable tables, heatmaps.
   Charts are drawn with Chart.js (MIT licence, vendored in assets/chart.umd.min.js). */
(function () {
  const css = getComputedStyle(document.documentElement);
  const v = (n) => css.getPropertyValue(n).trim();
  const SERIES = [1, 2, 3, 4, 5, 6, 7, 8].map((i) => v(`--series-${i}`));

  const fmt = {
    int: (x) => (x == null || isNaN(x) ? "–" : Math.round(x).toLocaleString("en-US")),
    num: (x, d = 1) => (x == null || isNaN(x) ? "–" : Number(x).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d })),
    money: (x, d = 0, cur = "$") => (x == null || isNaN(x) ? "–" : (x < 0 ? "-" : "") + cur + Math.abs(x).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d })),
    compact: (x, cur = "") => {
      if (x == null || isNaN(x)) return "–";
      const a = Math.abs(x), s = x < 0 ? "-" : "";
      if (a >= 1e6) return s + cur + (a / 1e6).toFixed(a >= 1e7 ? 1 : 2) + "M";
      if (a >= 1e3) return s + cur + (a / 1e3).toFixed(a >= 1e5 ? 0 : 1) + "K";
      return s + cur + a.toFixed(0);
    },
    pct: (x, d = 1) => (x == null || isNaN(x) ? "–" : (x * 100).toFixed(d) + "%"),
    month: (s) => { const d = new Date(s + (s.length === 7 ? "-01" : "") + "T00:00:00"); return d.toLocaleString("en-US", { month: "short", year: "2-digit" }); },
  };

  /* ---------- tabs (hash routing so each page has its own link) ---------- */
  function tabs(onShow) {
    const links = [...document.querySelectorAll("nav.tabs a")];
    const show = () => {
      const id = (location.hash || "#" + links[0].getAttribute("href").slice(1)).slice(1);
      links.forEach((a) => a.classList.toggle("active", a.getAttribute("href") === "#" + id));
      document.querySelectorAll("section.page").forEach((s) => s.classList.toggle("active", s.dataset.page === id));
      window.scrollTo(0, 0);
      if (onShow) onShow(id);
      Object.values(Chart.instances || {}).forEach((c) => c.resize());
    };
    window.addEventListener("hashchange", show);
    show();
  }

  /* ---------- KPI cards ---------- */
  function kpis(el, items) {
    el = typeof el === "string" ? document.querySelector(el) : el;
    el.innerHTML = items.map((k) => `<div class="kpi" title="${k.title || ""}"><div class="label">${k.label}</div>
      <div class="value">${k.value}</div>${k.sub ? `<div class="sub ${k.tone || ""}">${k.sub}</div>` : ""}</div>`).join("");
  }

  /* ---------- Chart.js defaults + factory ---------- */
  function setupChartDefaults() {
    const d = Chart.defaults;
    d.font.family = v("font-family") || "Inter, Segoe UI, system-ui, sans-serif";
    d.font.size = 12;
    d.color = "#5f6670";
    d.borderColor = v("--grid");
    d.maintainAspectRatio = false;
    d.animation.duration = 300;
    d.plugins.legend.position = "bottom";
    d.plugins.legend.labels.boxWidth = 10;
    d.plugins.legend.labels.boxHeight = 10;
    d.plugins.legend.labels.useBorderRadius = true;
    d.plugins.legend.labels.borderRadius = 2;
    d.plugins.tooltip.backgroundColor = "#1f2329";
    d.plugins.tooltip.padding = 9;
    d.plugins.tooltip.cornerRadius = 6;
    d.plugins.tooltip.boxPadding = 4;
    d.elements.bar.borderRadius = 4;
    d.elements.bar.borderSkipped = "start";
    d.elements.line.borderWidth = 2;
    d.elements.line.tension = 0.25;
    d.elements.line.cubicInterpolationMode = "monotone";
    d.elements.point.radius = 0;
    d.elements.point.hoverRadius = 5;
    d.elements.point.hitRadius = 8;
    d.scale.grid.color = v("--grid");
    d.scale.border = { display: false };
  }

  const charts = {};
  /* chart(id, config, opts): draws (or redraws) a chart into <canvas id>. opts.table adds a "Table" toggle. */
  function chart(id, config) {
    if (charts[id]) charts[id].destroy();
    const canvas = document.getElementById(id);
    charts[id] = new Chart(canvas, config);
    attachTableToggle(id);
    return charts[id];
  }

  function attachTableToggle(id) {
    const c = charts[id], canvas = c.canvas, card = canvas.closest(".card");
    if (!card) return;
    let btn = card.querySelector("button.tbl");
    if (!btn) {
      const head = card.querySelector(".card-head");
      if (!head) return;
      head.insertAdjacentHTML("beforeend", `<span class="spacer"></span><button class="tbl" type="button">Table</button>`);
      btn = head.querySelector("button.tbl");
      btn.addEventListener("click", () => {
        const box = canvas.parentElement, tbl = card.querySelector(".chart-table");
        const showing = tbl && tbl.style.display !== "none";
        if (showing) { tbl.style.display = "none"; box.style.display = ""; btn.textContent = "Table"; return; }
        renderChartTable(charts[id], card); box.style.display = "none"; btn.textContent = "Chart";
      });
    } else if (btn.textContent === "Chart") {
      renderChartTable(c, card);
    }
  }

  function renderChartTable(c, card) {
    let tbl = card.querySelector(".chart-table");
    if (!tbl) { tbl = document.createElement("div"); tbl.className = "chart-table tbl-wrap"; card.querySelector(".chart-box").after(tbl); }
    const labels = c.data.labels || [];
    const ds = c.data.datasets.filter((d) => !d.hideInTable);
    const f = (c.options.tableFormat) || ((x) => (typeof x === "number" ? fmt.num(x, Math.abs(x) < 10 ? 2 : 0) : x));
    const val = (d, i) => { const x = d.data[i]; return x && typeof x === "object" ? (x.y ?? x.v) : x; };
    tbl.innerHTML = `<table class="data"><thead><tr><th></th>${ds.map((d) => `<th class="num">${d.label || ""}</th>`).join("")}</tr></thead>
      <tbody>${labels.map((l, i) => `<tr><td>${Array.isArray(l) ? l.join(" ") : l}</td>${ds.map((d) => `<td class="num">${f(val(d, i))}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
    tbl.style.display = "";
  }

  /* ---------- sortable, paged table ---------- */
  function table(el, columns, rows, opts = {}) {
    el = typeof el === "string" ? document.querySelector(el) : el;
    const state = el._state || (el._state = { sort: opts.sort || null, dir: opts.dir || -1, page: 0 });
    state.page = opts.keepPage ? state.page : 0;
    const pageSize = opts.pageSize || 0;
    const draw = () => {
      let r = rows.slice();
      if (state.sort) {
        const col = columns.find((c) => c.key === state.sort);
        const get = col.sortValue || ((x) => x[col.key]);
        r.sort((a, b) => { const x = get(a), y = get(b); return (x > y ? 1 : x < y ? -1 : 0) * state.dir; });
      }
      const pages = pageSize ? Math.max(1, Math.ceil(r.length / pageSize)) : 1;
      state.page = Math.min(state.page, pages - 1);
      const shown = pageSize ? r.slice(state.page * pageSize, (state.page + 1) * pageSize) : r;
      el.innerHTML = `<div class="tbl-wrap"><table class="data"><thead><tr>${columns.map((c) => `<th data-k="${c.key}" class="${c.num ? "num" : ""}">${c.label}${state.sort === c.key ? `<span class="arrow">${state.dir > 0 ? "▲" : "▼"}</span>` : ""}</th>`).join("")}</tr></thead>
        <tbody>${shown.map((row) => `<tr>${columns.map((c) => `<td class="${c.num ? "num" : ""}">${c.render ? c.render(row[c.key], row) : row[c.key] ?? ""}</td>`).join("")}</tr>`).join("") || `<tr><td colspan="${columns.length}" class="muted">No rows match the filters.</td></tr>`}</tbody></table></div>
        ${pageSize && pages > 1 ? `<div class="pager"><span>${r.length.toLocaleString()} rows · page ${state.page + 1} of ${pages}</span><button data-p="-1" ${state.page === 0 ? "disabled" : ""}>Prev</button><button data-p="1" ${state.page >= pages - 1 ? "disabled" : ""}>Next</button></div>` : ""}`;
      el.querySelectorAll("th").forEach((th) => th.addEventListener("click", () => {
        const k = th.dataset.k; state.dir = state.sort === k ? -state.dir : -1; state.sort = k; state.page = 0; draw();
      }));
      el.querySelectorAll(".pager button").forEach((b) => b.addEventListener("click", () => { state.page += +b.dataset.p; draw(); }));
    };
    draw();
  }

  /* ---------- heatmap table (values 0..1 mapped onto the sequential blue ramp) ---------- */
  const RAMP = ["#f3f8fe", "#cce3fd", "#b6d5f8", "#9dc8f7", "#84b9f3", "#6aabf1", "#519ced", "#338ced", "#257de0", "#2370cd", "#1b64be", "#1757ac"];
  function heatColor(t) { t = Math.max(0, Math.min(1, t)); return RAMP[Math.round(t * (RAMP.length - 1))]; }
  function heatmap(el, rowLabels, colLabels, values, opts = {}) {
    el = typeof el === "string" ? document.querySelector(el) : el;
    const flat = values.flat().filter((x) => x != null);
    const lo = opts.min ?? Math.min(...flat), hi = opts.max ?? Math.max(...flat);
    const f = opts.format || ((x) => fmt.pct(x, 0));
    el.innerHTML = `<div class="tbl-wrap" style="max-height:none"><table class="heat"><thead><tr><th class="row">${opts.corner || ""}</th>${colLabels.map((c) => `<th>${c}</th>`).join("")}</tr></thead><tbody>
      ${rowLabels.map((r, i) => `<tr><th class="row">${r}</th>${values[i].map((x) => {
        if (x == null) return `<td></td>`;
        const t = (x - lo) / (hi - lo || 1), bg = heatColor(t), dark = t > 0.55;
        return `<td style="background:${bg};color:${dark ? "#fff" : "#1d2733"}" title="${r} · ${f(x)}">${f(x)}</td>`;
      }).join("")}</tr>`).join("")}</tbody></table></div>`;
  }

  function options(el, values, labelFn = (x) => x, selected) {
    el = typeof el === "string" ? document.querySelector(el) : el;
    el.innerHTML = values.map((x) => `<option value="${x}" ${x === selected ? "selected" : ""}>${labelFn(x)}</option>`).join("");
  }

  async function loadJSON(path) {
    const r = await fetch(path, { cache: "no-cache" });
    if (!r.ok) throw new Error(`Could not load ${path} (${r.status})`);
    return r.json();
  }

  function fail(err) {
    document.querySelector("main").insertAdjacentHTML("afterbegin",
      `<div class="card w12" style="border-color:#f3c1c1;background:#fff6f6">Dashboard data failed to load: ${err.message}</div>`);
    console.error(err);
  }

  window.D = { SERIES, fmt, tabs, kpis, chart, charts, table, heatmap, heatColor, options, loadJSON, fail, setupChartDefaults, v };
})();
