/* "So sánh người bán" page: ranks sellers by how their prices compare with MMR. */
(function () {
  const O = window.VehicleOLAP;
  const C = window.VehicleCharts;
  const V = window.VehicleValuation;
  const $ = (id) => document.getElementById(id);
  const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
  const pct = (value) => `${value > 0 ? "+" : ""}${value.toFixed(1).replace(".", ",")}%`;
  const pageSize = 15;
  let ranking = null;
  let page = 0;
  let selected = "";

  const sorters = {
    cheap: (a, b) => a.medianDiffPct - b.medianDiffPct,
    high: (a, b) => b.medianDiffPct - a.medianDiffPct,
    count: (a, b) => b.count - a.count,
    total: (a, b) => b.total - a.total
  };

  function currentRows() {
    const minimum = Number($("sellerMin").value);
    const search = $("sellerSearch").value.trim().toLowerCase();
    return ranking
      .filter((item) => item.count >= minimum && (!search || item.seller.toLowerCase().includes(search)))
      .sort((a, b) => sorters[$("sellerSort").value](a, b) || b.count - a.count);
  }

  function render() {
    ranking = ranking || V.sellerRanking(O.records);
    const rows = currentRows();
    const pages = Math.max(1, Math.ceil(rows.length / pageSize));
    page = Math.min(page, pages - 1);
    const shown = rows.slice(page * pageSize, (page + 1) * pageSize);

    $("sellerRows").innerHTML = shown.length ? shown.map((item, i) => {
      const cls = item.medianDiffPct < 0 ? "negative" : item.medianDiffPct > 0 ? "positive" : "neutral";
      return `<tr class="drill-row${item.seller === selected ? " selected-row" : ""}" data-seller="${esc(item.seller)}" tabindex="0">
        <td>${page * pageSize + i + 1}</td><td><strong>${esc(item.seller)}</strong></td><td>${O.number.format(item.count)}</td>
        <td><span class="status ${cls}">${pct(item.medianDiffPct)}</span></td><td>${(item.belowMmr * 100).toFixed(0)}%</td>
        <td>${item.medianYear}</td><td>${O.number.format(Math.round(item.medianOdometer))}</td><td>${C.money(item.total)}</td></tr>`;
    }).join("") : `<tr><td colspan="8" class="empty-row">Không có người bán phù hợp.</td></tr>`;
    $("sellerPageInfo").textContent = `Trang ${page + 1} / ${pages} · ${O.number.format(rows.length)} người bán`;
    $("sellerPrev").disabled = page <= 0;
    $("sellerNext").disabled = page >= pages - 1;

    const top = rows.slice(0, 10);
    const short = (name) => (name.length > 26 ? `${name.slice(0, 25)}…` : name);
    C.chart("sellerChart", "bar", {
      labels: top.map((item) => short(item.seller)),
      datasets: [{ label: "Chênh lệch trung vị so với MMR", data: top.map((item) => item.medianDiffPct), backgroundColor: top.map((item) => (item.medianDiffPct < 0 ? "#e36f73" : "#16a88a")), borderRadius: 4, maxBarThickness: 22 }]
    }, {
      indexAxis: "y",
      plugins: { legend: { display: false }, tooltip: { callbacks: { title: (items) => top[items[0].dataIndex].seller, label: (ctx) => `${pct(ctx.raw)} so với MMR`, afterLabel: (ctx) => `${O.number.format(top[ctx.dataIndex].count)} giao dịch` } } },
      scales: { x: { ticks: { callback: (v) => `${v}%` } }, y: { grid: { display: false }, ticks: { autoSkip: false } } }
    });
    renderDetail();
  }

  function renderDetail() {
    const item = ranking.find((entry) => entry.seller === selected);
    if (!item) {
      $("sellerDetail").innerHTML = `<p class="muted-label">Chọn một người bán trong bảng để xem họ thường bán xe gì.</p>`;
      return;
    }
    const models = Array.from(O.group(item.rows, (row) => `${row.make} ${row.model}`), ([label, rows]) => ({ label, count: rows.length, average: O.average(rows, "sellingprice") }))
      .sort((a, b) => b.count - a.count).slice(0, 5);
    $("sellerDetail").innerHTML = `<h3>${esc(item.seller)}</h3>
      <table><thead><tr><th>Dòng xe bán nhiều</th><th>Số xe</th><th>Giá TB</th></tr></thead><tbody>
      ${models.map((m) => `<tr><td><strong>${esc(m.label)}</strong></td><td>${O.number.format(m.count)}</td><td>${C.money(m.average)}</td></tr>`).join("")}</tbody></table>`;
  }

  function choose(event) {
    if (event.type === "keydown" && event.key !== "Enter") return;
    const row = event.target.closest("tr[data-seller]");
    if (!row) return;
    selected = row.dataset.seller;
    document.querySelectorAll("#sellerRows tr").forEach((tr) => tr.classList.toggle("selected-row", tr === row));
    renderDetail();
  }

  function init() {
    const restart = () => { page = 0; render(); };
    $("sellerMin").addEventListener("change", restart);
    $("sellerSort").addEventListener("change", restart);
    $("sellerSearch").addEventListener("input", restart);
    $("sellerPrev").addEventListener("click", () => { page -= 1; render(); });
    $("sellerNext").addEventListener("click", () => { page += 1; render(); });
    $("sellerRows").addEventListener("click", choose);
    $("sellerRows").addEventListener("keydown", choose);
  }
  window.VehicleSellers = Object.freeze({ init, render });
})();
