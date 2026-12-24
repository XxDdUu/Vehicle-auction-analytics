(function () {
  const O = window.VehicleOLAP;
  const palette = ["#4c6fff", "#16a88a", "#f0a33b", "#9b78e8", "#e36f73", "#39a9c5", "#6e91b8", "#e19a62", "#77b7a3", "#9d86b8"];
  const charts = new Map();
  const configs = new Map();
  const money = (value) => O.currency.format(value);
  const compact = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 1 });
  function axisMoney(value) {
    const size = Math.abs(value);
    if (size >= 1e9) return `$${compact.format(value / 1e9)} tỷ`;
    if (size >= 1e6) return `$${compact.format(value / 1e6)} tr`;
    return size >= 1e3 ? `$${compact.format(value / 1e3)}k` : `$${compact.format(value)}`;
  }

  if (window.Chart) Chart.defaults.locale = "vi-VN";

  function applyChartTheme(options) {
    const dark = document.documentElement.dataset.theme === "dark";
    const text = dark ? "#aab7ca" : "#778196";
    const grid = dark ? "#2a374b" : "#eef1f6";
    if (options.plugins?.legend?.labels) options.plugins.legend.labels.color = dark ? "#aab7ca" : "#667085";
    if (options.scales) {
      Object.values(options.scales).forEach((scale) => {
        scale.ticks = { ...scale.ticks, color: text };
        scale.grid = { ...scale.grid, color: grid };
        if (scale.title) scale.title = { ...scale.title, color: text };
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
    window.VehiclePriceLookup?.render();
    window.VehicleSellers?.render();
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

  /* Doughnut charts are unreadable with dozens of slices; keep the largest and sum the rest. */
  function topWithOther(groups, limit = 7) {
    if (groups.length <= limit + 1) return groups;
    const rest = groups.slice(limit);
    return [...groups.slice(0, limit), { label: `Khác (${rest.length} loại)`, count: rest.reduce((n, item) => n + item.count, 0) }];
  }

  function filteredOverviewRows() {
    const period = document.getElementById("overviewPeriod")?.value;
    const make = document.getElementById("overviewMake")?.value;
    return O.records.filter((row) => (!period || period === "all" || O.saleYear(row) === Number(period)) && (!make || row.make === make));
  }
  function quantileSorted(sorted, q) {
    if (!sorted.length) return 0;
    const pos = (sorted.length - 1) * q;
    const low = Math.floor(pos);
    const high = Math.ceil(pos);
    return sorted[low] + (sorted[high] - sorted[low]) * (pos - low);
  }

  let advisorInitialized = false;
  let advisorRole = "buyer";
  function escHtml(v) {
    return String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  function fillAdvisorModels() {
    const make = document.getElementById("recMake")?.value || "";
    const modelSel = document.getElementById("recModel");
    if (!modelSel) return;
    const current = modelSel.value;
    const source = make ? O.records.filter((r) => r.make === make) : O.records;
    const models = Array.from(new Set(source.map((r) => r.model).filter(Boolean))).sort((a, b) => a.localeCompare(b));
    modelSel.innerHTML = `<option value="">Tất cả dòng</option>${models.map((m) => `<option value="${escHtml(m)}">${escHtml(m)}</option>`).join("")}`;
    if (models.includes(current)) modelSel.value = current;
  }

  function initBuyerAdvisor() {
    if (advisorInitialized) return;
    const form = document.getElementById("buyerAdvisorForm");
    const makeSel = document.getElementById("recMake");
    const colorSel = document.getElementById("recColor");
    const transSel = document.getElementById("recTransmission");
    if (!form || !makeSel || !colorSel || !transSel) return;
    advisorInitialized = true;

    const makes = Array.from(new Set(O.records.map((r) => r.make).filter(Boolean))).sort((a, b) => a.localeCompare(b));
    makeSel.innerHTML = `<option value="">Tất cả hãng</option>${makes.map((m) => `<option value="${escHtml(m)}">${escHtml(m)}</option>`).join("")}`;

    const colors = Array.from(new Set(O.records.map((r) => O.normalizeColor(r.color)))).sort((a, b) => {
      if (a.startsWith("Chưa xác định")) return 1;
      if (b.startsWith("Chưa xác định")) return -1;
      return a.localeCompare(b, "vi");
    });
    colorSel.innerHTML = `<option value="">Tất cả màu</option>${colors.map((c) => `<option value="${escHtml(c)}">${escHtml(c)}</option>`).join("")}`;

    const trans = Array.from(new Set(O.records.map((r) => O.normalizeTransmission(r.transmission)))).sort((a, b) => a.localeCompare(b));
    transSel.innerHTML = `<option value="">Tất cả hộp số</option>${trans.map((t) => `<option value="${escHtml(t)}">${escHtml(t)}</option>`).join("")}`;

    fillAdvisorModels();

    document.getElementById("advisorRoleSwitch")?.addEventListener("click", (e) => {
      const btn = e.target.closest(".grain-btn[data-role]");
      if (!btn) return;
      advisorRole = btn.dataset.role || "buyer";
      document.querySelectorAll("#advisorRoleSwitch .grain-btn").forEach((b) => b.classList.toggle("active", b === btn));
      const isSeller = advisorRole === "seller";
      const title = document.getElementById("advisorTitle");
      const sub = document.getElementById("advisorSubtitle");
      const budgetLbl = document.getElementById("recBudgetLabel");
      if (title) title.textContent = isSeller ? "Gợi ý định giá & thị trường cho Người bán" : "Gợi ý xe & người bán theo nhu cầu";
      if (sub) sub.textContent = isSeller ? "Nhập thông tin xe bạn muốn bán và giá kỳ vọng để xem mức giá đề xuất, bang bán được giá và giao dịch tham khảo." : "Nhập ngân sách, hãng xe, dòng xe, màu sắc hoặc hộp số để hệ thống gợi ý lựa chọn phù hợp nhất.";
      if (budgetLbl) budgetLbl.textContent = isSeller ? "Giá kỳ vọng muốn bán (USD)" : "Ngân sách tối đa (USD)";
      renderBuyerAdvisor();
    });

    makeSel.addEventListener("change", () => { fillAdvisorModels(); renderBuyerAdvisor(); });
    ["recModel", "recColor", "recTransmission"].forEach((id) => {
      document.getElementById(id)?.addEventListener("change", renderBuyerAdvisor);
    });
    form.addEventListener("submit", (e) => { e.preventDefault(); renderBuyerAdvisor(); });
    document.getElementById("recReset")?.addEventListener("click", () => {
      document.getElementById("recBudget").value = "";
      makeSel.value = "";
      fillAdvisorModels();
      document.getElementById("recModel").value = "";
      colorSel.value = "";
      transSel.value = "";
      renderBuyerAdvisor();
    });
  }

  function renderBuyerAdvisor() {
    const out = document.getElementById("buyerAdvisorResult");
    if (!out) return;
    const budgetRaw = document.getElementById("recBudget")?.value;
    const budget = budgetRaw ? Number(budgetRaw) : null;
    const make = document.getElementById("recMake")?.value || "";
    const model = document.getElementById("recModel")?.value || "";
    const color = document.getElementById("recColor")?.value || "";
    const transmission = document.getElementById("recTransmission")?.value || "";

    const base = O.records.filter((r) =>
      Number(r.sellingprice) >= 100 &&
      (!make || r.make === make) &&
      (!model || r.model === model) &&
      (!color || O.normalizeColor(r.color) === color) &&
      (!transmission || O.normalizeTransmission(r.transmission) === transmission)
    );

    if (!base.length) {
      out.innerHTML = `<div class="advisor-empty">Không có giao dịch nào khớp hoàn toàn với tổ hợp hãng / dòng / màu sắc / hộp số đã chọn. Hãy nới bớt một tiêu chí để xem gợi ý.</div>`;
      return;
    }

    if (advisorRole === "seller") {
      renderSellerAdvisor(out, base, budget);
      return;
    }

    let matched = budget ? base.filter((r) => Number(r.sellingprice) <= budget) : base;
    let fallbackNote = "";
    if (budget && !matched.length) {
      matched = base.slice().sort((a, b) => Math.abs(a.sellingprice - budget) - Math.abs(b.sellingprice - budget)).slice(0, 50);
      fallbackNote = `<div class="advisor-note">Không có xe nào có giá ≤ ${money(budget)} cho cấu hình này; dưới đây là các xe có giá gần ngân sách nhất.</div>`;
    }

    const prices = matched.map((r) => Number(r.sellingprice)).sort((a, b) => a - b);
    const p50 = quantileSorted(prices, 0.5);
    const belowMmr = matched.filter((r) => Number(r.mmr) > 0 && Number(r.sellingprice) <= Number(r.mmr)).length;

    const topModels = Array.from(O.group(matched, (r) => `${r.make} ${r.model}`), ([name, items]) => ({
      name,
      count: items.length,
      avgPrice: O.average(items, "sellingprice"),
      avgMmr: O.average(items, "mmr")
    })).sort((a, b) => b.count - a.count).slice(0, 3);

    const V = window.VehicleValuation;
    const minSellerTx = matched.length >= 200 ? 5 : 1;
    const topSellers = V ? V.sellerRanking(matched).filter((s) => s.count >= minSellerTx).sort((a, b) => a.medianDiffPct - b.medianDiffPct || b.count - a.count).slice(0, 3) : [];

    // Rank best candidate vehicles: prefer condition >= 30, <= MMR, lower odometer, newer year
    const bestVehicles = matched.slice().sort((a, b) => {
      const diffA = a.mmr > 0 ? (a.sellingprice - a.mmr) / a.mmr : 0;
      const diffB = b.mmr > 0 ? (b.sellingprice - b.mmr) / b.mmr : 0;
      const scoreA = (Number(a.condition) || 25) - diffA * 25 - (Number(a.odometer) || 0) / 25000;
      const scoreB = (Number(b.condition) || 25) - diffB * 25 - (Number(b.odometer) || 0) / 25000;
      return scoreB - scoreA;
    }).slice(0, 6);

    out.innerHTML = `${fallbackNote}
      <div class="advisor-summary-grid">
        <div class="advisor-box">
          <small>TỔNG QUAN PHÙ HỢP</small>
          <strong>${O.number.format(matched.length)} giao dịch khớp</strong>
          <span>Giá trung vị: <b>${money(p50)}</b> · <b>${matched.length ? (belowMmr / matched.length * 100).toFixed(1) : "0.0"}%</b> xe giá ≤ MMR</span>
        </div>
        <div class="advisor-box">
          <small>DÒNG XE ĐỀ XUẤT TRONG TẦM GIÁ</small>
          <ul class="buyer-q-list">${topModels.map((m) => `<li><strong>${escHtml(m.name)}</strong> (${O.number.format(m.count)} xe · TB ${money(m.avgPrice)})</li>`).join("")}</ul>
        </div>
        <div class="advisor-box">
          <small>NGƯỜI BÁN GIÁ TỐT NHẤT</small>
          ${topSellers.length ? `<ul class="buyer-q-list">${topSellers.map((s) => `<li><strong>${escHtml(s.seller)}</strong> (${s.medianDiffPct > 0 ? "+" : ""}${s.medianDiffPct.toFixed(1)}% vs MMR · ${O.number.format(s.count)} xe)</li>`).join("")}</ul>` : `<span>Chưa đủ dữ liệu người bán</span>`}
        </div>
      </div>
      <div class="table-scroll advisor-table-wrap">
        <table>
          <thead><tr><th>Xe gợi ý</th><th>Màu · Hộp số</th><th>Miles</th><th>Tình trạng</th><th>Giá bán</th><th>So với MMR</th><th>Người bán · Bang</th></tr></thead>
          <tbody>
            ${bestVehicles.map((r) => {
              const diff = r.mmr > 0 ? ((r.sellingprice - r.mmr) / r.mmr) * 100 : 0;
              const cls = diff < 0 ? "positive" : diff > 0 ? "negative" : "neutral";
              return `<tr>
                <td><strong>${r.year} ${escHtml(r.make)} ${escHtml(r.model)}</strong><small>${escHtml(r.trim)}</small></td>
                <td>${escHtml(O.normalizeColor(r.color))} · ${escHtml(O.normalizeTransmission(r.transmission))}</td>
                <td>${O.number.format(r.odometer)} mi</td>
                <td>${r.condition}</td>
                <td><strong>${money(r.sellingprice)}</strong></td>
                <td><span class="status ${cls}">${diff >= 0 ? "+" : ""}${diff.toFixed(1)}%</span></td>
                <td>${escHtml(r.seller)} <small>${escHtml(r.state)}</small></td>
              </tr>`;
            }).join("")}
          </tbody>
        </table>
      </div>`;
  }

  function renderSellerAdvisor(out, base, askingPrice) {
    const prices = base.map((r) => Number(r.sellingprice)).sort((a, b) => a - b);
    const p50 = quantileSorted(prices, 0.5);
    const q25 = quantileSorted(prices, 0.25);
    const q75 = quantileSorted(prices, 0.75);
    const p90 = quantileSorted(prices, 0.9);
    const avgMmr = O.average(base, "mmr");
    const validMmr = base.filter((r) => Number(r.mmr) > 0);
    const aboveMmrCount = validMmr.filter((r) => Number(r.sellingprice) > Number(r.mmr)).length;
    const pctAbove = validMmr.length ? (aboveMmrCount / validMmr.length) * 100 : 0;

    let priceAdvice = `Giá đề xuất sát thị trường: <b>${money(q25)} – ${money(q75)}</b> (trung vị <b>${money(p50)}</b>).`;
    if (askingPrice) {
      const diffPct = p50 ? ((askingPrice - p50) / p50) * 100 : 0;
      const diffText = `${diffPct >= 0 ? "+" : ""}${diffPct.toFixed(1)}% so với trung vị`;
      if (askingPrice < q25) priceAdvice = `Giá kỳ vọng <b>${money(askingPrice)}</b> (${diffText}) đang <b>thấp hơn nhóm phổ biến</b> → dễ chốt nhanh nhưng có thể bán hớ.`;
      else if (askingPrice <= q75) priceAdvice = `Giá kỳ vọng <b>${money(askingPrice)}</b> (${diffText}) nằm trong <b>vùng giá hợp lý (Q1–Q3)</b> → cân bằng tốt giữa tốc độ bán và giá thu về.`;
      else if (askingPrice <= p90) priceAdvice = `Giá kỳ vọng <b>${money(askingPrice)}</b> (${diffText}) ở <b>nhóm giá cao (Q3–P90)</b> → khả thi nếu xe có tình trạng (condition) cao và odometer thấp.`;
      else priceAdvice = `Giá kỳ vọng <b>${money(askingPrice)}</b> (${diffText}) <b>vượt P90 (${money(p90)})</b> → khó khớp lệnh trên sàn đấu giá, nên cân nhắc đặt giá sàn thấp hơn.`;
    }

    const minStateCount = base.length >= 100 ? 5 : 1;
    const topStates = Array.from(O.group(base, (r) => r.state || "Unknown"), ([state, items]) => {
      const mmrItems = items.filter((x) => Number(x.mmr) > 0);
      const avgDiffPct = mmrItems.length ? mmrItems.reduce((s, x) => s + ((x.sellingprice - x.mmr) / x.mmr) * 100, 0) / mmrItems.length : 0;
      return { state, count: items.length, avgPrice: O.average(items, "sellingprice"), avgDiffPct };
    }).filter((s) => s.count >= minStateCount).sort((a, b) => b.avgDiffPct - a.avgDiffPct || b.avgPrice - a.avgPrice).slice(0, 3);

    const topMonths = Array.from(O.group(base.filter((r) => /^\d{4}-\d{2}/.test(r.saledate || "")), (r) => O.monthLabel(r)), ([m, items]) => ({
      m, count: items.length, avgPrice: O.average(items, "sellingprice")
    })).sort((a, b) => b.avgPrice - a.avgPrice).slice(0, 3);

    const topComparableSales = base.slice().sort((a, b) => {
      const diffA = a.mmr > 0 ? (a.sellingprice - a.mmr) / a.mmr : 0;
      const diffB = b.mmr > 0 ? (b.sellingprice - b.mmr) / b.mmr : 0;
      return diffB - diffA || b.sellingprice - a.sellingprice;
    }).slice(0, 6);

    out.innerHTML = `
      <div class="advisor-summary-grid">
        <div class="advisor-box">
          <small>ĐỊNH GIÁ ĐỀ XUẤT (${O.number.format(base.length)} XE TƯƠNG ĐỒNG)</small>
          <strong>Trung vị ${money(p50)} · MMR TB ${money(avgMmr)}</strong>
          <span>${priceAdvice} Tỷ lệ bán &gt; MMR: <b>${pctAbove.toFixed(1)}%</b>.</span>
        </div>
        <div class="advisor-box">
          <small>BANG / KHU VỰC BÁN ĐƯỢC GIÁ TỐT NHẤT</small>
          ${topStates.length ? `<ul class="buyer-q-list">${topStates.map((s) => `<li><strong>${escHtml(s.state)}</strong>: TB ${money(s.avgPrice)} (${s.avgDiffPct >= 0 ? "+" : ""}${s.avgDiffPct.toFixed(1)}% vs MMR · ${O.number.format(s.count)} xe)</li>`).join("")}</ul>` : `<span>Chưa đủ dữ liệu khu vực</span>`}
        </div>
        <div class="advisor-box">
          <small>THỜI ĐIỂM GIÁ BÁN TB CAO NHẤT</small>
          ${topMonths.length ? `<ul class="buyer-q-list">${topMonths.map((t) => `<li><strong>${escHtml(t.m)}</strong>: TB ${money(t.avgPrice)} (${O.number.format(t.count)} giao dịch)</li>`).join("")}</ul>` : `<span>Chưa đủ dữ liệu ngày bán</span>`}
        </div>
      </div>
      <div class="table-scroll advisor-table-wrap">
        <table>
          <thead><tr><th>Giao dịch bán giá tốt tham khảo</th><th>Màu · Hộp số</th><th>Miles</th><th>Tình trạng</th><th>Giá bán</th><th>Chênh vs MMR</th><th>Bang · Ngày bán</th></tr></thead>
          <tbody>
            ${topComparableSales.map((r) => {
              const diff = r.mmr > 0 ? ((r.sellingprice - r.mmr) / r.mmr) * 100 : 0;
              const cls = diff > 0 ? "positive" : diff < 0 ? "negative" : "neutral";
              return `<tr>
                <td><strong>${r.year} ${escHtml(r.make)} ${escHtml(r.model)}</strong><small>${escHtml(r.trim)}</small></td>
                <td>${escHtml(O.normalizeColor(r.color))} · ${escHtml(O.normalizeTransmission(r.transmission))}</td>
                <td>${O.number.format(r.odometer)} mi</td>
                <td>${r.condition}</td>
                <td><strong>${money(r.sellingprice)}</strong></td>
                <td><span class="status ${cls}">${diff >= 0 ? "+" : ""}${diff.toFixed(1)}%</span></td>
                <td>${escHtml(r.state)} <small>${escHtml(r.saledate)}</small></td>
              </tr>`;
            }).join("")}
          </tbody>
        </table>
      </div>`;
  }

  function renderOverview() {
    initBuyerAdvisor();
    renderBuyerAdvisor();
    const rows = filteredOverviewRows();
    const count = rows.length;
    const above = rows.filter((row) => row.sellingprice > row.mmr).length;
    document.getElementById("metricTransactions").textContent = O.number.format(count);
    const totalValue = O.sum(rows, "sellingprice");
    const valueCard = document.getElementById("metricValue");
    valueCard.textContent = totalValue >= 1e9 ? `${new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 3 }).format(totalValue / 1e9)} tỷ US$` : money(totalValue);
    valueCard.title = money(totalValue);
    document.getElementById("metricAverage").textContent = money(O.average(rows, "sellingprice"));
    document.getElementById("metricMMR").textContent = money(O.average(rows, "mmr"));
    document.getElementById("metricAboveMMR").textContent = `${count ? (above / count * 100).toFixed(1) : "0.0"}%`;
    document.getElementById("metricAboveCount").textContent = `${O.number.format(above)} giao dịch cao hơn MMR`;

    const trend = Array.from(O.group(rows, O.monthLabel), ([label, items]) => ({ label, total: O.sum(items, "sellingprice") })).sort((a, b) => a.label.localeCompare(b.label));
    chart("overviewTrend", "line", {
      labels: trend.map((item) => item.label),
      datasets: [{ label: "Giá trị giao dịch", data: trend.map((item) => item.total), borderColor: "#4c6fff", backgroundColor: "rgba(76,111,255,.10)", fill: true, tension: .35, pointRadius: 2, pointHoverRadius: 5, borderWidth: 2 }]
    }, { plugins: { tooltip: moneyTooltip() }, scales: { y: { ticks: { callback: axisMoney } } } });

    const makes = Array.from(O.group(rows, (row) => row.make), ([label, items]) => ({ label, total: O.sum(items, "sellingprice") })).sort((a, b) => b.total - a.total).slice(0, 10);
    chart("overviewMakes", "bar", baseDatasets(makes.map((item) => item.label), makes.map((item) => item.total), "Tổng sellingprice"), {
      indexAxis: "y", plugins: { legend: { display: false }, tooltip: moneyTooltip() },
      scales: { x: { ticks: { callback: axisMoney } }, y: { grid: { display: false }, ticks: { autoSkip: false } } }
    });
    const bodies = Array.from(O.group(rows, (row) => row.body), ([label, items]) => ({ label, count: items.length })).sort((a, b) => b.count - a.count);
    const shownBodies = topWithOther(bodies);
    chart("overviewBody", "doughnut", { labels: shownBodies.map((item) => item.label), datasets: [{ data: shownBodies.map((item) => item.count), backgroundColor: palette, borderColor: "#fff", borderWidth: 3, hoverOffset: 4 }] }, { cutout: "68%" });
    const recent = rows.slice().sort((a, b) => (a.saledate < b.saledate ? 1 : a.saledate > b.saledate ? -1 : b.id - a.id)).slice(0, 7);
    document.getElementById("recentRows").innerHTML = recent.length ? recent.map((row) => {
      const difference = row.sellingprice - row.mmr;
      const cls = difference > 0 ? "positive" : difference < 0 ? "negative" : "neutral";
      const text = difference > 0 ? "Trên MMR" : difference < 0 ? "Dưới MMR" : "Bằng MMR";
      return `<tr><td>${row.saledate}</td><td><strong>${row.year} ${row.make} ${row.model}</strong><small>${row.trim}</small></td><td>${row.body}</td><td>${row.state}</td><td>${money(row.mmr)}</td><td><strong>${money(row.sellingprice)}</strong></td><td><span class="status ${cls}">${text}</span></td></tr>`;
    }).join("") : `<tr><td colspan="7" class="empty-row">Không có giao dịch phù hợp.</td></tr>`;
  }

  window.VehicleCharts = Object.freeze({ chart, getConfig, palette, money, axisMoney, topWithOther, merge, setTheme });
  window.VehicleDashboard = Object.freeze({ renderOverview, filteredOverviewRows });
})();
