(function () {
  const O = window.VehicleOLAP;
  const C = window.VehicleCharts;
  const state = {
    tab: "rollup", rollupLevel: "year", drillDimension: "time", drillLevel: 0, drillParent: "", drillStack: [],
    sliceDimension: "year", sliceValue: "2015", pivotRows: "make", pivotColumns: "saleYear", pivotMetric: "sum",
    msMonth: "", msMake: "", msSort: "totalValue",
    raMake: "", raMode: "byMake", raDirection: ""
  };
  const CHART_GROUPS = 15;
  const labels = {
    rollup: ["Roll-up", "Tổng hợp giao dịch từ cấp thời gian chi tiết lên năm, quý hoặc tháng."],
    drilldown: ["Drill-down", "Đi từ tổng quan xuống cấp chi tiết hơn trong hệ phân cấp thời gian, xe hoặc địa lý."],
    slice: ["Slice", "Cắt khối dữ liệu theo một giá trị duy nhất của một chiều phân tích."],
    dice: ["Dice", "Lọc đồng thời nhiều chiều để tạo một lát cắt con của khối dữ liệu."],
    pivot: ["Pivot", "Xoay chiều hàng / cột để so sánh measure giữa các nhóm."],
    monthly_summary: ["Fact_Monthly_Market_Summary (Aggregate Fact)", "Truy vấn bảng tổng hợp theo tháng × hãng xe: sản lượng, tổng giá trị giao dịch, giá TB, MMR TB và tỷ lệ bán > MMR."],
    reauction: ["Fact_Vehicle_Reauction (Snapshot Fact)", "Phân tích các xe (VIN) xuất hiện đấu giá từ 2 lần trở lên: số ngày giữa các lần, biến động giá và số km."]
  };
  const distinct = (field) => Array.from(new Set(O.records.map((row) => row[field]).filter(Boolean))).sort((a, b) => String(a).localeCompare(String(b)));
  const selected = (list, value) => list.map((item) => `<option value="${esc(item.value)}" ${item.value === value ? "selected" : ""}>${esc(item.label)}</option>`).join("");
  function esc(value) { return String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char])); }
  function select(id, options, value, aria) { return `<label class="olap-control"><span>${aria}</span><select id="${id}" aria-label="${aria}">${selected(options, value)}</select></label>`; }
  function optionList(items, first = "Tất cả") { return [{ value: "", label: first }, ...items.map((item) => ({ value: item, label: item }))]; }
  function mostCommon(field) {
    const key = (row) => (field === "year" ? O.saleYear(row) : O.value(row, field));
    return Array.from(O.group(O.records, key)).sort((a, b) => b[1].length - a[1].length)[0]?.[0] || "";
  }
  function setResult(title, rows, columns, chartData, type = "bar", options = {}) {
    const empty = !rows.length;
    document.getElementById("olapSummary").innerHTML = `<span><strong>${esc(title)}</strong></span><span>${O.number.format(rows.length)} nhóm · ${O.number.format(rows.reduce((n, row) => n + (row.count || 0), 0))} giao dịch</span>`;
    document.getElementById("olapEmpty").classList.toggle("hidden", !empty);
    document.getElementById("olapChart").classList.toggle("hidden", empty);
    document.querySelector(".olap-table-wrap").classList.toggle("hidden", empty);
    if (empty) {
      document.getElementById("olapHead").innerHTML = "";
      document.getElementById("olapBody").innerHTML = "";
      return;
    }
    document.getElementById("olapHead").innerHTML = `<tr>${columns.map((col) => `<th>${esc(col.title)}</th>`).join("")}</tr>`;
    document.getElementById("olapBody").innerHTML = rows.map((row) => `<tr>${columns.map((col) => `<td>${col.render ? col.render(row) : esc(row[col.key])}</td>`).join("")}</tr>`).join("");
    C.chart("olapChart", type, chartData, options);
  }
  function amountCell(value) { return `<strong>${C.money(value)}</strong>`; }
  function countCell(value) { return O.number.format(value); }
  function controlsMarkup() {
    if (state.tab === "rollup") {
      return select("rollupLevel", [{ value: "year", label: "Năm" }, { value: "quarter", label: "Quý" }, { value: "month", label: "Tháng" }], state.rollupLevel, "Tổng hợp theo");
    }
    if (state.tab === "drilldown") {
      const current = state.drillStack.length ? `<button class="button secondary" id="drillBack"><i data-lucide="arrow-left"></i> Quay lại cấp trước</button><span class="drill-path">Cấp ${state.drillLevel + 1} ${state.drillParent ? `· ${esc(state.drillParent)}` : ""}</span>` : `<span class="drill-path">Chọn một mục trong bảng để đi sâu hơn</span>`;
      return select("drillDimension", [{ value: "time", label: "Thời gian: Năm → Quý → Tháng" }, { value: "vehicle", label: "Xe: Hãng → Dòng → Phiên bản" }, { value: "geo", label: "Địa lý: Quốc gia → Bang → Thành phố" }], state.drillDimension, "Phân cấp") + current;
    }
    if (state.tab === "slice") {
      const field = state.sliceDimension;
      const options = field === "year"
        ? [...new Set(O.records.map(O.saleYear))].sort().map(String)
        : field === "color"
          ? [...new Set(O.records.map((r) => O.normalizeColor(r.color)))].sort()
          : field === "transmission"
            ? [...new Set(O.records.map((r) => O.normalizeTransmission(r.transmission)))].sort()
            : distinct(field);
      return select("sliceDimension", [
        { value: "year", label: "Năm bán" }, { value: "make", label: "Hãng xe" },
        { value: "color", label: "Màu sắc" }, { value: "transmission", label: "Hộp số" },
        { value: "state", label: "Bang / khu vực" }, { value: "seller", label: "Người bán" }
      ], field, "Chiều") +
        select("sliceValue", optionList(options, "Chọn một giá trị"), state.sliceValue, "Giá trị");
    }
    if (state.tab === "dice") {
      const filters = window.VehicleDiceFilters || {};
      const html = `<label class="olap-control"><span>Từ ngày</span><input id="diceFrom" type="date" value="${esc(filters.from || "")}"></label><label class="olap-control"><span>Đến ngày</span><input id="diceTo" type="date" value="${esc(filters.to || "")}"></label>` +
        select("diceMake", optionList(distinct("make")), filters.make || "", "Hãng xe") +
        select("diceBody", optionList(distinct("body")), filters.body || "", "Kiểu dáng") +
        select("diceState", optionList(distinct("state")), filters.state || "", "Bang") +
        `<label class="olap-control"><span>Giá bán từ (USD)</span><input id="diceMin" type="number" min="0" placeholder="0" value="${esc(filters.minPrice || "")}"></label><label class="olap-control"><span>Đến (USD)</span><input id="diceMax" type="number" min="0" placeholder="Không giới hạn" value="${esc(filters.maxPrice || "")}"></label>` +
        `<label class="olap-control"><span>Condition tối thiểu</span><input id="diceCondition" type="number" min="1" max="49" placeholder="Không lọc" value="${esc(filters.minCondition || "")}"></label>`;
      return `${html}<button class="button primary" id="applyDice"><i data-lucide="list-filter"></i> Apply Filters</button><button class="button secondary" id="resetDice"><i data-lucide="rotate-ccw"></i> Reset</button>`;
    }
    if (state.tab === "monthly_summary") {
      const months = Array.from(new Set(O.records.filter((r) => /^\d{4}-\d{2}/.test(r.saledate || "")).map((r) => O.monthLabel(r)))).sort();
      return select("msMonth", optionList(months, "Tất cả tháng"), state.msMonth, "Tháng bán") +
        select("msMake", optionList(distinct("make"), "Tất cả hãng"), state.msMake, "Hãng xe") +
        select("msSort", [
          { value: "totalValue", label: "Tổng giá trị giao dịch" },
          { value: "count", label: "Số giao dịch" },
          { value: "pctAbove", label: "Tỷ lệ > MMR (%)" },
          { value: "avgPrice", label: "Giá bán trung bình" }
        ], state.msSort, "Sắp xếp theo");
    }
    if (state.tab === "reauction") {
      return select("raMode", [
        { value: "byMake", label: "Tổng hợp theo hãng xe" },
        { value: "byVin", label: "Chi tiết từng xe (VIN)" }
      ], state.raMode, "Chế độ xem") +
        select("raMake", optionList(distinct("make"), "Tất cả hãng"), state.raMake, "Hãng xe") +
        select("raDirection", [
          { value: "", label: "Tất cả biến động" },
          { value: "up", label: "Tăng giá (price_delta > 0)" },
          { value: "down", label: "Giảm giá (price_delta < 0)" }
        ], state.raDirection, "Biến động giá");
    }
    return select("pivotRows", [
      { value: "make", label: "Hãng xe" }, { value: "color", label: "Màu sắc" }, { value: "transmission", label: "Hộp số" },
      { value: "body", label: "Kiểu dáng" }, { value: "state", label: "Bang" }, { value: "conditionBand", label: "Nhóm tình trạng" }
    ], state.pivotRows, "Hàng") +
      select("pivotColumns", [
        { value: "saleYear", label: "Năm" }, { value: "transmission", label: "Hộp số" }, { value: "color", label: "Màu sắc" },
        { value: "make", label: "Hãng xe" }, { value: "body", label: "Kiểu dáng" }, { value: "state", label: "Bang" },
        { value: "conditionBand", label: "Nhóm tình trạng" }
      ], state.pivotColumns, "Cột") +
      select("pivotMetric", [
        { value: "sum", label: "Tổng giá trị giao dịch" }, { value: "count", label: "Số giao dịch" },
        { value: "average", label: "Giá bán trung bình" }
      ], state.pivotMetric, "Chỉ số");
  }
  function renderRollup() {
    const level = state.rollupLevel;
    const rows = O.rollup(level);
    const byLabel = level === "year" ? "Năm" : level === "quarter" ? "Quý" : "Tháng";
    setResult(`Roll-up theo ${byLabel.toLowerCase()}`, rows, [
      { key: "label", title: byLabel }, { key: "count", title: "Số giao dịch", render: (row) => countCell(row.count) },
      { key: "total", title: "Tổng giá trị", render: (row) => amountCell(row.total) },
      { key: "average", title: "Giá bán TB", render: (row) => C.money(row.average) }
    ], { labels: rows.map((row) => row.label), datasets: [{ label: "Tổng giá trị giao dịch", data: rows.map((row) => row.total), backgroundColor: "#4c6fff", borderRadius: 5 }] },
    "bar", { plugins: { legend: { display: false }, tooltip: { callbacks: { label: (ctx) => C.money(ctx.raw) } } }, scales: { y: { ticks: { callback: C.axisMoney } } } });
    window.VehicleTrendSummary?.renderInto("olapTrendSummary", O.records, `OLAP Roll-up (${byLabel})`);
  }
  function renderDrill() {
    const rows = O.hierarchyRows(state.drillDimension, state.drillLevel, state.drillParent || null);
    const dimName = state.drillDimension === "time" ? ["Năm", "Quý", "Tháng"][state.drillLevel]
      : state.drillDimension === "vehicle" ? ["Hãng xe", "Dòng xe", "Phiên bản"][state.drillLevel]
        : ["Quốc gia", "Bang / khu vực", "Thành phố"][state.drillLevel];
    const canDrill = state.drillLevel < 2;
    // Time stays chronological; other dimensions list the largest groups first.
    if (state.drillDimension !== "time") rows.sort((a, b) => b.total - a.total);
    const charted = rows.slice(0, CHART_GROUPS);
    const columns = [
      { key: "label", title: canDrill ? `${dimName} · chọn để drill-down` : dimName },
      { key: "count", title: "Số giao dịch", render: (row) => countCell(row.count) },
      { key: "total", title: "Tổng giá trị", render: (row) => amountCell(row.total) },
      { key: "average", title: "Giá bán TB", render: (row) => C.money(row.average) }
    ];
    setResult(`Drill-down · ${dimName}`, rows, columns, { labels: charted.map((row) => row.label), datasets: [{ label: "Tổng giá trị", data: charted.map((row) => row.total), backgroundColor: "#16a88a", borderRadius: 5 }] },
      "bar", { plugins: { legend: { display: false }, tooltip: { callbacks: { label: (ctx) => C.money(ctx.raw) } } }, scales: { y: { ticks: { callback: C.axisMoney } } } });
    document.querySelectorAll("#olapBody tr").forEach((tr, index) => {
      if (!canDrill) return;
      tr.classList.add("drill-row");
      tr.title = "Chọn để xem cấp chi tiết hơn";
      tr.addEventListener("click", () => {
        const label = rows[index].label;
        const old = { level: state.drillLevel, parent: state.drillParent };
        state.drillStack.push(old);
        state.drillLevel += 1;
        if (state.drillDimension === "time") {
          state.drillParent = state.drillLevel === 1 ? label : `${state.drillParent}-Q${label.replace("Q", "")}`;
        } else {
          state.drillParent = state.drillLevel === 1 ? label : `${state.drillParent} / ${label}`;
        }
        render();
      });
    });
    const drillSubset = state.drillParent ? O.records.filter((row) => {
      if (state.drillDimension === "time") {
        if (state.drillLevel === 1) return O.saleYear(row) === Number(state.drillParent);
        const match = state.drillParent.match(/^(\d{4})-Q([1-4])$/);
        return match && O.saleYear(row) === Number(match[1]) && O.quarter(row) === Number(match[2]);
      }
      if (state.drillDimension === "vehicle") {
        const [make, model] = state.drillParent.split(" / ");
        return state.drillLevel === 1 ? row.make === state.drillParent : row.make === make && row.model === model;
      }
      const [country, stateCode] = state.drillParent.split(" / ");
      return state.drillLevel === 1 ? row.country === state.drillParent : row.country === country && row.state === stateCode;
    }) : O.records;
    window.VehicleTrendSummary?.renderInto("olapTrendSummary", drillSubset, `OLAP Drill-down · ${dimName}${state.drillParent ? ` (${state.drillParent})` : ""}`);
  }
  function renderSlice() {
    const field = state.sliceDimension;
    const activeValue = state.sliceValue;
    const rows = activeValue ? O.filterRows({ [field]: activeValue }) : [];
    const grouped = Array.from(O.group(rows, (row) => row.make), ([label, items]) => ({ label, count: items.length, total: O.sum(items, "sellingprice"), average: O.average(items, "sellingprice") })).sort((a, b) => b.total - a.total);
    const charted = grouped.slice(0, CHART_GROUPS);
    setResult(activeValue ? `Slice · ${field} = ${activeValue}` : "Slice · chọn một giá trị chiều", grouped, [
      { key: "label", title: "Hãng xe" }, { key: "count", title: "Số giao dịch", render: (row) => countCell(row.count) },
      { key: "total", title: "Tổng giá trị", render: (row) => amountCell(row.total) },
      { key: "average", title: "Giá bán TB", render: (row) => C.money(row.average) }
    ], { labels: charted.map((row) => row.label), datasets: [{ label: "Tổng giá trị", data: charted.map((row) => row.total), backgroundColor: "#9b78e8", borderRadius: 5 }] },
    "bar", {
      indexAxis: "y",
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: (ctx) => C.money(ctx.raw) } } },
      scales: { x: { ticks: { callback: C.axisMoney } }, y: { ticks: { autoSkip: false } } }
    });
    window.VehicleTrendSummary?.renderInto("olapTrendSummary", rows, activeValue ? `OLAP Slice · ${field} = ${activeValue}` : "OLAP Slice (chưa chọn giá trị)");
  }
  function renderDice() {
    const filters = window.VehicleDiceFilters || {};
    const rows = O.filterRows(filters);
    const grouped = Array.from(O.group(rows, (row) => O.monthLabel(row)), ([label, items]) => ({ label, count: items.length, total: O.sum(items, "sellingprice"), average: O.average(items, "sellingprice") })).sort((a, b) => a.label.localeCompare(b.label));
    const active = Object.entries(filters).filter(([, value]) => value).map(([key, value]) => `<span class="filter-chip">${esc(key)}: ${esc(value)}</span>`).join("");
    document.getElementById("olapExplanation").innerHTML = `<div class="filter-chips">${active || "<span class='muted-label'>Chưa áp dụng bộ lọc nào</span>"}</div>`;
    setResult("Dice · giá trị giao dịch theo tháng", grouped, [
      { key: "label", title: "Tháng" }, { key: "count", title: "Số giao dịch", render: (row) => countCell(row.count) },
      { key: "total", title: "Tổng giá trị", render: (row) => amountCell(row.total) },
      { key: "average", title: "Giá bán TB", render: (row) => C.money(row.average) }
    ], { labels: grouped.map((row) => row.label), datasets: [{ label: "Tổng giá trị", data: grouped.map((row) => row.total), borderColor: "#e19a62", backgroundColor: "rgba(225,154,98,.12)", fill: true, tension: .3 }] },
    "line", { plugins: { legend: { display: false }, tooltip: { callbacks: { label: (ctx) => C.money(ctx.raw) } } }, scales: { y: { ticks: { callback: C.axisMoney } } } });
    const diceCtx = Object.entries(filters).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join(", ");
    window.VehicleTrendSummary?.renderInto("olapTrendSummary", rows, diceCtx ? `OLAP Dice (${diceCtx})` : "OLAP Dice (chưa lọc)");
  }
  function renderPivot() {
    const rowKey = state.pivotRows;
    const colKey = state.pivotColumns;
    const metric = state.pivotMetric;
    const result = O.pivot(O.records, rowKey, colKey, metric);
    const rowTitle = O.dimensions[rowKey]?.label || rowKey;
    const colTitle = O.dimensions[colKey]?.label || colKey;
    const metricTitle = metric === "sum" ? "Tổng giá trị giao dịch" : metric === "count" ? "Số giao dịch" : "Giá bán trung bình";
    const header = `<tr><th>${esc(rowTitle)}</th>${result.columns.map((col) => `<th>${esc(col)}</th>`).join("")}<th>Tổng</th></tr>`;
    document.getElementById("olapHead").innerHTML = header;
    document.getElementById("olapBody").innerHTML = result.rows.map((row) => `<tr><td><strong>${esc(row.label)}</strong></td>${row.values.map((val) => `<td>${val == null ? "—" : metric === "count" ? O.number.format(val) : C.money(val)}</td>`).join("")}<td><strong>${metric === "count" ? O.number.format(row.total) : C.money(row.total)}</strong></td></tr>`).join("");
    document.getElementById("olapSummary").innerHTML = `<span><strong>Pivot · ${esc(rowTitle)} × ${esc(colTitle)} · ${metricTitle}</strong></span><span>${result.rows.length} hàng · ${result.columns.length} cột</span>`;
    const datasets = result.columns.slice(0, 8).map((col, index) => ({
      label: col, data: result.rows.slice(0, 12).map((row) => row.values[result.columns.indexOf(col)]),
      backgroundColor: C.palette[index % C.palette.length], borderRadius: 4, maxBarThickness: 22
    }));
    C.chart("olapChart", "bar", { labels: result.rows.slice(0, 12).map((row) => row.label), datasets }, {
      plugins: { tooltip: { callbacks: { label: (ctx) => `${ctx.dataset.label}: ${metric === "count" ? O.number.format(ctx.raw) : C.money(ctx.raw)}` } } },
      scales: { y: { ticks: { callback: (v) => metric === "count" ? O.number.format(v) : C.axisMoney(v) } } }
    });
    window.VehicleTrendSummary?.renderInto("olapTrendSummary", O.records, `OLAP Pivot (${rowTitle} × ${colTitle})`);
  }
  function renderMonthlySummary() {
    const dated = O.records.filter((r) => typeof r.saledate === "string" && /^\d{4}-\d{2}/.test(r.saledate));
    const filtered = dated.filter((r) =>
      (!state.msMonth || O.monthLabel(r) === state.msMonth) &&
      (!state.msMake || r.make === state.msMake)
    );
    const rows = Array.from(O.group(filtered, (r) => `${O.monthLabel(r)}|||${r.make || "Unknown"}`), ([key, items]) => {
      const [saleMonth, make] = key.split("|||");
      const totalValue = O.sum(items, "sellingprice");
      const avgPrice = O.average(items, "sellingprice");
      const avgMmr = O.average(items, "mmr");
      const aboveCount = items.filter((x) => Number(x.sellingprice) > Number(x.mmr)).length;
      return {
        label: `${saleMonth} · ${make}`,
        saleMonth,
        make,
        count: items.length,
        totalValue,
        avgPrice,
        avgMmr,
        avgDiff: avgPrice - avgMmr,
        pctAbove: items.length ? (aboveCount / items.length) * 100 : 0
      };
    }).sort((a, b) => b[state.msSort] - a[state.msSort]);

    const top = rows.slice(0, CHART_GROUPS);
    const metricVal = (r) => r[state.msSort];
    const isMoney = state.msSort === "totalValue" || state.msSort === "avgPrice";
    const isPct = state.msSort === "pctAbove";

    setResult(`Fact_Monthly_Market_Summary (${state.msMonth || "Tất cả tháng"} · ${state.msMake || "Tất cả hãng"})`, rows.slice(0, 60), [
      { title: "Tháng bán", key: "saleMonth" },
      { title: "Hãng xe", render: (r) => `<strong>${esc(r.make)}</strong>` },
      { title: "Số GD", render: (r) => countCell(r.count) },
      { title: "Tổng giá trị", render: (r) => amountCell(r.totalValue) },
      { title: "Giá bán TB", render: (r) => C.money(r.avgPrice) },
      { title: "MMR TB", render: (r) => C.money(r.avgMmr) },
      { title: "Chênh lệch TB", render: (r) => `<span class="status ${r.avgDiff >= 0 ? "positive" : "negative"}">${r.avgDiff >= 0 ? "+" : ""}${C.money(r.avgDiff)}</span>` },
      { title: "% > MMR", render: (r) => `${r.pctAbove.toFixed(1)}%` }
    ], {
      labels: top.map((r) => r.label),
      datasets: [{
        label: state.msSort,
        data: top.map(metricVal),
        backgroundColor: "#4c6fff",
        borderRadius: 4,
        maxBarThickness: 30
      }]
    }, "bar", {
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: (ctx) => isMoney ? C.money(ctx.raw) : isPct ? `${Number(ctx.raw).toFixed(1)}%` : `${O.number.format(ctx.raw)} giao dịch`
          }
        }
      },
      scales: {
        y: {
          ticks: {
            callback: (v) => isMoney ? C.axisMoney(v) : isPct ? `${v}%` : O.number.format(v)
          }
        }
      }
    });
    window.VehicleTrendSummary?.renderInto("olapTrendSummary", filtered, "Fact_Monthly_Market_Summary");
  }

  function buildReauctionRecords() {
    const byVin = O.group(O.records.filter((r) => r.vin && String(r.vin).trim().length >= 8), (r) => String(r.vin).trim().toUpperCase());
    const result = [];
    byVin.forEach((items, vin) => {
      if (items.length < 2) return;
      const sorted = items.slice().sort((a, b) => String(a.saledate || "").localeCompare(String(b.saledate || "")));
      const first = sorted[0];
      const last = sorted[sorted.length - 1];
      const d1 = Date.parse(first.saledate);
      const d2 = Date.parse(last.saledate);
      const daysBetween = Number.isFinite(d1) && Number.isFinite(d2) ? Math.max(0, Math.round((d2 - d1) / 86400000)) : 0;
      const priceDelta = (Number(last.sellingprice) || 0) - (Number(first.sellingprice) || 0);
      const odoDelta = (Number(last.odometer) || 0) - (Number(first.odometer) || 0);
      result.push({
        vin,
        make: last.make || first.make || "Unknown",
        model: last.model || first.model || "Unknown",
        auctionCount: sorted.length,
        firstDate: String(first.saledate || "").slice(0, 10),
        lastDate: String(last.saledate || "").slice(0, 10),
        daysBetween,
        firstPrice: Number(first.sellingprice) || 0,
        lastPrice: Number(last.sellingprice) || 0,
        priceDelta,
        odoDelta,
        count: sorted.length
      });
    });
    return result;
  }

  function renderReauction() {
    const allReauctions = buildReauctionRecords();
    const filtered = allReauctions.filter((r) =>
      (!state.raMake || r.make === state.raMake) &&
      (!state.raDirection || (state.raDirection === "up" ? r.priceDelta > 0 : r.priceDelta < 0))
    );

    if (state.raMode === "byMake") {
      const grouped = Array.from(O.group(filtered, (r) => r.make), ([make, items]) => {
        const upCount = items.filter((x) => x.priceDelta > 0).length;
        return {
          make,
          vins: items.length,
          count: items.reduce((s, x) => s + x.auctionCount, 0),
          avgDays: items.reduce((s, x) => s + x.daysBetween, 0) / items.length,
          avgPriceDelta: items.reduce((s, x) => s + x.priceDelta, 0) / items.length,
          avgOdoDelta: items.reduce((s, x) => s + x.odoDelta, 0) / items.length,
          pctUp: (upCount / items.length) * 100
        };
      }).sort((a, b) => b.vins - a.vins);

      const top = grouped.slice(0, CHART_GROUPS);
      setResult(`Fact_Vehicle_Reauction · Tổng hợp theo hãng (${filtered.length} VIN đấu giá lại)`, grouped, [
        { title: "Hãng xe", render: (r) => `<strong>${esc(r.make)}</strong>` },
        { title: "Số VIN đấu giá lại", render: (r) => countCell(r.vins) },
        { title: "Tổng lượt đấu giá", render: (r) => countCell(r.count) },
        { title: "Số ngày TB giữa 2 lần", render: (r) => `${r.avgDays.toFixed(1)} ngày` },
        { title: "Biến động giá TB", render: (r) => `<span class="status ${r.avgPriceDelta >= 0 ? "positive" : "negative"}">${r.avgPriceDelta >= 0 ? "+" : ""}${C.money(r.avgPriceDelta)}</span>` },
        { title: "Chênh lệch km TB", render: (r) => `${O.number.format(Math.round(r.avgOdoDelta))} mi` },
        { title: "Tỷ lệ tăng giá", render: (r) => `${r.pctUp.toFixed(1)}%` }
      ], {
        labels: top.map((r) => r.make),
        datasets: [{
          label: "Biến động giá TB (price_delta)",
          data: top.map((r) => Math.round(r.avgPriceDelta)),
          backgroundColor: top.map((r) => (r.avgPriceDelta >= 0 ? "#16a88a" : "#e36f73")),
          borderRadius: 4,
          maxBarThickness: 30
        }]
      }, "bar", {
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: (ctx) => `${ctx.raw >= 0 ? "+" : ""}${C.money(ctx.raw)}` } } },
        scales: { y: { ticks: { callback: C.axisMoney } } }
      });
    } else {
      const sorted = filtered.slice().sort((a, b) => b.auctionCount - a.auctionCount || Math.abs(b.priceDelta) - Math.abs(a.priceDelta));
      const top = sorted.slice(0, CHART_GROUPS);
      setResult(`Fact_Vehicle_Reauction · Chi tiết VIN (${filtered.length} VIN)`, sorted.slice(0, 60), [
        { title: "VIN", render: (r) => `<code>${esc(r.vin)}</code>` },
        { title: "Xe", render: (r) => `<strong>${esc(r.make)} ${esc(r.model)}</strong>` },
        { title: "Số lần", render: (r) => countCell(r.auctionCount) },
        { title: "Ngày đầu → cuối", render: (r) => `${esc(r.firstDate)} → ${esc(r.lastDate)}` },
        { title: "Khoảng cách", render: (r) => `${r.daysBetween} ngày` },
        { title: "Giá đầu → cuối", render: (r) => `${C.money(r.firstPrice)} → ${C.money(r.lastPrice)}` },
        { title: "Chênh lệch giá", render: (r) => `<span class="status ${r.priceDelta >= 0 ? "positive" : "negative"}">${r.priceDelta >= 0 ? "+" : ""}${C.money(r.priceDelta)}</span>` },
        { title: "Chênh lệch miles", render: (r) => `${O.number.format(r.odoDelta)} mi` }
      ], {
        labels: top.map((r) => `${r.make} ${r.model} (${r.vin.slice(-5)})`),
        datasets: [{
          label: "Chênh lệch giá (price_delta)",
          data: top.map((r) => r.priceDelta),
          backgroundColor: top.map((r) => (r.priceDelta >= 0 ? "#16a88a" : "#e36f73")),
          borderRadius: 4,
          maxBarThickness: 28
        }]
      }, "bar", {
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: (ctx) => `${ctx.raw >= 0 ? "+" : ""}${C.money(ctx.raw)}` } } },
        scales: { y: { ticks: { callback: C.axisMoney } } }
      });
    }
    const matchingRows = O.records.filter((r) => (!state.raMake || r.make === state.raMake));
    window.VehicleTrendSummary?.renderInto("olapTrendSummary", matchingRows, "Fact_Vehicle_Reauction");
  }

  function buildSqlPreview() {
    if (state.tab === "rollup") {
      const groupCols = state.rollupLevel === "year" ? "d.year" : state.rollupLevel === "quarter" ? "d.year, d.quarter" : "d.year, d.quarter, d.month, d.month_name";
      return `SELECT ${groupCols},\n       SUM(f.sales_count) AS transaction_count,\n       ROUND(SUM(f.selling_price), 2) AS total_transaction_value,\n       ROUND(AVG(f.selling_price), 2) AS avg_selling_price\nFROM fact_sales f\nJOIN dim_date d ON f.date_key = d.date_key\nWHERE d.date_key != -1\nGROUP BY ${groupCols}\nORDER BY ${groupCols};`;
    }
    if (state.tab === "drilldown") {
      if (state.drillDimension === "time") {
        const where = state.drillLevel === 1 && state.drillParent ? `\nWHERE d.year = ${state.drillParent}` : state.drillLevel === 2 && state.drillParent ? `\nWHERE CONCAT(d.year, '-Q', d.quarter) = '${state.drillParent}'` : "";
        const col = state.drillLevel === 0 ? "d.year" : state.drillLevel === 1 ? "d.quarter" : "d.month, d.month_name";
        return `SELECT ${col}, SUM(f.sales_count) AS transaction_count, ROUND(SUM(f.selling_price), 2) AS total_value\nFROM fact_sales f\nJOIN dim_date d ON f.date_key = d.date_key${where}\nGROUP BY ${col}\nORDER BY ${col};`;
      }
      if (state.drillDimension === "vehicle") {
        const parts = (state.drillParent || "").split(" / ");
        const where = state.drillLevel === 1 && parts[0] ? `\nWHERE v.make = '${parts[0]}'` : state.drillLevel === 2 && parts[1] ? `\nWHERE v.make = '${parts[0]}' AND v.model = '${parts[1]}'` : "";
        const col = state.drillLevel === 0 ? "v.make" : state.drillLevel === 1 ? "v.model" : "v.trim, v.body";
        return `SELECT ${col}, SUM(f.sales_count) AS transaction_count, ROUND(AVG(f.selling_price), 2) AS avg_price\nFROM fact_sales f\nJOIN dim_vehicle v ON f.vehicle_key = v.vehicle_key${where}\nGROUP BY ${col}\nORDER BY transaction_count DESC;`;
      }
      const parts = (state.drillParent || "").split(" / ");
      const where = state.drillLevel === 1 && parts[0] ? `\nWHERE l.country = '${parts[0]}'` : state.drillLevel === 2 && parts[1] ? `\nWHERE l.country = '${parts[0]}' AND l.state = '${parts[1]}'` : "";
      const col = state.drillLevel === 0 ? "l.country" : state.drillLevel === 1 ? "l.state" : "l.location";
      return `SELECT ${col}, SUM(f.sales_count) AS transaction_count, ROUND(SUM(f.selling_price), 2) AS total_value\nFROM fact_sales f\nJOIN dim_location l ON f.location_key = l.location_key${where}\nGROUP BY ${col}\nORDER BY total_value DESC;`;
    }
    if (state.tab === "slice") {
      const colMap = { year: "sale_year", make: "make", color: "color", transmission: "transmission", state: "state", seller: "seller_name" };
      const col = colMap[state.sliceDimension] || state.sliceDimension;
      const val = state.sliceDimension === "year" ? (state.sliceValue || "2015") : `'${state.sliceValue || ""}'`;
      return `SELECT sale_year, make, model, state, COUNT(*) AS transaction_count,\n       ROUND(SUM(selling_price), 2) AS total_transaction_value\nFROM v_sales_star\nWHERE ${col} = ${val}\nGROUP BY sale_year, make, model, state\nORDER BY total_transaction_value DESC;`;
    }
    if (state.tab === "dice") {
      const f = window.VehicleDiceFilters || {};
      const conds = [];
      if (f.from) conds.push(`sale_date >= DATE '${f.from}'`);
      if (f.to) conds.push(`sale_date <= DATE '${f.to}'`);
      if (f.make) conds.push(`make = '${f.make}'`);
      if (f.body) conds.push(`body = '${f.body}'`);
      if (f.state) conds.push(`state = '${f.state}'`);
      if (f.minPrice) conds.push(`selling_price >= ${Number(f.minPrice)}`);
      if (f.maxPrice) conds.push(`selling_price <= ${Number(f.maxPrice)}`);
      if (f.minCondition) conds.push(`condition >= ${Number(f.minCondition)}`);
      const where = conds.length ? `\nWHERE ${conds.join("\n  AND ")}` : "";
      return `SELECT sale_date, make, model, body, state, condition, odometer, mmr, selling_price\nFROM v_sales_star${where}\nORDER BY selling_price DESC\nLIMIT 50;`;
    }
    if (state.tab === "pivot") {
      const agg = state.pivotMetric === "sum" ? 'F.round(F.sum("selling_price"), 2)' : state.pivotMetric === "count" ? 'F.sum("sales_count")' : 'F.round(F.avg("selling_price"), 2)';
      return `# PySpark DataFrame API\nspark.table("v_sales_star")\n    .groupBy("${state.pivotRows}")\n    .pivot("${state.pivotColumns}")\n    .agg(${agg})\n    .orderBy("${state.pivotRows}")`;
    }
    if (state.tab === "monthly_summary") {
      const conds = [];
      if (state.msMonth) conds.push(`sale_month = '${state.msMonth}'`);
      if (state.msMake) conds.push(`make = '${state.msMake}'`);
      const where = conds.length ? `\nWHERE ${conds.join(" AND ")}` : "";
      const orderCol = { totalValue: "total_transaction_value", count: "total_sales_count", pctAbove: "pct_above_mmr", avgPrice: "avg_selling_price" }[state.msSort] || "total_transaction_value";
      return `SELECT sale_month, make, total_sales_count, total_transaction_value,\n       avg_selling_price, avg_mmr, avg_price_difference, pct_above_mmr\nFROM fact_monthly_market_summary${where}\nORDER BY ${orderCol} DESC\nLIMIT 60;`;
    }
    const raConds = [];
    if (state.raMake) raConds.push(`make = '${state.raMake}'`);
    if (state.raDirection === "up") raConds.push(`price_delta > 0`);
    if (state.raDirection === "down") raConds.push(`price_delta < 0`);
    const raWhere = raConds.length ? `\nWHERE ${raConds.join(" AND ")}` : "";
    if (state.raMode === "byMake") {
      return `SELECT make, COUNT(*) AS reauctioned_vins, SUM(auction_count) AS total_auctions,\n       ROUND(AVG(days_between_auctions), 1) AS avg_days_between,\n       ROUND(AVG(price_delta), 2) AS avg_price_delta,\n       ROUND(AVG(odometer_delta), 1) AS avg_odometer_delta,\n       ROUND(SUM(CASE WHEN price_delta > 0 THEN 1 ELSE 0 END) * 100.0 / COUNT(*), 2) AS pct_price_increased\nFROM fact_vehicle_reauction${raWhere}\nGROUP BY make\nORDER BY reauctioned_vins DESC;`;
    }
    return `SELECT vin, make, model, auction_count, first_sale_date, last_sale_date,\n       days_between_auctions, first_selling_price, last_selling_price, price_delta, odometer_delta\nFROM fact_vehicle_reauction${raWhere}\nORDER BY auction_count DESC, ABS(price_delta) DESC\nLIMIT 60;`;
  }

  function render() {
    const [title, description] = labels[state.tab];
    document.getElementById("olapControls").innerHTML = controlsMarkup();
    if (state.tab !== "dice") document.getElementById("olapExplanation").innerHTML = `<strong>${title}:</strong> ${description}`;
    const sqlEl = document.getElementById("olapSqlCode");
    if (sqlEl) sqlEl.textContent = buildSqlPreview();
    if (window.lucide) lucide.createIcons();
    if (state.tab === "rollup") renderRollup();
    if (state.tab === "drilldown") renderDrill();
    if (state.tab === "slice") renderSlice();
    if (state.tab === "dice") renderDice();
    if (state.tab === "pivot") renderPivot();
    if (state.tab === "monthly_summary") renderMonthlySummary();
    if (state.tab === "reauction") renderReauction();
    bindControls();
  }
  function bindControls() {
    const onChange = (id, callback = render) => document.getElementById(id)?.addEventListener("change", callback);
    onChange("rollupLevel", () => { state.rollupLevel = document.getElementById("rollupLevel").value; render(); });
    onChange("drillDimension", () => {
      state.drillDimension = document.getElementById("drillDimension").value;
      state.drillLevel = 0;
      state.drillParent = "";
      state.drillStack = [];
      render();
    });
    onChange("sliceDimension", () => { state.sliceDimension = document.getElementById("sliceDimension").value; state.sliceValue = mostCommon(state.sliceDimension); render(); });
    onChange("sliceValue", () => { state.sliceValue = document.getElementById("sliceValue").value; render(); });
    onChange("pivotRows", () => { state.pivotRows = document.getElementById("pivotRows").value; render(); });
    onChange("pivotColumns", () => { state.pivotColumns = document.getElementById("pivotColumns").value; render(); });
    onChange("pivotMetric", () => { state.pivotMetric = document.getElementById("pivotMetric").value; render(); });
    onChange("msMonth", () => { state.msMonth = document.getElementById("msMonth").value; render(); });
    onChange("msMake", () => { state.msMake = document.getElementById("msMake").value; render(); });
    onChange("msSort", () => { state.msSort = document.getElementById("msSort").value; render(); });
    onChange("raMode", () => { state.raMode = document.getElementById("raMode").value; render(); });
    onChange("raMake", () => { state.raMake = document.getElementById("raMake").value; render(); });
    onChange("raDirection", () => { state.raDirection = document.getElementById("raDirection").value; render(); });
    document.getElementById("drillBack")?.addEventListener("click", () => {
      const previous = state.drillStack.pop();
      if (previous) { state.drillLevel = previous.level; state.drillParent = previous.parent; }
      render();
    });
    document.getElementById("applyDice")?.addEventListener("click", () => {
      const from = document.getElementById("diceFrom").value;
      const to = document.getElementById("diceTo").value;
      if (from && to && from > to) {
        window.VehicleApp?.toast("Ngày bắt đầu phải trước ngày kết thúc.");
        return;
      }
      const min = document.getElementById("diceMin").value;
      const max = document.getElementById("diceMax").value;
      if (min && max && Number(min) > Number(max)) {
        window.VehicleApp?.toast("Giá tối thiểu không thể lớn hơn giá tối đa.");
        return;
      }
      window.VehicleDiceFilters = {
        from, to, make: document.getElementById("diceMake").value, body: document.getElementById("diceBody").value,
        state: document.getElementById("diceState").value, minPrice: min, maxPrice: max,
        minCondition: document.getElementById("diceCondition").value
      };
      render();
    });
    document.getElementById("resetDice")?.addEventListener("click", () => {
      window.VehicleDiceFilters = {};
      render();
    });
  }
  function setTab(tab) {
    state.tab = tab;
    document.querySelectorAll(".olap-tab").forEach((button) => {
      const active = button.dataset.olap === tab;
      button.classList.toggle("active", active);
      button.setAttribute("aria-selected", String(active));
    });
    if (tab === "drilldown") { state.drillLevel = 0; state.drillParent = ""; state.drillStack = []; }
    render();
  }
  function init() {
    document.querySelectorAll(".olap-tab").forEach((button) => button.addEventListener("click", () => setTab(button.dataset.olap)));
    document.getElementById("copyOlapSql")?.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const code = document.getElementById("olapSqlCode")?.textContent || "";
      if (navigator.clipboard && code) {
        navigator.clipboard.writeText(code).then(() => window.VehicleApp?.toast("Đã sao chép câu lệnh truy vấn!"));
      }
    });
    setTab("rollup");
  }
  window.VehicleOlapExplorer = Object.freeze({ init, setTab, render });
})();
