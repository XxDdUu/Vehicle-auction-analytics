(function () {
  const O = window.VehicleOLAP;
  const palette = ["#4c6fff", "#16a88a", "#f0a33b", "#9b78e8", "#e36f73", "#39a9c5", "#6e91b8", "#e19a62", "#77b7a3", "#9d86b8"];
  const charts = new Map();
  const configs = new Map();
  const money = (value) => O.currency.format(value);

  function applyChartTheme(options) {
    const dark = document.documentElement.dataset.theme === "dark";
    const text = dark ? "#aab7ca" : "#778196";
    const grid = dark ? "#2a374b" : "#eef1f6";
    if (options.plugins?.legend?.labels) options.plugins.legend.labels.color = dark ? "#aab7ca" : "#667085";
    if (options.scales) {
      Object.values(options.scales).forEach((scale) => {
        scale.ticks = { ...scale.ticks, color: text };
        scale.grid = { ...scale.grid, color: grid };
      });
    }
  }

  function chart(id, type, data, options = {}) {
    if (id !== "insightModalCanvas") configs.set(id, { type, data, options });
    const canvas = document.getElementById(id);
    if (!canvas || !window.Chart) return null;
    if (charts.has(id)) charts.get(id).destroy();
    const baseOptions = {
      responsive: true, maintainAspectRatio: false,
      animation: { duration: 250 },
      plugins: {
        legend: { display: type === "doughnut" || type === "pie", position: "bottom", labels: { usePointStyle: true, boxWidth: 8, padding: 18, color: "#667085", font: { family: "DM Sans", size: 12 } } },
        tooltip: { backgroundColor: "#17243b", padding: 12, titleFont: { family: "DM Sans", size: 13 }, bodyFont: { family: "DM Sans", size: 12 } }
      },
      scales: type === "doughnut" || type === "pie" || type === "scatter" ? {} : {
        x: { grid: { display: false }, border: { display: false }, ticks: { color: "#778196", font: { family: "DM Sans", size: 12 } } },
        y: { grid: { color: "#eef1f6" }, border: { display: false }, ticks: { color: "#778196", font: { family: "DM Sans", size: 12 } } }
      }
    };
    const chartOptions = merge(baseOptions, options);
    applyChartTheme(chartOptions);
    const instance = new Chart(canvas, { type, data, options: chartOptions });
    charts.set(id, instance);
    return instance;
  }
  function getConfig(id) {
    return configs.get(id) || null;
  }
  function setTheme() {
    if (!charts.size) return;
    charts.forEach((instance) => instance.destroy());
    charts.clear();
    renderOverview();
    window.VehicleInsights?.render();
    window.VehicleOlapExplorer?.render();
  }
  function merge(target, source) {
    const result = { ...target };
    Object.keys(source).forEach((key) => {
      result[key] = source[key] && typeof source[key] === "object" && !Array.isArray(source[key])
        ? merge(target[key] || {}, source[key]) : source[key];
    });
    return result;
  }
  function baseDatasets(labels, values, label, color = "#4c6fff") {
    return { labels, datasets: [{ label, data: values, backgroundColor: color, borderColor: color, borderRadius: 5, maxBarThickness: 26 }] };
  }
  function moneyTooltip() {
    return { callbacks: { label: (ctx) => `${ctx.dataset.label || ""}: ${money(ctx.parsed.y ?? ctx.parsed.x ?? ctx.raw)}` } };
  }

  function filteredOverviewRows() {
    const period = document.getElementById("overviewPeriod")?.value;
    const make = document.getElementById("overviewMake")?.value;
    return O.records.filter((row) => (!period || period === "all" || O.saleYear(row) === Number(period)) && (!make || row.make === make));
  }
  function renderOverview() {
    const rows = filteredOverviewRows();
    const count = rows.length;
    const above = rows.filter((row) => row.sellingprice > row.mmr).length;
    document.getElementById("metricTransactions").textContent = O.number.format(count);
    document.getElementById("metricValue").textContent = money(O.sum(rows, "sellingprice"));
    document.getElementById("metricAverage").textContent = money(O.average(rows, "sellingprice"));
    document.getElementById("metricMMR").textContent = money(O.average(rows, "mmr"));
    document.getElementById("metricAboveMMR").textContent = `${count ? (above / count * 100).toFixed(1) : "0.0"}%`;
    document.getElementById("metricAboveCount").textContent = `${O.number.format(above)} giao dịch cao hơn MMR`;

    const trend = Array.from(O.group(rows, O.monthLabel), ([label, items]) => ({ label, total: O.sum(items, "sellingprice") })).sort((a, b) => a.label.localeCompare(b.label));
    chart("overviewTrend", "line", {
      labels: trend.map((item) => item.label),
      datasets: [{ label: "Giá trị giao dịch", data: trend.map((item) => item.total), borderColor: "#4c6fff", backgroundColor: "rgba(76,111,255,.10)", fill: true, tension: .35, pointRadius: 2, pointHoverRadius: 5, borderWidth: 2 }]
    }, { plugins: { tooltip: moneyTooltip() }, scales: { y: { ticks: { callback: (v) => `$${O.number.format(v / 1000)}k` } } } });

    const makes = Array.from(O.group(rows, (row) => row.make), ([label, items]) => ({ label, total: O.sum(items, "sellingprice") })).sort((a, b) => b.total - a.total).slice(0, 10);
    chart("overviewMakes", "bar", baseDatasets(makes.map((item) => item.label), makes.map((item) => item.total), "Tổng sellingprice"), {
      indexAxis: "y", plugins: { legend: { display: false }, tooltip: moneyTooltip() },
      scales: { x: { ticks: { callback: (v) => `$${O.number.format(v / 1000)}k` } }, y: { grid: { display: false } } }
    });
    const bodies = Array.from(O.group(rows, (row) => row.body), ([label, items]) => ({ label, count: items.length })).sort((a, b) => b.count - a.count);
    chart("overviewBody", "doughnut", { labels: bodies.map((item) => item.label), datasets: [{ data: bodies.map((item) => item.count), backgroundColor: palette, borderColor: "#fff", borderWidth: 3, hoverOffset: 4 }] }, { cutout: "68%" });
    const recent = rows.slice().sort((a, b) => b.saledate.localeCompare(a.saledate) || b.id - a.id).slice(0, 7);
    document.getElementById("recentRows").innerHTML = recent.length ? recent.map((row) => {
      const difference = row.sellingprice - row.mmr;
      const cls = difference > 0 ? "positive" : difference < 0 ? "negative" : "neutral";
      const text = difference > 0 ? "Trên MMR" : difference < 0 ? "Dưới MMR" : "Bằng MMR";
      return `<tr><td>${row.saledate}</td><td><strong>${row.year} ${row.make} ${row.model}</strong><small>${row.trim}</small></td><td>${row.body}</td><td>${row.state}</td><td>${money(row.mmr)}</td><td><strong>${money(row.sellingprice)}</strong></td><td><span class="status ${cls}">${text}</span></td></tr>`;
    }).join("") : `<tr><td colspan="7" class="empty-row">Không có giao dịch phù hợp.</td></tr>`;
  }

  window.VehicleCharts = Object.freeze({ chart, getConfig, palette, money, merge, setTheme });
  window.VehicleDashboard = Object.freeze({ renderOverview, filteredOverviewRows });
})();
