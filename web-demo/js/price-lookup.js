/* "Tra cứu giá xe" page: price estimate plus a buy / don't-buy check on the asking price. */
(function () {
  const O = window.VehicleOLAP;
  const C = window.VehicleCharts;
  const V = window.VehicleValuation;
  const $ = (id) => document.getElementById(id);
  const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
  const pct = (value, digits = 1) => `${value > 0 ? "+" : ""}${value.toFixed(digits).replace(".", ",")}%`;
  const share = (value) => `${(value * 100).toFixed(1).replace(".", ",")}%`;
  let index = null;
  let last = null;

  const levels = {
    trim: "cùng hãng, dòng, phiên bản và năm sản xuất",
    year: "cùng hãng, dòng và năm sản xuất",
    nearYear: "cùng hãng, dòng; năm sản xuất lệch tối đa 1 năm"
  };
  const verdicts = {
    suspicious: ["Rẻ bất thường", "is-warning", "Giá thấp hơn hẳn các xe tương tự. Hãy kiểm tra kỹ lịch sử tai nạn, giấy tờ và tình trạng máy trước khi mua."],
    cheap: ["Rẻ hơn thị trường", "is-good", "Giá thấp hơn phần lớn xe tương tự. Đáng cân nhắc nếu xe đạt yêu cầu khi kiểm tra thực tế."],
    fair: ["Giá hợp lý", "is-good", "Giá nằm trong khoảng giữa của các xe tương tự đã bán."],
    slightlyExpensive: ["Hơi cao", "is-warning", "Giá cao hơn phần lớn xe tương tự. Nên thương lượng thêm."],
    expensive: ["Đắt", "is-bad", "Giá vượt khoảng thường gặp của các xe tương tự. Chỉ nên mua nếu xe có điểm khác biệt rõ ràng."]
  };

  const unique = (rows, field) => Array.from(new Set(rows.map((row) => row[field]).filter((v) => v != null)));
  function fill(id, values, placeholder, selected = "") {
    $(id).innerHTML = `<option value="">${placeholder}</option>${values.map((v) => `<option value="${esc(v)}">${esc(v)}</option>`).join("")}`;
    $(id).disabled = !values.length;
    if (values.map(String).includes(String(selected))) $(id).value = selected;
  }
  const byText = (a, b) => String(a).localeCompare(String(b), "vi", { numeric: true });
  const rowsFor = (...fields) => O.records.filter((row) => fields.every(([field, value]) => String(row[field]) === String(value)));

  /* Each choice narrows the next list, so only combinations that exist can be picked. */
  function refreshModels() {
    const make = $("priceMake").value;
    fill("priceModel", make ? unique(rowsFor(["make", make]), "model").sort(byText) : [], "Chọn dòng xe");
    refreshYears();
  }
  function refreshYears() {
    const [make, model] = [$("priceMake").value, $("priceModel").value];
    const current = $("priceYear").value;
    fill("priceYear", model ? unique(rowsFor(["make", make], ["model", model]), "year").sort((a, b) => b - a) : [], "Chọn năm", current);
    refreshTrims();
  }
  function refreshTrims() {
    const [make, model, year] = [$("priceMake").value, $("priceModel").value, $("priceYear").value];
    const current = $("priceTrim").value;
    fill("priceTrim", year ? unique(rowsFor(["make", make], ["model", model], ["year", year]), "trim").sort(byText) : [], "Không rõ / bất kỳ", current);
  }

  function readQuery() {
    const query = {
      make: $("priceMake").value, model: $("priceModel").value, year: Number($("priceYear").value),
      trim: $("priceTrim").value, odometer: Number($("priceOdometer").value)
    };
    if (!query.make || !query.model || !query.year) return { error: "Hãy chọn hãng, dòng xe và năm sản xuất." };
    if ($("priceOdometer").value === "" || !(query.odometer >= 0)) return { error: "Hãy nhập số miles đã đi (từ 0 trở lên)." };
    const asking = $("priceAsking").value;
    if (asking !== "" && !(Number(asking) > 0)) return { error: "Giá đang chào phải lớn hơn 0." };
    return { query, asking: asking === "" ? null : Number(asking) };
  }

  function submit(event) {
    event?.preventDefault();
    const { error, query, asking } = readQuery();
    $("priceError").textContent = error || "";
    if (error) return;
    index = index || V.createIndex(O.records);
    last = { query, asking, result: V.estimate(index, query) };
    render();
  }

  function render() {
    if (!last) return;
    const { query, asking, result } = last;
    $("priceIntro").classList.add("hidden");
    $("priceResult").classList.toggle("hidden", !result);
    $("priceNoData").classList.toggle("hidden", Boolean(result));
    if (!result) return;

    const car = `${query.year} ${query.make} ${query.model}${query.trim ? ` ${query.trim}` : ""}`;
    const notes = [`Dựa trên ${result.comparables.length} xe có số miles gần nhất trong ${O.number.format(result.groupRows.length)} xe ${levels[result.level]}.`];
    if (query.trim && result.level !== "trim") notes.push(`Phiên bản ${query.trim} có dưới ${V.MIN_GROUP} giao dịch nên đã mở rộng nhóm so sánh.`);
    if (result.odometerOutOfRange) notes.push("Số miles bạn nhập nằm ngoài phạm vi các xe đã bán, nên ước tính kém tin cậy.");
    $("priceEstimate").innerHTML = `
      <small>${esc(car)} · ${O.number.format(query.odometer)} miles</small>
      <strong class="price-value">${C.money(result.price)}</strong>
      <span>Khoảng thường gặp: <b>${C.money(result.low)} – ${C.money(result.high)}</b></span>
      <p>${notes.map(esc).join(" ")}</p>`;

    const box = $("priceVerdict");
    if (asking == null) {
      box.className = "panel verdict-card";
      box.innerHTML = `<small>CÓ NÊN MUA KHÔNG?</small><strong>Chưa có giá chào</strong><p>Nhập "Giá đang chào" để so với các xe tương tự đã bán.</p>`;
    } else {
      const check = V.judge(result, asking);
      const [title, cls, advice] = verdicts[check.verdict];
      box.className = `panel verdict-card ${cls}`;
      box.innerHTML = `<small>GIÁ CHÀO ${C.money(asking)}</small><strong>${title}</strong>
        <span>${pct(check.differencePct)} so với giá ước tính (${check.difference > 0 ? "+" : ""}${C.money(check.difference)}) · cao hơn ${check.cheaper}/${check.total} xe tương tự</span><p>${advice}</p>`;
    }
    renderChart(query, asking, result);
    $("priceComparables").innerHTML = result.comparables.map((row) => `<tr>
      <td>${esc(row.saledate)}</td><td><strong>${row.year} ${esc(row.make)} ${esc(row.model)}</strong><small>${esc(row.trim)}</small></td>
      <td>${O.number.format(row.odometer)}</td><td>${O.number.format(row.condition)}</td><td>${esc(row.color)}</td><td>${esc(row.state)}</td>
      <td>${C.money(row.mmr)}</td><td><strong>${C.money(row.sellingprice)}</strong></td></tr>`).join("");
  }

  function renderChart(query, asking, result) {
    const used = new Set(result.comparables);
    const others = result.groupRows.filter((row) => !used.has(row));
    const step = Math.ceil(others.length / 1500) || 1;
    const point = (row) => ({ x: row.odometer, y: row.sellingprice });
    const datasets = [
      { label: "Giá ước tính", data: [{ x: query.odometer, y: result.price }], backgroundColor: "#16a88a", pointStyle: "rectRot", pointRadius: 9, pointHoverRadius: 11 },
      { label: "Xe dùng để so sánh", data: result.comparables.map(point), backgroundColor: "#4c6fff", pointRadius: 4 },
      { label: "Xe khác cùng nhóm", data: others.filter((_, i) => i % step === 0).map(point), backgroundColor: "#9aa5b766", pointRadius: 2.5 }
    ];
    if (asking != null) datasets.unshift({ label: "Giá đang chào", data: [{ x: query.odometer, y: asking }], backgroundColor: "#e36f73", pointStyle: "triangle", pointRadius: 9, pointHoverRadius: 11 });
    C.chart("priceChart", "scatter", { datasets }, {
      plugins: {
        legend: { display: true, position: "bottom" },
        tooltip: { callbacks: { label: (ctx) => `${ctx.dataset.label}: ${O.number.format(ctx.parsed.x)} miles · ${C.money(ctx.parsed.y)}` } }
      },
      scales: {
        x: { title: { display: true, text: "Số miles đã đi" }, ticks: { callback: (v) => `${O.number.format(v / 1000)}k` } },
        y: { title: { display: true, text: "Giá bán (USD)" }, ticks: { callback: C.axisMoney } }
      }
    });
  }

  function runBacktest() {
    const button = $("runBacktest");
    button.disabled = true;
    $("backtestResult").innerHTML = `<p class="muted-label">Đang kiểm định…</p>`;
    // Let the browser paint the message before the calculation blocks the page.
    setTimeout(() => {
      index = index || V.createIndex(O.records);
      const r = V.backtest(O.records, index);
      $("backtestResult").innerHTML = `
        <div class="table-scroll"><table><thead><tr><th>Cách định giá</th><th>Sai lệch điển hình (trung vị)</th><th>Lệch ≤ 10%</th><th>Lệch ≤ 20%</th></tr></thead><tbody>
          <tr><td><strong>Tra cứu giá xe</strong></td><td>${share(r.medianError)}</td><td>${share(r.within10)}</td><td>${share(r.within20)}</td></tr>
          <tr><td>Giá tham khảo MMR (cùng các xe đó)</td><td>${share(r.mmrMedianError)}</td><td>${share(r.mmrWithin10)}</td><td>${share(r.mmrWithin20)}</td></tr>
        </tbody></table></div>
        <p class="backtest-note">Đã thử định giá lại ${O.number.format(r.tested)} xe đã bán, coi như chưa biết giá của xe đó. Ước tính được ${share(r.coverage)} số xe; giá thật nằm trong "khoảng thường gặp" ở ${share(r.inRange)} trường hợp.</p>`;
      button.disabled = false;
    }, 30);
  }

  function loadExample() {
    $("priceMake").value = "Ford"; refreshModels();
    $("priceModel").value = "Fusion"; refreshYears();
    $("priceYear").value = "2012"; refreshTrims();
    $("priceTrim").value = "SE";
    $("priceOdometer").value = "45000";
    $("priceAsking").value = "12000";
    submit();
  }

  function init() {
    fill("priceMake", unique(O.records, "make").sort(byText), "Chọn hãng xe");
    refreshModels();
    $("priceMake").addEventListener("change", refreshModels);
    $("priceModel").addEventListener("change", refreshYears);
    $("priceYear").addEventListener("change", refreshTrims);
    $("priceForm").addEventListener("submit", submit);
    $("priceExample").addEventListener("click", loadExample);
    $("runBacktest").addEventListener("click", runBacktest);
  }
  window.VehiclePriceLookup = Object.freeze({ init, render });
})();
