(function () {
  const O = window.VehicleOLAP;
  const C = window.VehicleCharts;
  let transmissionGrain = "month";

  function getFilters() {
    return {
      make: document.getElementById("insightMake")?.value || "",
      color: document.getElementById("insightColor")?.value || "",
      transmission: document.getElementById("insightTransmission")?.value || "",
      from: document.getElementById("insightFrom")?.value || "",
      to: document.getElementById("insightTo")?.value || ""
    };
  }

  function formatContextLabel(filters) {
    const parts = [];
    if (filters.make) parts.push(`Hãng: ${filters.make}`);
    if (filters.color) parts.push(`Màu: ${filters.color}`);
    if (filters.transmission) parts.push(`Hộp số: ${filters.transmission}`);
    if (filters.from || filters.to) parts.push(`Ngày bán: ${filters.from || "..."} → ${filters.to || "..."}`);
    return parts.length ? parts.join(" · ") : "Toàn bộ tập dữ liệu demo";
  }

  function setStatus(type, message) {
    const el = document.getElementById("insightsStatus");
    if (!el) return;
    if (!message) {
      el.className = "insights-status hidden";
      el.textContent = "";
      return;
    }
    el.className = `insights-status ${type}`;
    el.textContent = message;
  }

  function groupedStats(rows, keyFn, metric) {
    return Array.from(O.group(rows, keyFn), ([label, items]) => ({
      label,
      count: items.length,
      avg: O.average(items, "sellingprice"),
      value: metric === "sum" ? O.sum(items, "sellingprice") : metric === "average" ? O.average(items, "sellingprice") : items.length
    })).sort((a, b) => b.value - a.value);
  }

  function fillColorFilter(records) {
    const select = document.getElementById("insightColor");
    if (!select) return;
    const current = select.value;
    const colors = Array.from(new Set(records.map((row) => O.normalizeColor(row.color)))).sort((a, b) => {
      if (a.startsWith("Chưa xác định")) return 1;
      if (b.startsWith("Chưa xác định")) return -1;
      return a.localeCompare(b, "vi");
    });
    select.innerHTML = `<option value="">Tất cả màu sắc</option>${colors.map((c) => `<option value="${c}">${c}</option>`).join("")}`;
    if (colors.includes(current)) select.value = current;
  }

  function fillTransmissionFilter(records) {
    const select = document.getElementById("insightTransmission");
    if (!select) return;
    const current = select.value;
    const trans = Array.from(new Set(records.map((row) => O.normalizeTransmission(row.transmission)))).sort((a, b) => {
      if (a === "Automatic") return -1;
      if (b === "Automatic") return 1;
      if (a === "Chưa xác định") return 1;
      if (b === "Chưa xác định") return -1;
      return a.localeCompare(b, "vi");
    });
    select.innerHTML = `<option value="">Tất cả hộp số</option>${trans.map((t) => `<option value="${t}">${t}</option>`).join("")}`;
    if (trans.includes(current)) select.value = current;
  }

  function renderColorTrend(rows) {
    const colors = groupedStats(rows, (row) => O.normalizeColor(row.color), "count")
      .sort((a, b) => b.count - a.count);
    C.chart("insightColors", "bar", {
      labels: colors.map((item) => item.label),
      datasets: [{
        label: "Số giao dịch",
        data: colors.map((item) => item.count),
        backgroundColor: "#39a9c5",
        borderRadius: 4
      }]
    }, {
      indexAxis: "y",
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            title: (items) => `Màu xe: ${items[0].label}`,
            label: (ctx) => `Số giao dịch: ${O.number.format(ctx.raw)}`,
            afterLabel: (ctx) => `Giá bán trung bình: ${C.money(colors[ctx.dataIndex].avg)}`
          }
        }
      },
      scales: {
        x: { ticks: { precision: 0 } },
        y: { grid: { display: false } }
      }
    });
  }

  function renderTransmissionShare(rows) {
    const groups = groupedStats(rows, (row) => O.normalizeTransmission(row.transmission), "count");
    const total = rows.length;
    const colorMap = { Automatic: "#4c6fff", Manual: "#16a88a", "Chưa xác định": "#94a3b8" };
    C.chart("insightTransmissionShare", "doughnut", {
      labels: groups.map((g) => g.label),
      datasets: [{
        data: groups.map((g) => g.count),
        backgroundColor: groups.map((g, idx) => colorMap[g.label] || C.palette[idx % C.palette.length]),
        borderColor: "#fff",
        borderWidth: 3
      }]
    }, {
      cutout: "62%",
      plugins: {
        tooltip: {
          callbacks: {
            label: (ctx) => {
              const g = groups[ctx.dataIndex];
              const pct = total ? ((g.count / total) * 100).toFixed(1) : "0.0";
              return `${g.label}: ${O.number.format(g.count)} giao dịch (${pct}%)`;
            },
            afterLabel: (ctx) => `Giá bán TB: ${C.money(groups[ctx.dataIndex].avg)}`
          }
        }
      }
    });
  }

  function renderTransmissionTrend(rows) {
    // Strictly derive time axis from Dim_Date.sale_date (saledate), never manufacture_year
    const validRows = rows.filter((row) => typeof row.saledate === "string" && /^\d{4}-\d{2}-\d{2}/.test(row.saledate));
    const timeKeyFn = (row) => (transmissionGrain === "year" ? String(O.saleYear(row)) : O.monthLabel(row));
    const periods = Array.from(new Set(validRows.map(timeKeyFn))).sort((a, b) => a.localeCompare(b));
    const transTypes = Array.from(new Set(validRows.map((row) => O.normalizeTransmission(row.transmission)))).sort((a, b) => {
      if (a === "Automatic") return -1;
      if (b === "Automatic") return 1;
      if (a === "Chưa xác định") return 1;
      if (b === "Chưa xác định") return -1;
      return a.localeCompare(b);
    });
    const lineColors = { Automatic: "#4c6fff", Manual: "#16a88a", "Chưa xác định": "#94a3b8" };

    const datasets = transTypes.map((type, idx) => {
      const color = lineColors[type] || C.palette[idx % C.palette.length];
      const byPeriod = O.group(validRows.filter((r) => O.normalizeTransmission(r.transmission) === type), timeKeyFn);
      return {
        label: type,
        data: periods.map((p) => (byPeriod.get(p) || []).length),
        borderColor: color,
        backgroundColor: color,
        tension: 0.3,
        pointRadius: 2.5,
        pointHoverRadius: 5,
        borderWidth: 2
      };
    });

    C.chart("insightTransmissionTrend", "line", { labels: periods, datasets }, {
      plugins: {
        legend: { display: true, position: "bottom" },
        tooltip: {
          callbacks: {
            title: (items) => `${transmissionGrain === "year" ? "Năm bán" : "Tháng bán"} (sale_date): ${items[0].label}`,
            label: (ctx) => `${ctx.dataset.label}: ${O.number.format(ctx.raw)} giao dịch`
          }
        }
      },
      scales: {
        x: { ticks: { maxRotation: 45, autoSkip: true } },
        y: { beginAtZero: true, ticks: { precision: 0 } }
      }
    });
  }

  function renderColorTransmission(rows) {
    const topColors = groupedStats(rows, (row) => O.normalizeColor(row.color), "count")
      .slice(0, 8)
      .map((item) => item.label);
    const transTypes = Array.from(new Set(rows.map((row) => O.normalizeTransmission(row.transmission)))).sort((a, b) => {
      if (a === "Automatic") return -1;
      if (b === "Automatic") return 1;
      if (a === "Chưa xác định") return 1;
      if (b === "Chưa xác định") return -1;
      return a.localeCompare(b);
    });
    const barColors = { Automatic: "#4c6fff", Manual: "#16a88a", "Chưa xác định": "#94a3b8" };

    const cellStats = new Map();
    topColors.forEach((c) => {
      transTypes.forEach((t) => {
        const subset = rows.filter((r) => O.normalizeColor(r.color) === c && O.normalizeTransmission(r.transmission) === t);
        cellStats.set(`${c}::${t}`, {
          count: subset.length,
          avg: O.average(subset, "sellingprice")
        });
      });
    });

    const datasets = transTypes.map((type, idx) => ({
      label: type,
      data: topColors.map((color) => cellStats.get(`${color}::${type}`)?.count || 0),
      backgroundColor: barColors[type] || C.palette[idx % C.palette.length],
      borderRadius: 4,
      maxBarThickness: 28
    }));

    C.chart("insightColorTransmission", "bar", { labels: topColors, datasets }, {
      plugins: {
        legend: { display: true, position: "bottom" },
        tooltip: {
          callbacks: {
            title: (items) => `Màu sắc: ${items[0].label}`,
            label: (ctx) => {
              const color = topColors[ctx.dataIndex];
              const trans = ctx.dataset.label;
              const stat = cellStats.get(`${color}::${trans}`) || { count: 0, avg: 0 };
              return `${trans}: ${O.number.format(stat.count)} giao dịch`;
            },
            afterLabel: (ctx) => {
              const color = topColors[ctx.dataIndex];
              const trans = ctx.dataset.label;
              const stat = cellStats.get(`${color}::${trans}`) || { count: 0, avg: 0 };
              return `Giá bán trung bình: ${C.money(stat.avg)}`;
            }
          }
        }
      },
      scales: {
        x: { grid: { display: false } },
        y: { beginAtZero: true, ticks: { precision: 0 } }
      }
    });
  }

  async function render() {
    const grid = document.getElementById("insightsGrid");
    const empty = document.getElementById("insightsEmpty");
    try {
      setStatus("loading", "Đang tải và tổng hợp dữ liệu phân tích...");
      const filters = getFilters();
      const payload = await window.VehicleDataProvider.loadRecords(filters);
      fillColorFilter(payload.records);
      fillTransmissionFilter(payload.records);

      const rows = O.filterRows(filters, payload.records);
      setStatus("", "");

      window.VehicleTrendSummary?.renderInto("insightsTrendSummary", rows, formatContextLabel(filters));

      if (!rows.length) {
        if (grid) grid.classList.add("hidden");
        if (empty) empty.classList.remove("hidden");
        return;
      }
      if (empty) empty.classList.add("hidden");
      if (grid) grid.classList.remove("hidden");

      renderColorTrend(rows);
      renderTransmissionShare(rows);
      renderTransmissionTrend(rows);
      renderColorTransmission(rows);

      const makes = groupedStats(rows, (row) => row.make, "sum").slice(0, 10);
      C.chart("insightTopMakes", "bar", {
        labels: makes.map((item) => item.label),
        datasets: [{ label: "Tổng sellingprice", data: makes.map((item) => item.value), backgroundColor: "#4c6fff", borderRadius: 4 }]
      }, {
        indexAxis: "y",
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: (ctx) => C.money(ctx.raw) } } },
        scales: { x: { ticks: { callback: (v) => `$${O.number.format(v / 1000)}k` } }, y: { grid: { display: false } } }
      });

      const models = Array.from(O.group(rows, (row) => `${row.make} ${row.model}`), ([label, items]) => ({ label, count: items.length }))
        .sort((a, b) => b.count - a.count).slice(0, 10);
      C.chart("insightModels", "bar", {
        labels: models.map((item) => item.label),
        datasets: [{ label: "Giao dịch", data: models.map((item) => item.count), backgroundColor: "#16a88a", borderRadius: 4 }]
      }, {
        indexAxis: "y",
        plugins: { legend: { display: false } },
        scales: { x: { ticks: { precision: 0 } }, y: { grid: { display: false } } }
      });

      const averages = groupedStats(rows, (row) => row.make, "average").slice(0, 10).reverse();
      C.chart("insightAvgMake", "bar", {
        labels: averages.map((item) => item.label),
        datasets: [{ label: "Giá bán trung bình", data: averages.map((item) => item.value), backgroundColor: "#9b78e8", borderRadius: 4 }]
      }, {
        indexAxis: "y",
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: (ctx) => C.money(ctx.raw) } } },
        scales: { x: { ticks: { callback: (v) => `$${O.number.format(v / 1000)}k` } }, y: { grid: { display: false } } }
      });

      const body = groupedStats(rows, (row) => row.body, "count");
      C.chart("insightBody", "doughnut", {
        labels: body.map((item) => item.label),
        datasets: [{ data: body.map((item) => item.count), backgroundColor: C.palette, borderColor: "#fff", borderWidth: 3 }]
      }, { cutout: "64%" });

      const bands = ["Thấp (18–26)", "Trung bình (27–37)", "Cao (38–49)"];
      const condition = bands.map((label) => {
        const subset = rows.filter((row) => O.conditionBand(row) === label);
        return { label, count: subset.length, average: O.average(subset, "sellingprice") };
      });
      C.chart("insightCondition", "bar", {
        labels: condition.map((item) => item.label),
        datasets: [{ label: "Giá bán TB", data: condition.map((item) => item.average), backgroundColor: ["#e8a958", "#4c6fff", "#16a88a"], borderRadius: 4 }]
      }, {
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: (ctx) => C.money(ctx.raw), afterLabel: (ctx) => `${condition[ctx.dataIndex].count} giao dịch` } } },
        scales: { y: { ticks: { callback: (v) => `$${O.number.format(v / 1000)}k` } } }
      });

      const sampled = rows.filter((_, index) => index % 4 === 0);
      C.chart("insightOdometer", "scatter", {
        datasets: [{ label: "Giao dịch", data: sampled.map((row) => ({ x: row.odometer, y: row.sellingprice })), backgroundColor: "#4c6fff80", pointRadius: 3, pointHoverRadius: 5 }]
      }, {
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: (ctx) => `${O.number.format(ctx.parsed.x)} miles · ${C.money(ctx.parsed.y)}` } } },
        scales: {
          x: { title: { display: true, text: "Odometer" }, grid: { color: "#eef1f6" }, ticks: { callback: (v) => `${O.number.format(v / 1000)}k` } },
          y: { title: { display: true, text: "Selling price (USD)" }, ticks: { callback: (v) => `$${O.number.format(v / 1000)}k` } }
        }
      });

      const pricePoints = rows.filter((_, index) => index % 4 === 0);
      const max = Math.max(...rows.map((row) => Math.max(row.mmr, row.sellingprice)));
      C.chart("insightMMRScatter", "scatter", {
        datasets: [
          { label: "Giao dịch", data: pricePoints.map((row) => ({ x: row.mmr, y: row.sellingprice })), backgroundColor: "#9b78e880", pointRadius: 3 },
          { label: "Bằng MMR", data: [{ x: 0, y: 0 }, { x: max, y: max }], type: "line", borderColor: "#aab3c2", borderDash: [4, 4], borderWidth: 1, pointRadius: 0 }
        ]
      }, {
        plugins: { tooltip: { callbacks: { label: (ctx) => ctx.datasetIndex === 1 ? "Đường tham chiếu MMR" : `MMR ${C.money(ctx.parsed.x)} · Bán ${C.money(ctx.parsed.y)}` } } },
        scales: {
          x: { title: { display: true, text: "MMR (USD)" }, ticks: { callback: (v) => `$${O.number.format(v / 1000)}k` } },
          y: { title: { display: true, text: "Selling price (USD)" }, ticks: { callback: (v) => `$${O.number.format(v / 1000)}k` } }
        }
      });

      const above = rows.filter((row) => row.sellingprice > row.mmr).length;
      const equal = rows.filter((row) => row.sellingprice === row.mmr).length;
      const below = rows.length - above - equal;
      C.chart("insightMMRShare", "doughnut", {
        labels: ["Cao hơn MMR", "Bằng MMR", "Thấp hơn MMR"],
        datasets: [{ data: [above, equal, below], backgroundColor: ["#16a88a", "#9aa5b7", "#e36f73"], borderColor: "#fff", borderWidth: 3 }]
      }, {
        cutout: "66%",
        plugins: { tooltip: { callbacks: { label: (ctx) => `${ctx.label}: ${ctx.raw} giao dịch (${rows.length ? (ctx.raw / rows.length * 100).toFixed(1) : 0}%)` } } }
      });
    } catch (err) {
      if (grid) grid.classList.add("hidden");
      setStatus("error", `Không thể tải dữ liệu Market Insights: ${err?.message || "Lỗi không xác định"}`);
    }
  }

  function init() {
    ["insightMake", "insightColor", "insightTransmission", "insightFrom", "insightTo"].forEach((id) => {
      document.getElementById(id)?.addEventListener("change", render);
    });
    document.getElementById("resetInsights")?.addEventListener("click", () => {
      ["insightMake", "insightColor", "insightTransmission", "insightFrom", "insightTo"].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.value = "";
      });
      render();
    });
    document.querySelectorAll(".grain-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        transmissionGrain = btn.dataset.grain || "month";
        document.querySelectorAll(".grain-btn").forEach((b) => b.classList.toggle("active", b === btn));
        render();
      });
    });
    document.querySelectorAll(".info-button").forEach((button) => button.setAttribute("aria-label", button.title));
  }

  window.VehicleInsights = Object.freeze({ init, render });
})();
