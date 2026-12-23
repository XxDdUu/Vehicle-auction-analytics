/* Dynamic Trend Summary & Explanation Engine for Color & Transmission Analytics.
 * Computes all findings strictly from the currently filtered/active dataset rows.
 * Never hardcodes static trends; clearly separates Observed Facts vs. Possible Explanations.
 */
(function () {
  const O = window.VehicleOLAP;
  const C = window.VehicleCharts;

  function esc(value) {
    return String(value ?? "").replace(/[&<>"']/g, (ch) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[ch]));
  }

  function summarizeGroup(rows, keyFn) {
    const total = rows.length;
    return Array.from(O.group(rows, keyFn), ([label, items]) => ({
      label,
      count: items.length,
      pct: total ? (items.length / total) * 100 : 0,
      avgPrice: O.average(items, "sellingprice"),
      totalValue: O.sum(items, "sellingprice")
    })).sort((a, b) => b.count - a.count || b.totalValue - a.totalValue);
  }

  function computeTrendAnalysis(rows, contextLabel = "Tập dữ liệu đang chọn") {
    const total = rows.length;
    if (!total) {
      return { empty: true, contextLabel };
    }

    const byColor = summarizeGroup(rows, (r) => O.normalizeColor(r.color));
    const byTrans = summarizeGroup(rows, (r) => O.normalizeTransmission(r.transmission));
    const byPair = Array.from(
      O.group(rows, (r) => `${O.normalizeColor(r.color)}|||${O.normalizeTransmission(r.transmission)}`),
      ([key, items]) => {
        const [color, transmission] = key.split("|||");
        return {
          color,
          transmission,
          label: `${color} + ${transmission}`,
          count: items.length,
          pct: (items.length / total) * 100,
          avgPrice: O.average(items, "sellingprice"),
          totalValue: O.sum(items, "sellingprice")
        };
      }
    ).sort((a, b) => b.count - a.count || b.totalValue - a.totalValue);

    const topColor = byColor[0];
    const secondColor = byColor[1] || null;
    const topTrans = byTrans[0];
    const secondTrans = byTrans[1] || null;
    const topPair = byPair[0];
    const secondPair = byPair[1] || null;

    // Time trend strictly from Dim_Date.sale_date
    const datedRows = rows.filter((r) => typeof r.saledate === "string" && /^\d{4}-\d{2}-\d{2}/.test(r.saledate));
    let timeSummary = null;
    if (datedRows.length) {
      const byMonth = Array.from(O.group(datedRows, (r) => O.monthLabel(r)), ([period, items]) => ({
        period,
        count: items.length,
        avgPrice: O.average(items, "sellingprice")
      })).sort((a, b) => a.period.localeCompare(b.period));

      if (byMonth.length >= 2) {
        const first = byMonth[0];
        const last = byMonth[byMonth.length - 1];
        const peak = byMonth.slice().sort((a, b) => b.count - a.count)[0];
        const delta = last.count - first.count;
        const deltaPct = first.count ? (delta / first.count) * 100 : 0;
        const direction = delta > 0 ? "tăng" : delta < 0 ? "giảm" : "đi ngang";
        timeSummary = {
          periods: byMonth.length,
          first,
          last,
          peak,
          delta,
          deltaPct,
          direction,
          text: `Theo Dim_Date.sale_date (${first.period} → ${last.period}, ${byMonth.length} tháng), sản lượng ${direction} ${delta >= 0 ? "+" : ""}${O.number.format(delta)} giao dịch (${deltaPct >= 0 ? "+" : ""}${deltaPct.toFixed(1)}%), đạt đỉnh vào ${peak.period} (${O.number.format(peak.count)} xe).`
        };
      } else if (byMonth.length === 1) {
        timeSummary = {
          periods: 1,
          first: byMonth[0],
          last: byMonth[0],
          peak: byMonth[0],
          delta: 0,
          deltaPct: 0,
          direction: "ổn định",
          text: `Dữ liệu hiện chỉ ghi nhận trong 1 kỳ bán (${byMonth[0].period}) với ${O.number.format(byMonth[0].count)} giao dịch, chưa đủ chuỗi thời gian để kết luận xu hướng tăng/giảm.`
        };
      }
    }

    // Monthly Market Summary & Re-auctioned VIN check (from active rows)
    const monthlyMakeBuckets = O.group(datedRows, (r) => `${O.monthLabel(r)}|||${r.make}`).size;
    const aboveMmrCount = rows.filter((r) => Number(r.sellingprice) > Number(r.mmr)).length;
    const pctAboveMmr = total ? (aboveMmrCount / total) * 100 : 0;
    const repeatedVins = Array.from(O.group(rows.filter((r) => r.vin), (r) => r.vin))
      .filter(([, items]) => items.length >= 2);

    const colorSharesText = byColor.slice(0, 3)
      .map((c) => `${c.label} (${c.pct.toFixed(1)}%)`)
      .join(", ");
    const transSharesText = byTrans
      .map((t) => `${t.label} (${t.pct.toFixed(1)}%)`)
      .join(", ");

    // Headline Trend Summary
    const headline = `Trong ${O.number.format(total)} giao dịch (${contextLabel}), nhóm xe màu ${topPair.color} kết hợp hộp số ${topPair.transmission} chiếm tỷ trọng lớn nhất với ${O.number.format(topPair.count)} giao dịch (${topPair.pct.toFixed(1)}%), giá bán trung bình ${C.money(topPair.avgPrice)}; tỷ lệ bán cao hơn MMR đạt ${pctAboveMmr.toFixed(1)}%.`;

    // Key Findings
    const findings = [
      `Màu sắc dẫn đầu: ${topColor.label} đạt ${O.number.format(topColor.count)} giao dịch (${topColor.pct.toFixed(1)}% thị phần; giá TB ${C.money(topColor.avgPrice)}). Top 3 màu gồm: ${colorSharesText}.`,
      `Hộp số chủ đạo: ${topTrans.label} chiếm ${O.number.format(topTrans.count)} giao dịch (${topTrans.pct.toFixed(1)}% tổng số xe; giá TB ${C.money(topTrans.avgPrice)}). Phân bổ hộp số: ${transSharesText}.`,
      `Tổ hợp color + transmission cao nhất: ${topPair.color} + ${topPair.transmission} với ${O.number.format(topPair.count)} giao dịch (${topPair.pct.toFixed(1)}%).`,
      `Tổng hợp theo Fact_Monthly_Market_Summary: ${O.number.format(monthlyMakeBuckets)} nhóm (tháng × hãng); ${O.number.format(aboveMmrCount)}/${O.number.format(total)} giao dịch (${pctAboveMmr.toFixed(1)}%) chốt cao hơn giá tham chiếu MMR.`,
      repeatedVins.length
        ? `Theo dõi Fact_Vehicle_Reauction: phát hiện ${O.number.format(repeatedVins.length)} mã VIN tái đấu giá (≥ 2 lần) trong tập đang lọc.`
        : `Theo dõi Fact_Vehicle_Reauction: tập đang lọc có 0 mã VIN lặp lại (tất cả VIN đều xuất hiện 1 lần trong lát cắt này).`
    ];
    if (timeSummary) findings.push(timeSummary.text);

    // Observed Facts
    const observedFacts = [];
    if (secondColor) {
      const gapColor = topColor.count - secondColor.count;
      observedFacts.push(
        gapColor === 0
          ? `${topColor.label} đồng dẫn đầu cùng ${secondColor.label} (cùng ${O.number.format(topColor.count)} xe, ${topColor.pct.toFixed(1)}% mỗi màu).`
          : `${topColor.label} dẫn trước màu đứng thứ 2 (${secondColor.label}: ${O.number.format(secondColor.count)} xe) ${O.number.format(gapColor)} giao dịch (+${(topColor.pct - secondColor.pct).toFixed(1)} điểm %).`
      );
    }
    if (secondTrans) {
      const ratio = secondTrans.count ? (topTrans.count / secondTrans.count).toFixed(2) : "—";
      const priceDiff = topTrans.avgPrice - secondTrans.avgPrice;
      observedFacts.push(
        `Số giao dịch hộp số ${topTrans.label} cao gấp ${ratio} lần so với ${secondTrans.label} (${O.number.format(topTrans.count)} vs ${O.number.format(secondTrans.count)}), với mức chênh lệch giá bán TB ${priceDiff >= 0 ? "+" : ""}${C.money(priceDiff)}.`
      );
    }
    if (secondPair) {
      const gapPair = topPair.count - secondPair.count;
      observedFacts.push(
        gapPair === 0
          ? `Cặp ${topPair.label} đồng hạng #1 cùng ${secondPair.label} (cùng ${O.number.format(topPair.count)} giao dịch, ${topPair.pct.toFixed(1)}%).`
          : `Cặp ${topPair.label} vượt cặp xếp thứ 2 (${secondPair.label}: ${O.number.format(secondPair.count)} xe, ${secondPair.pct.toFixed(1)}%) ${O.number.format(gapPair)} giao dịch.`
      );
    }
    if (timeSummary) {
      observedFacts.push(timeSummary.text);
    }

    // Possible Explanations (strictly separated as hypotheses)
    const possibleExplanations = [
      `Giả thuyết về nguồn cung đội xe: Các đơn vị cho thuê (rental/leasing) và tổ chức tài chính thường chuẩn hóa cấu hình xe màu trung tính (${topColor.label}) và hộp số ${topTrans.label} để tối ưu tính thanh khoản khi tái đấu giá.`,
      `Giả thuyết về cầu đại lý bán lẻ: Đại lý mua buôn có xu hướng ưu tiên cấu hình phổ biến (${topPair.color} + ${topPair.transmission}) nhằm rút ngắn thời gian tồn kho khi bán lại cho người dùng cuối.`,
      `Lưu ý kiểm chứng: Dữ liệu hiện tại chưa có thông tin chi phí nhập kho, nhân khẩu học người mua hay khu vực tiêu thụ cuối, nên các giả thuyết trên chỉ mang tính diễn giải tham khảo.`
    ];

    // Business Implications
    const implications = [
      `Quản trị tồn kho & định giá: Cấu hình ${topPair.color} + ${topPair.transmission} có thanh khoản cao nhất (${topPair.pct.toFixed(1)}%), phù hợp làm nhóm tham chiếu chính khi đối sánh giá bán (selling_price) với MMR.`,
      `Phân khúc ngách: Các nhóm có tỷ trọng nhỏ hơn như ${secondTrans ? secondTrans.label : "các cấu hình phụ"} cần theo dõi chênh lệch giá so với MMR theo từng hãng thay vì áp dụng mức giá chung (lưu ý: selling_price là giá trị giao dịch, không phải lợi nhuận).`
    ];

    return {
      empty: false,
      total,
      contextLabel,
      topColor,
      topTrans,
      topPair,
      timeSummary,
      headline,
      findings,
      observedFacts,
      possibleExplanations,
      implications
    };
  }

  function renderInto(containerId, rows, contextLabel) {
    const container = document.getElementById(containerId);
    if (!container) return;

    const meta = window.VehicleDataProvider?.getSourceMeta?.() || {
      isDemo: true,
      label: "DEMO DATA · Dữ liệu minh họa"
    };
    const analysis = computeTrendAnalysis(rows, contextLabel);

    if (analysis.empty) {
      container.innerHTML = `
        <div class="panel trend-summary-card is-empty">
          <div class="trend-summary-head">
            <div>
              <span class="eyebrow">TREND SUMMARY &amp; EXPLANATION</span>
              <h2>Chưa có đủ dữ liệu để tổng hợp nhận định</h2>
            </div>
            <span class="demo-pill"><span></span> ${esc(meta.label)}</span>
          </div>
          <p class="trend-headline">Không có giao dịch nào khớp với điều kiện lọc hiện tại (${esc(contextLabel)}). Vui lòng điều chỉnh bộ lọc để hệ thống tính lại nhận định.</p>
        </div>`;
      return;
    }

    container.innerHTML = `
      <article class="panel trend-summary-card">
        <div class="trend-summary-head">
          <div>
            <span class="eyebrow">TREND SUMMARY &amp; EXPLANATION · TỰ ĐỘNG TÍNH THEO BỘ LỌC</span>
            <h2>Tóm tắt xu hướng Màu sắc &amp; Hộp số</h2>
          </div>
          <span class="demo-pill"><span></span> ${esc(meta.label)}</span>
        </div>

        <div class="trend-headline-box">
          <strong>Trend Summary:</strong> ${esc(analysis.headline)}
        </div>

        <div class="trend-evidence-grid">
          <div class="evidence-item">
            <small>Màu xe dẫn đầu</small>
            <strong>${esc(analysis.topColor.label)}</strong>
            <span>${O.number.format(analysis.topColor.count)} GD · ${analysis.topColor.pct.toFixed(1)}% · TB ${C.money(analysis.topColor.avgPrice)}</span>
          </div>
          <div class="evidence-item">
            <small>Hộp số phổ biến nhất</small>
            <strong>${esc(analysis.topTrans.label)}</strong>
            <span>${O.number.format(analysis.topTrans.count)} GD · ${analysis.topTrans.pct.toFixed(1)}% · TB ${C.money(analysis.topTrans.avgPrice)}</span>
          </div>
          <div class="evidence-item">
            <small>Tổ hợp Color + Transmission #1</small>
            <strong>${esc(analysis.topPair.label)}</strong>
            <span>${O.number.format(analysis.topPair.count)} GD · ${analysis.topPair.pct.toFixed(1)}% · TB ${C.money(analysis.topPair.avgPrice)}</span>
          </div>
          <div class="evidence-item">
            <small>Phạm vi dữ liệu đang phân tích</small>
            <strong>${O.number.format(analysis.total)} giao dịch</strong>
            <span>${esc(analysis.contextLabel)}</span>
          </div>
        </div>

        <div class="trend-sections-grid">
          <div class="trend-block">
            <h3>Key Findings (Phát hiện nổi bật)</h3>
            <ul>${analysis.findings.map((f) => `<li>${esc(f)}</li>`).join("")}</ul>
          </div>
          <div class="trend-block">
            <h3>Business Implications (Ý nghĩa thị trường)</h3>
            <ul>${analysis.implications.map((imp) => `<li>${esc(imp)}</li>`).join("")}</ul>
          </div>
          <div class="trend-block">
            <h3>Explanation — Observed Facts (Số liệu thực tế)</h3>
            <ul>${analysis.observedFacts.map((fact) => `<li>${esc(fact)}</li>`).join("")}</ul>
          </div>
          <div class="trend-block is-hypothesis">
            <h3>Explanation — Possible Explanations (Giả thuyết)</h3>
            <ul>${analysis.possibleExplanations.map((exp) => `<li>${esc(exp)}</li>`).join("")}</ul>
          </div>
        </div>
      </article>`;
  }

  window.VehicleTrendSummary = Object.freeze({
    computeTrendAnalysis,
    renderInto
  });
})();
