(function () {
  const O = window.VehicleOLAP;
  const C = window.VehicleCharts;
  let marketTimeGrain = "month";
  let transmissionGrain = "month";
  let lastFilteredRows = [];
  let lastContextLabel = "Toàn bộ dữ liệu";

  function periodKey(row, grain) {
    if (grain === "year") return String(O.saleYear(row));
    if (grain === "quarter") return `${O.saleYear(row)}-Q${O.quarter(row)}`;
    return O.monthLabel(row);
  }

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
    return parts.length ? parts.join(" · ") : "Toàn bộ dữ liệu";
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

  const MIN_SALES_FOR_AVERAGE = 30;
  const SCATTER_POINTS = 2000;

  /* Averages over a handful of cars are noise, so small makes are left out of price rankings. */
  function averageByMake(rows) {
    const all = groupedStats(rows, (row) => row.make, "average");
    const reliable = all.filter((item) => item.count >= MIN_SALES_FOR_AVERAGE);
    return reliable.length ? reliable : all;
  }
  function sampleRows(rows) {
    const step = Math.max(1, Math.ceil(rows.length / SCATTER_POINTS));
    return rows.filter((_, index) => index % step === 0);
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

  function renderMarketTimeTrend(rows) {
    const validRows = rows.filter((row) => typeof row.saledate === "string" && /^\d{4}-\d{2}-\d{2}/.test(row.saledate));
    const grouped = Array.from(O.group(validRows, (row) => periodKey(row, marketTimeGrain)), ([period, items]) => {
      const aboveCount = items.filter((r) => Number(r.sellingprice) > Number(r.mmr)).length;
      return {
        period,
        count: items.length,
        totalValue: O.sum(items, "sellingprice"),
        avgPrice: O.average(items, "sellingprice"),
        avgMmr: O.average(items, "mmr"),
        pctAbove: items.length ? (aboveCount / items.length) * 100 : 0
      };
    }).sort((a, b) => a.period.localeCompare(b.period));

    C.chart("insightMarketTimeTrend", "bar", {
      labels: grouped.map((g) => g.period),
      datasets: [
        {
          type: "bar",
          label: "Số lượng giao dịch",
          data: grouped.map((g) => g.count),
          backgroundColor: "rgba(76, 111, 255, 0.72)",
          borderRadius: 4,
          maxBarThickness: 36,
          yAxisID: "yCount",
          order: 2
        },
        {
          type: "line",
          label: "Giá bán TB (selling_price)",
          data: grouped.map((g) => Math.round(g.avgPrice)),
          borderColor: "#16a88a",
          backgroundColor: "#16a88a",
          tension: 0.3,
          pointRadius: 3,
          pointHoverRadius: 5,
          borderWidth: 2.5,
          yAxisID: "yPrice",
          order: 1
        },
        {
          type: "line",
          label: "Giá tham chiếu TB (MMR)",
          data: grouped.map((g) => Math.round(g.avgMmr)),
          borderColor: "#f59e0b",
          backgroundColor: "#f59e0b",
          borderDash: [5, 4],
          tension: 0.3,
          pointRadius: 2.5,
          pointHoverRadius: 5,
          borderWidth: 2,
          yAxisID: "yPrice",
          order: 1
        }
      ]
    }, {
      plugins: {
        legend: { display: true, position: "bottom" },
        tooltip: {
          callbacks: {
            title: (items) => {
              const gLabel = marketTimeGrain === "year" ? "Năm bán" : marketTimeGrain === "quarter" ? "Quý bán" : "Tháng bán";
              return `${gLabel} (Dim_Date.sale_date): ${items[0].label}`;
            },
            label: (ctx) => {
              if (ctx.datasetIndex === 0) return `Số giao dịch: ${O.number.format(ctx.raw)}`;
              return `${ctx.dataset.label}: ${C.money(ctx.raw)}`;
            },
            afterBody: (items) => {
              const item = grouped[items[0].dataIndex];
              if (!item) return [];
              return [
                `Tổng giá trị giao dịch: ${C.money(item.totalValue)}`,
                `Tỷ lệ bán > MMR: ${item.pctAbove.toFixed(1)}%`
              ];
            }
          }
        }
      },
      scales: {
        x: { grid: { display: false } },
        yCount: {
          type: "linear",
          position: "left",
          beginAtZero: true,
          ticks: { precision: 0 },
          title: { display: true, text: "Số giao dịch" }
        },
        yPrice: {
          type: "linear",
          position: "right",
          grid: { drawOnChartArea: false },
          ticks: { callback: (v) => `$${O.number.format(v / 1000)}k` },
          title: { display: true, text: "Giá TB (USD)" }
        }
      }
    });
  }

  function renderColorTimeTrend(rows) {
    const validRows = rows.filter((row) => typeof row.saledate === "string" && /^\d{4}-\d{2}-\d{2}/.test(row.saledate));
    const topColors = groupedStats(validRows, (row) => O.normalizeColor(row.color), "count")
      .slice(0, 5)
      .map((item) => item.label);
    const periods = Array.from(new Set(validRows.map((row) => periodKey(row, marketTimeGrain)))).sort((a, b) => a.localeCompare(b));
    const lineColors = ["#4c6fff", "#16a88a", "#f59e0b", "#ec4899", "#8b5cf6"];

    const datasets = topColors.map((colorName, idx) => {
      const stroke = lineColors[idx % lineColors.length];
      const byPeriod = O.group(validRows.filter((r) => O.normalizeColor(r.color) === colorName), (row) => periodKey(row, marketTimeGrain));
      return {
        label: colorName,
        data: periods.map((p) => (byPeriod.get(p) || []).length),
        borderColor: stroke,
        backgroundColor: stroke,
        tension: 0.3,
        pointRadius: 2.5,
        pointHoverRadius: 5,
        borderWidth: 2
      };
    });

    C.chart("insightColorTimeTrend", "line", { labels: periods, datasets }, {
      plugins: {
        legend: { display: true, position: "bottom" },
        tooltip: {
          callbacks: {
            title: (items) => `Kỳ bán (sale_date): ${items[0].label}`,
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
      lastFilteredRows = rows;
      lastContextLabel = formatContextLabel(filters);
      setStatus("", "");

      window.VehicleTrendSummary?.renderInto("insightsTrendSummary", rows, lastContextLabel);

      if (!rows.length) {
        if (grid) grid.classList.add("hidden");
        if (empty) empty.classList.remove("hidden");
        return;
      }
      if (empty) empty.classList.add("hidden");
      if (grid) grid.classList.remove("hidden");

      renderMarketTimeTrend(rows);
      renderColorTrend(rows);
      renderColorTimeTrend(rows);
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
        scales: { x: { ticks: { callback: C.axisMoney } }, y: { grid: { display: false } } }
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

      const averages = averageByMake(rows).slice(0, 10).reverse();
      C.chart("insightAvgMake", "bar", {
        labels: averages.map((item) => item.label),
        datasets: [{ label: "Giá bán trung bình", data: averages.map((item) => item.value), backgroundColor: "#9b78e8", borderRadius: 4 }]
      }, {
        indexAxis: "y",
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: (ctx) => C.money(ctx.raw) } } },
        scales: { x: { ticks: { callback: C.axisMoney } }, y: { grid: { display: false } } }
      });

      const body = C.topWithOther(groupedStats(rows, (row) => row.body, "count"));
      C.chart("insightBody", "doughnut", {
        labels: body.map((item) => item.label),
        datasets: [{ data: body.map((item) => item.count), backgroundColor: C.palette, borderColor: "#fff", borderWidth: 3 }]
      }, { cutout: "64%" });

      const condition = O.conditionBands.map((label) => {
        const subset = rows.filter((row) => O.conditionBand(row) === label);
        return { label, count: subset.length, average: O.average(subset, "sellingprice") };
      }).filter((item) => item.count && item.label !== O.conditionBands[4]);
      C.chart("insightCondition", "bar", {
        labels: condition.map((item) => item.label),
        datasets: [{ label: "Giá bán TB", data: condition.map((item) => item.average), backgroundColor: condition.map((item) => (item.label === O.conditionBands[0] ? "#9aa5b7" : "#4c6fff")), borderRadius: 4 }]
      }, {
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: (ctx) => C.money(ctx.raw), afterLabel: (ctx) => `${O.number.format(condition[ctx.dataIndex].count)} giao dịch` } } },
        scales: { y: { ticks: { callback: C.axisMoney } } }
      });

      const sampled = sampleRows(rows);
      C.chart("insightOdometer", "scatter", {
        datasets: [{ label: "Giao dịch", data: sampled.map((row) => ({ x: row.odometer, y: row.sellingprice })), backgroundColor: "#4c6fff80", pointRadius: 3, pointHoverRadius: 5 }]
      }, {
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: (ctx) => `${O.number.format(ctx.parsed.x)} miles · ${C.money(ctx.parsed.y)}` } } },
        scales: {
          x: { title: { display: true, text: "Odometer" }, grid: { color: "#eef1f6" }, ticks: { callback: (v) => `${O.number.format(v / 1000)}k` } },
          y: { title: { display: true, text: "Selling price (USD)" }, ticks: { callback: C.axisMoney } }
        }
      });

      const pricePoints = sampleRows(rows);
      const max = rows.reduce((top, row) => Math.max(top, row.mmr, row.sellingprice), 0);
      C.chart("insightMMRScatter", "scatter", {
        datasets: [
          { label: "Giao dịch", data: pricePoints.map((row) => ({ x: row.mmr, y: row.sellingprice })), backgroundColor: "#9b78e880", pointRadius: 3 },
          { label: "Bằng MMR", data: [{ x: 0, y: 0 }, { x: max, y: max }], type: "line", borderColor: "#aab3c2", borderDash: [4, 4], borderWidth: 1, pointRadius: 0 }
        ]
      }, {
        plugins: { tooltip: { callbacks: { label: (ctx) => ctx.datasetIndex === 1 ? "Đường tham chiếu MMR" : `MMR ${C.money(ctx.parsed.x)} · Bán ${C.money(ctx.parsed.y)}` } } },
        scales: {
          x: { title: { display: true, text: "MMR (USD)" }, ticks: { callback: C.axisMoney } },
          y: { title: { display: true, text: "Selling price (USD)" }, ticks: { callback: C.axisMoney } }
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
        plugins: { tooltip: { callbacks: { label: (ctx) => `${ctx.label}: ${O.number.format(ctx.raw)} giao dịch (${rows.length ? (ctx.raw / rows.length * 100).toFixed(1) : 0}%)` } } }
      });
    } catch (err) {
      if (grid) grid.classList.add("hidden");
      setStatus("error", `Không thể tải dữ liệu Market Insights: ${err?.message || "Lỗi không xác định"}`);
    }
  }

  function buildChartDetail(chartId, rows) {
    const total = rows.length;
    const avgAll = O.average(rows, "sellingprice");
    const totalVal = O.sum(rows, "sellingprice");
    const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

    const specs = {
      insightMarketTimeTrend: () => {
        const valid = rows.filter((r) => typeof r.saledate === "string" && /^\d{4}-\d{2}-\d{2}/.test(r.saledate));
        const byPeriod = Array.from(O.group(valid, (r) => periodKey(r, marketTimeGrain)), ([p, items]) => ({
          p,
          count: items.length,
          avgPrice: O.average(items, "sellingprice"),
          avgMmr: O.average(items, "mmr"),
          total: O.sum(items, "sellingprice")
        })).sort((a, b) => a.p.localeCompare(b.p));
        const peak = byPeriod.slice().sort((a, b) => b.count - a.count)[0];
        const first = byPeriod[0];
        const last = byPeriod[byPeriod.length - 1];
        const priceDelta = first && last ? last.avgPrice - first.avgPrice : 0;
        const gLabel = marketTimeGrain === "year" ? "năm" : marketTimeGrain === "quarter" ? "quý" : "tháng";
        return {
          title: `Xu hướng thị trường theo ${gLabel} bán`,
          subtitle: `Sản lượng giao dịch & Giá bán TB vs MMR (Dim_Date.sale_date) · ${esc(lastContextLabel)}`,
          cards: [
            ["Kỳ cao điểm sản lượng", peak ? peak.p : "—", peak ? `${O.number.format(peak.count)} GD · ${C.money(peak.total)}` : ""],
            ["Biến động giá bán TB", first && last ? `${priceDelta >= 0 ? "+" : ""}${C.money(priceDelta)}` : "—", first && last ? `${first.p} (${C.money(first.avgPrice)}) → ${last.p} (${C.money(last.avgPrice)})` : ""],
            ["Số kỳ quan sát", `${byPeriod.length} ${gLabel}`, `Tổng ${O.number.format(valid.length)} giao dịch hợp lệ`]
          ],
          explain: `Biểu đồ kết hợp giữa cột sản lượng giao dịch (SUM(sales_count)) và hai đường giá trung bình (AVG(selling_price) so với AVG(mmr)) theo trục thời gian thực tế Dim_Date.sale_date, giúp theo dõi đồng thời thanh khoản thị trường và xu hướng định giá.`
        };
      },
      insightColorTimeTrend: () => {
        const valid = rows.filter((r) => typeof r.saledate === "string" && /^\d{4}-\d{2}-\d{2}/.test(r.saledate));
        const topColors = groupedStats(valid, (r) => O.normalizeColor(r.color), "count").slice(0, 5);
        const periods = Array.from(new Set(valid.map((r) => periodKey(r, marketTimeGrain)))).sort((a, b) => a.localeCompare(b));
        return {
          title: "Xu hướng Top 5 màu sắc theo thời gian",
          subtitle: `Theo dõi biến động thị hiếu màu ngoại thất · ${esc(lastContextLabel)}`,
          cards: [
            ["Màu dẫn đầu", topColors[0] ? topColors[0].label : "—", topColors[0] ? `${O.number.format(topColors[0].count)} giao dịch` : ""],
            ["Màu đứng thứ 2", topColors[1] ? topColors[1].label : "—", topColors[1] ? `${O.number.format(topColors[1].count)} giao dịch` : ""],
            ["Chuỗi thời gian", `${periods.length} kỳ`, periods.length ? `${periods[0]} → ${periods[periods.length - 1]}` : "—"]
          ],
          explain: `Theo dõi sự thay đổi số lượng giao dịch của 5 màu xe phổ biến nhất qua từng kỳ bán (Dim_Date.sale_date), hỗ trợ nhận diện màu sắc giữ nhịp thanh khoản ổn định hay biến động theo mùa.`
        };
      },
      insightColors: () => {
        const list = groupedStats(rows, (r) => O.normalizeColor(r.color), "count");
        const top = list[0];
        const miss = list.find((x) => x.label.startsWith("Chưa xác định"));
        return {
          title: "Xu hướng theo màu sắc (Dim_Vehicle.color)",
          subtitle: `Sắp xếp giảm dần theo số lượng giao dịch · ${esc(lastContextLabel)}`,
          cards: [
            ["Màu phổ biến nhất", top ? top.label : "—", top ? `${O.number.format(top.count)} GD (${(top.count / total * 100).toFixed(1)}%)` : ""],
            ["Giá TB màu dẫn đầu", top ? C.money(top.avg) : "—", `So với TB chung: ${C.money(avgAll)}`],
            ["Giá trị thiếu / NULL", miss ? `${O.number.format(miss.count)} GD` : "0 GD", "Gom vào nhóm Chưa xác định (Unknown)"]
          ],
          explain: `Biểu đồ thống kê ${list.length} nhóm màu ngoại thất từ Dim_Vehicle.color. Các bản ghi thiếu/rỗng/NULL được chuẩn hóa tách riêng thay vì xóa bỏ, giúp bảo toàn đủ ${O.number.format(total)} giao dịch.`
        };
      },
      insightTransmissionShare: () => {
        const list = groupedStats(rows, (r) => O.normalizeTransmission(r.transmission), "count");
        const top = list[0];
        const sec = list[1];
        return {
          title: "Doanh số theo loại hộp số (Dim_Vehicle.transmission)",
          subtitle: `Đã chuẩn hóa cách viết tương đương · ${esc(lastContextLabel)}`,
          cards: [
            ["Hộp số chủ đạo", top ? top.label : "—", top ? `${O.number.format(top.count)} GD (${(top.count / total * 100).toFixed(1)}%)` : ""],
            ["Nhóm đứng thứ 2", sec ? sec.label : "—", sec ? `${O.number.format(sec.count)} GD · TB ${C.money(sec.avg)}` : "Không có"],
            ["Tổng số nhóm hộp số", `${list.length} nhóm`, "Không tự gộp giá trị chưa xác định"]
          ],
          explain: `Hàm chuẩn hóa gom các biến thể viết hoa/thường ('automatic', 'Automatic' → 'Automatic'; 'manual', 'Manual' → 'Manual') và giữ riêng nhóm chưa xác định để phản ánh trung thực chất lượng dữ liệu.`
        };
      },
      insightTransmissionTrend: () => {
        const valid = rows.filter((r) => typeof r.saledate === "string" && /^\d{4}-\d{2}-\d{2}/.test(r.saledate));
        const keyFn = (r) => (transmissionGrain === "year" ? String(O.saleYear(r)) : O.monthLabel(r));
        const byPeriod = Array.from(O.group(valid, keyFn), ([p, items]) => ({ p, count: items.length })).sort((a, b) => a.p.localeCompare(b.p));
        const peak = byPeriod.slice().sort((a, b) => b.count - a.count)[0];
        return {
          title: `Xu hướng doanh số hộp số theo ${transmissionGrain === "year" ? "năm" : "tháng"} bán`,
          subtitle: `Trục thời gian lấy từ Dim_Date.sale_date · ${esc(lastContextLabel)}`,
          cards: [
            ["Số kỳ quan sát", `${byPeriod.length} ${transmissionGrain === "year" ? "năm" : "tháng"}`, byPeriod.length ? `${byPeriod[0].p} → ${byPeriod[byPeriod.length - 1].p}` : "—"],
            ["Kỳ cao điểm nhất", peak ? peak.p : "—", peak ? `${O.number.format(peak.count)} giao dịch` : ""],
            ["Tổng giao dịch hợp lệ", O.number.format(valid.length), "Dựa 100% trên Dim_Date.sale_date"]
          ],
          explain: `Biểu đồ tách từng đường theo loại hộp số và lấy mốc thời gian từ Dim_Date.sale_date (tuyệt đối không dùng năm sản xuất manufacture_year) để phản ánh đúng nhịp giao dịch thực tế.`
        };
      },
      insightColorTransmission: () => {
        const pairs = Array.from(O.group(rows, (r) => `${O.normalizeColor(r.color)} + ${O.normalizeTransmission(r.transmission)}`),
          ([label, items]) => ({ label, count: items.length, avg: O.average(items, "sellingprice") })).sort((a, b) => b.count - a.count);
        const top = pairs[0];
        return {
          title: "Phân tích kết hợp Màu sắc × Hộp số",
          subtitle: `Biểu đồ cột nhóm Top 8 màu sắc × loại hộp số · ${esc(lastContextLabel)}`,
          cards: [
            ["Tổ hợp phổ biến #1", top ? top.label : "—", top ? `${O.number.format(top.count)} GD (${(top.count / total * 100).toFixed(1)}%)` : ""],
            ["Giá bán TB tổ hợp #1", top ? C.money(top.avg) : "—", `TB toàn bộ: ${C.money(avgAll)}`],
            ["Số tổ hợp phân tích", `${pairs.length} cặp`, "Hiển thị Top 8 màu có sản lượng cao nhất"]
          ],
          explain: `Biểu đồ cột nhóm giúp so sánh trực diện mức độ tập trung của từng loại hộp số trong mỗi màu xe. Rê chuột vào từng cột để xem số lượng giao dịch và giá bán trung bình của cặp tương ứng.`
        };
      },
      insightTopMakes: () => {
        const makes = groupedStats(rows, (r) => r.make, "sum");
        const top = makes[0];
        return {
          title: "Top 10 hãng xe theo tổng giá trị giao dịch",
          subtitle: `SUM(selling_price) · không phải lợi nhuận · ${esc(lastContextLabel)}`,
          cards: [
            ["Hãng dẫn đầu", top ? top.label : "—", top ? `${C.money(top.value)} (${O.number.format(top.count)} GD)` : ""],
            ["Tỷ trọng giá trị Top 1", top && totalVal ? `${(top.value / totalVal * 100).toFixed(1)}%` : "0%", `Tổng toàn sàn: ${C.money(totalVal)}`],
            ["Số hãng có giao dịch", `${makes.length} hãng`, `Giá TB chung: ${C.money(avgAll)}`]
          ],
          explain: `Xếp hạng các hãng xe dựa trên tổng giá trị giao dịch (SUM(selling_price)). Đây là tổng doanh số gõ búa, không phản ánh lợi nhuận vì dữ liệu không chứa giá vốn hay chi phí.`
        };
      },
      insightModels: () => {
        const models = Array.from(O.group(rows, (r) => `${r.make} ${r.model}`), ([label, items]) => ({ label, count: items.length, avg: O.average(items, "sellingprice") })).sort((a, b) => b.count - a.count);
        const top = models[0];
        return {
          title: "Top 10 dòng xe giao dịch nhiều nhất",
          subtitle: `Xếp hạng theo số lượng giao dịch (SUM(sales_count)) · ${esc(lastContextLabel)}`,
          cards: [
            ["Dòng xe bán chạy #1", top ? top.label : "—", top ? `${O.number.format(top.count)} giao dịch` : ""],
            ["Giá TB dòng xe #1", top ? C.money(top.avg) : "—", `So với TB chung: ${C.money(avgAll)}`],
            ["Tổng số dòng xe", `${models.length} dòng`, "Tính trên phạm vi lọc hiện tại"]
          ],
          explain: `Cho biết những mẫu xe có tính thanh khoản cao nhất trên sàn đấu giá. Các dòng phổ thông thường đứng đầu về số lượng nhờ nguồn cung lớn từ xe cho thuê và đại lý.`
        };
      },
      insightAvgMake: () => {
        const avgs = averageByMake(rows);
        const top = avgs[0];
        const low = avgs[avgs.length - 1];
        return {
          title: "Giá bán trung bình theo hãng xe",
          subtitle: `AVG(selling_price) · chỉ gồm hãng có từ ${MIN_SALES_FOR_AVERAGE} giao dịch · ${esc(lastContextLabel)}`,
          cards: [
            ["Hãng giá TB cao nhất", top ? top.label : "—", top ? `${C.money(top.value)} (${O.number.format(top.count)} GD)` : ""],
            ["Hãng giá TB thấp nhất", low ? low.label : "—", low ? `${C.money(low.value)} (${O.number.format(low.count)} GD)` : ""],
            ["Giá bán TB toàn bộ", C.money(avgAll), `Trên ${O.number.format(total)} giao dịch`]
          ],
          explain: `Giá bán bình quân phản ánh phân khúc định vị của từng hãng. Các hãng xe sang thường có đơn giá cao hơn nhưng số lượng giao dịch ít hơn nhóm xe phổ thông.`
        };
      },
      insightBody: () => {
        const bodies = groupedStats(rows, (r) => r.body, "count");
        const top = bodies[0];
        return {
          title: "Phân bố thị hiếu theo kiểu dáng thân xe (body)",
          subtitle: `Tỷ trọng số lượng giao dịch · ${esc(lastContextLabel)}`,
          cards: [
            ["Kiểu dáng chủ đạo", top ? top.label : "—", top ? `${O.number.format(top.count)} GD (${(top.count / total * 100).toFixed(1)}%)` : ""],
            ["Giá TB kiểu dáng #1", top ? C.money(top.avg) : "—", `TB chung: ${C.money(avgAll)}`],
            ["Số kiểu dáng", `${bodies.length} loại`, "Từ Dim_Vehicle.body"]
          ],
          explain: `Thể hiện cơ cấu nhu cầu theo kiểu dáng thân vỏ (Sedan, SUV, Truck, Hatchback, Van...). Giúp nhận diện nhóm phương tiện chiếm thị phần áp đảo trên sàn.`
        };
      },
      insightCondition: () => {
        const bands = O.conditionBands.map((label) => {
          const s = rows.filter((r) => O.conditionBand(r) === label);
          return { label, count: s.length, avg: O.average(s, "sellingprice") };
        });
        return {
          title: "So sánh giá bán theo nhóm tình trạng xe (Condition)",
          subtitle: `AVG(selling_price) theo nhóm điểm kiểm định · ${esc(lastContextLabel)}`,
          cards: bands.filter((b) => b.count && b.label !== O.conditionBands[4]).map((b) => [b.label, C.money(b.avg), `${O.number.format(b.count)} giao dịch`]),
          explain: `Trong thang 11–49, xe có điểm tình trạng cao hơn thường đạt giá trung bình cao hơn. Nhóm 1–5 được tách riêng vì có vẻ dùng thang điểm khác; không nên so sánh trực tiếp với các nhóm còn lại.`
        };
      },
      insightOdometer: () => {
        const lowOdo = rows.filter((r) => r.odometer < 50000);
        const highOdo = rows.filter((r) => r.odometer >= 120000);
        return {
          title: "Mối quan hệ giữa Odometer và Giá bán",
          subtitle: `Biểu đồ phân tán từng giao dịch · ${esc(lastContextLabel)}`,
          cards: [
            ["Xe chạy ít (< 50k)", C.money(O.average(lowOdo, "sellingprice")), `${O.number.format(lowOdo.length)} giao dịch`],
            ["Xe chạy nhiều (≥ 120k)", C.money(O.average(highOdo, "sellingprice")), `${O.number.format(highOdo.length)} giao dịch`],
            ["Odometer trung bình", `${O.number.format(Math.round(O.average(rows, "odometer")))} mi`, `Biểu đồ lấy mẫu tối đa ${O.number.format(SCATTER_POINTS)} điểm`]
          ],
          explain: `Thể hiện xu hướng khấu hao tự nhiên theo quãng đường đã đi: chỉ số odometer càng tăng thì giá bán trung bình càng giảm. Các điểm nằm xa đám mây chính thường là xe hạng sang hoặc tình trạng đặc biệt.`
        };
      },
      insightMMRScatter: () => {
        const avgDiff = O.average(rows.map((r) => ({ d: r.sellingprice - r.mmr })), "d");
        const avgMmr = O.average(rows, "mmr");
        return {
          title: "So sánh Selling Price với giá tham khảo MMR",
          subtitle: `Đường chéo y = x là mốc bán bằng đúng MMR · ${esc(lastContextLabel)}`,
          cards: [
            ["Selling Price TB", C.money(avgAll), `${O.number.format(total)} giao dịch`],
            ["MMR tham khảo TB", C.money(avgMmr), "Manheim Market Report"],
            ["Độ lệch TB (Price - MMR)", `${avgDiff >= 0 ? "+" : ""}${C.money(avgDiff)}`, "Không phải lợi nhuận ròng"]
          ],
          explain: `Các điểm nằm phía trên đường chéo nét đứt là giao dịch bán cao hơn giá thị trường tham khảo MMR; phía dưới là bán thấp hơn MMR. Độ bám sát đường chéo phản ánh độ tin cậy của chỉ số MMR.`
        };
      },
      insightMMRShare: () => {
        const above = rows.filter((r) => r.sellingprice > r.mmr).length;
        const equal = rows.filter((r) => r.sellingprice === r.mmr).length;
        const below = total - above - equal;
        return {
          title: "Tỷ lệ giao dịch bán Cao hơn / Bằng / Thấp hơn MMR",
          subtitle: `Phân loại toàn bộ ${O.number.format(total)} giao dịch · ${esc(lastContextLabel)}`,
          cards: [
            ["Cao hơn MMR", `${(above / total * 100).toFixed(1)}%`, `${O.number.format(above)} giao dịch`],
            ["Bằng đúng MMR", `${(equal / total * 100).toFixed(1)}%`, `${O.number.format(equal)} giao dịch`],
            ["Thấp hơn MMR", `${(below / total * 100).toFixed(1)}%`, `${O.number.format(below)} giao dịch`]
          ],
          explain: `Tổng hợp tỷ trọng giao dịch theo chênh lệch so với giá tham khảo MMR. Lưu ý: giao dịch bán cao hơn hay thấp hơn MMR chỉ phản ánh mức giá so với tham chiếu thị trường, không đồng nghĩa lời hay lỗ.`
        };
      }
    };

    const builder = specs[chartId];
    return builder ? builder() : {
      title: "Chi tiết biểu đồ",
      subtitle: lastContextLabel,
      cards: [["Số giao dịch", O.number.format(total), "Trong phạm vi lọc"]],
      explain: "Biểu đồ được tính toán trực tiếp trên dữ liệu đang hiển thị."
    };
  }

  function openChartModal(chartId) {
    const modal = document.getElementById("insightModal");
    if (!modal || !chartId) return;
    if (!lastFilteredRows.length && O.records.length) {
      lastFilteredRows = O.filterRows(getFilters(), O.records);
    }

    const detail = buildChartDetail(chartId, lastFilteredRows);
    document.getElementById("insightModalHeader").innerHTML = `
      <span class="detail-type is-fact">MARKET INSIGHTS · PHÓNG TO CHI TIẾT</span>
      <h2 id="insightModalTitle">${detail.title}</h2>
      <p class="modal-subtitle">${detail.subtitle}</p>`;

    document.getElementById("insightModalDetails").innerHTML = `
      <div class="insight-detail-grid">
        ${detail.cards.map(([lbl, val, sub]) => `<div class="insight-detail-box"><small>${lbl}</small><strong>${val}</strong><span>${sub}</span></div>`).join("")}
      </div>
      <div class="insight-detail-explain"><strong>Giải thích chi tiết:</strong> ${detail.explain}</div>`;

    modal.classList.remove("hidden", "is-open");
    void modal.offsetWidth;
    modal.classList.add("is-open");

    const cfg = C.getConfig(chartId);
    if (cfg && window.Chart) {
      try {
        const clonedData = {
          labels: cfg.data.labels ? [...cfg.data.labels] : undefined,
          datasets: (cfg.data.datasets || []).map((ds) => ({ ...ds, data: Array.isArray(ds.data) ? [...ds.data] : ds.data }))
        };
        const zoomedOptions = C.merge(cfg.options || {}, {
          animation: { duration: 350 },
          plugins: { legend: { labels: { font: { size: 13 } } } }
        });
        requestAnimationFrame(() => {
          C.chart("insightModalCanvas", cfg.type, clonedData, zoomedOptions);
        });
      } catch (err) {
        console.warn("[MarketInsights] Modal chart render error:", err);
      }
    }
    if (window.lucide) lucide.createIcons();
  }

  function closeChartModal() {
    const modal = document.getElementById("insightModal");
    if (!modal) return;
    modal.classList.remove("is-open");
    modal.classList.add("hidden");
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
        const switchGroup = btn.closest(".grain-switch");
        const target = switchGroup?.dataset.target || "transmission";
        const grain = btn.dataset.grain || "month";
        if (target === "market") {
          marketTimeGrain = grain;
        } else {
          transmissionGrain = grain;
        }
        switchGroup?.querySelectorAll(".grain-btn").forEach((b) => b.classList.toggle("active", b === btn));
        render();
      });
    });
    document.querySelectorAll(".info-button[data-chart]").forEach((button) => {
      button.setAttribute("aria-label", button.title);
    });
    document.getElementById("insightsGrid")?.addEventListener("click", (event) => {
      const btn = event.target.closest(".info-button[data-chart]");
      if (btn) openChartModal(btn.dataset.chart);
    });
    document.getElementById("closeInsightModal")?.addEventListener("click", closeChartModal);
    document.getElementById("insightModal")?.addEventListener("click", (event) => {
      if (event.target.id === "insightModal") closeChartModal();
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") closeChartModal();
    });
  }

  window.VehicleInsights = Object.freeze({ init, render, openChartModal });
})();
