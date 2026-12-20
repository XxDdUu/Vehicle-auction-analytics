(function () {
  const O = window.VehicleOLAP;
  const C = window.VehicleCharts;
  const makeFilter = () => document.getElementById("insightMake")?.value || "";
  const filtered = () => O.records.filter((row) => !makeFilter() || row.make === makeFilter());
  const groupedStats = (rows, key, metric) => Array.from(O.group(rows, (row) => row[key]), ([label, items]) => ({
    label, count: items.length,
    value: metric === "sum" ? O.sum(items, "sellingprice") : metric === "average" ? O.average(items, "sellingprice") : items.length
  })).sort((a, b) => b.value - a.value);

  function render() {
    const rows = filtered();
    const makes = groupedStats(rows, "make", "sum").slice(0, 10);
    C.chart("insightTopMakes", "bar", { labels: makes.map((item) => item.label), datasets: [{ label: "Tổng sellingprice", data: makes.map((item) => item.value), backgroundColor: "#4c6fff", borderRadius: 4 }] }, {
      indexAxis: "y", plugins: { legend: { display: false }, tooltip: { callbacks: { label: (ctx) => C.money(ctx.raw) } } },
      scales: { x: { ticks: { callback: (v) => `$${O.number.format(v / 1000)}k` } }, y: { grid: { display: false } } }
    });
    const models = Array.from(O.group(rows, (row) => `${row.make} ${row.model}`), ([label, items]) => ({ label, count: items.length })).sort((a, b) => b.count - a.count).slice(0, 10);
    C.chart("insightModels", "bar", { labels: models.map((item) => item.label), datasets: [{ label: "Giao dịch", data: models.map((item) => item.count), backgroundColor: "#16a88a", borderRadius: 4 }] }, {
      indexAxis: "y", plugins: { legend: { display: false } }, scales: { x: { ticks: { precision: 0 } }, y: { grid: { display: false } } }
    });
    const averages = groupedStats(rows, "make", "average").slice(0, 10).reverse();
    C.chart("insightAvgMake", "bar", { labels: averages.map((item) => item.label), datasets: [{ label: "Giá bán trung bình", data: averages.map((item) => item.value), backgroundColor: "#9b78e8", borderRadius: 4 }] }, {
      indexAxis: "y", plugins: { legend: { display: false }, tooltip: { callbacks: { label: (ctx) => C.money(ctx.raw) } } },
      scales: { x: { ticks: { callback: (v) => `$${O.number.format(v / 1000)}k` } }, y: { grid: { display: false } } }
    });
    const body = groupedStats(rows, "body", "count");
    C.chart("insightBody", "doughnut", { labels: body.map((item) => item.label), datasets: [{ data: body.map((item) => item.count), backgroundColor: C.palette, borderColor: "#fff", borderWidth: 3 }] }, { cutout: "64%" });
    const colors = groupedStats(rows, "color", "count").slice(0, 8).reverse();
    C.chart("insightColors", "bar", { labels: colors.map((item) => item.label), datasets: [{ label: "Giao dịch", data: colors.map((item) => item.count), backgroundColor: "#39a9c5", borderRadius: 4 }] }, {
      indexAxis: "y", plugins: { legend: { display: false } }, scales: { x: { ticks: { precision: 0 } }, y: { grid: { display: false } } }
    });
    const bands = ["Thấp (18–26)", "Trung bình (27–37)", "Cao (38–49)"];
    const condition = bands.map((label) => {
      const subset = rows.filter((row) => O.conditionBand(row) === label);
      return { label, count: subset.length, average: O.average(subset, "sellingprice") };
    });
    C.chart("insightCondition", "bar", { labels: condition.map((item) => item.label), datasets: [{ label: "Giá bán TB", data: condition.map((item) => item.average), backgroundColor: ["#e8a958", "#4c6fff", "#16a88a"], borderRadius: 4 }] }, {
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: (ctx) => C.money(ctx.raw), afterLabel: (ctx) => `${condition[ctx.dataIndex].count} giao dịch` } } },
      scales: { y: { ticks: { callback: (v) => `$${O.number.format(v / 1000)}k` } } }
    });
    const sampled = rows.filter((_, index) => index % 4 === 0);
    C.chart("insightOdometer", "scatter", { datasets: [{ label: "Giao dịch", data: sampled.map((row) => ({ x: row.odometer, y: row.sellingprice })), backgroundColor: "#4c6fff80", pointRadius: 3, pointHoverRadius: 5 }] }, {
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: (ctx) => `${O.number.format(ctx.parsed.x)} miles · ${C.money(ctx.parsed.y)}` } } },
      scales: {
        x: { title: { display: true, text: "Odometer" }, grid: { color: "#eef1f6" }, ticks: { callback: (v) => `${O.number.format(v / 1000)}k` } },
        y: { title: { display: true, text: "Selling price (USD)" }, ticks: { callback: (v) => `$${O.number.format(v / 1000)}k` } }
      }
    });
    const pricePoints = rows.filter((_, index) => index % 4 === 0);
    const max = Math.max(...rows.map((row) => Math.max(row.mmr, row.sellingprice)));
    C.chart("insightMMRScatter", "scatter", { datasets: [
      { label: "Giao dịch", data: pricePoints.map((row) => ({ x: row.mmr, y: row.sellingprice })), backgroundColor: "#9b78e880", pointRadius: 3 },
      { label: "Bằng MMR", data: [{ x: 0, y: 0 }, { x: max, y: max }], type: "line", borderColor: "#aab3c2", borderDash: [4, 4], borderWidth: 1, pointRadius: 0 }
    ] }, {
      plugins: { tooltip: { callbacks: { label: (ctx) => ctx.datasetIndex === 1 ? "Đường tham chiếu MMR" : `MMR ${C.money(ctx.parsed.x)} · Bán ${C.money(ctx.parsed.y)}` } } },
      scales: {
        x: { title: { display: true, text: "MMR (USD)" }, ticks: { callback: (v) => `$${O.number.format(v / 1000)}k` } },
        y: { title: { display: true, text: "Selling price (USD)" }, ticks: { callback: (v) => `$${O.number.format(v / 1000)}k` } }
      }
    });
    const above = rows.filter((row) => row.sellingprice > row.mmr).length;
    const equal = rows.filter((row) => row.sellingprice === row.mmr).length;
    const below = rows.length - above - equal;
    C.chart("insightMMRShare", "doughnut", { labels: ["Cao hơn MMR", "Bằng MMR", "Thấp hơn MMR"], datasets: [{ data: [above, equal, below], backgroundColor: ["#16a88a", "#9aa5b7", "#e36f73"], borderColor: "#fff", borderWidth: 3 }] }, {
      cutout: "66%", plugins: { tooltip: { callbacks: { label: (ctx) => `${ctx.label}: ${ctx.raw} giao dịch (${rows.length ? (ctx.raw / rows.length * 100).toFixed(1) : 0}%)` } } }
    });
  }
  function init() {
    document.getElementById("insightMake")?.addEventListener("change", render);
    document.querySelectorAll(".info-button").forEach((button) => button.setAttribute("aria-label", button.title));
  }
  window.VehicleInsights = Object.freeze({ init, render });
})();
