(function () {
  const O = window.VehicleOLAP;
  const C = window.VehicleCharts;
  const state = {
    tab: "rollup", rollupLevel: "year", drillDimension: "time", drillLevel: 0, drillParent: "", drillStack: [],
    sliceDimension: "year", sliceValue: "2015", pivotRows: "make", pivotColumns: "saleYear", pivotMetric: "sum"
  };
  const CHART_GROUPS = 15;
  const labels = {
    rollup: ["Roll-up", "Tổng hợp giao dịch từ cấp thời gian chi tiết lên năm, quý hoặc tháng."],
    drilldown: ["Drill-down", "Đi từ tổng quan xuống cấp chi tiết hơn trong hệ phân cấp thời gian, xe hoặc địa lý."],
    slice: ["Slice", "Cắt khối dữ liệu theo một giá trị duy nhất của một chiều phân tích."],
    dice: ["Dice", "Lọc đồng thời nhiều chiều để tạo một lát cắt con của khối dữ liệu."],
    pivot: ["Pivot", "Xoay chiều hàng / cột để so sánh measure giữa các nhóm."]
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
  function render() {
    const [title, description] = labels[state.tab];
    document.getElementById("olapControls").innerHTML = controlsMarkup();
    if (state.tab !== "dice") document.getElementById("olapExplanation").innerHTML = `<strong>${title}:</strong> ${description}`;
    if (window.lucide) lucide.createIcons();
    if (state.tab === "rollup") renderRollup();
    if (state.tab === "drilldown") renderDrill();
    if (state.tab === "slice") renderSlice();
    if (state.tab === "dice") renderDice();
    if (state.tab === "pivot") renderPivot();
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
    setTab("rollup");
  }
  window.VehicleOlapExplorer = Object.freeze({ init, setTab, render });
})();
