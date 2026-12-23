(function () {
  const definitions = {
    Fact_Sales: {
      kind: "fact",
      type: "FACT TABLE",
      role: "Bảng sự kiện trung tâm của Star Schema. Lưu trữ toàn bộ giao dịch đấu giá xe ở độ hạt nguyên tử, kết nối tới 4 bảng Dimension và chứa các độ đo định lượng.",
      grain: "Một dòng = một giao dịch đấu giá xe đã hoàn tất tại một địa điểm vào một ngày cụ thể.",
      primaryKey: "sales_key (BIGINT)",
      foreignKeys: [
        { fk: "date_key", target: "Dim_Date", pk: "date_key", cardinality: "N:1" },
        { fk: "vehicle_key", target: "Dim_Vehicle", pk: "vehicle_key", cardinality: "N:1" },
        { fk: "seller_key", target: "Dim_Seller", pk: "seller_key", cardinality: "N:1" },
        { fk: "location_key", target: "Dim_Location", pk: "location_key", cardinality: "N:1" }
      ],
      measures: ["selling_price", "mmr", "price_difference", "price_difference_pct", "sales_count"],
      relationshipSummary: "Liên kết 1:N từ Dim_Date, Dim_Vehicle, Dim_Seller, Dim_Location tới Fact_Sales (dùng Sentinel -1 để không mất giao dịch khi join).",
      schemaNote: "Schema thực tế trong src/fact_sales.py gồm đủ 13 cột chuẩn bên dưới, đồng thời mang theo 9 cờ kiểm soát chất lượng (dq_missing_price, dq_missing_mmr, dq_negative_price, dq_negative_mmr, dq_negative_odometer, dq_invalid_year, dq_condition_outlier, dq_invalid_vin, dq_missing_make_model) từ Silver Layer.",
      columns: [
        { name: "sales_key", type: "BIGINT", role: "PK", desc: "Khóa chính thay thế (Surrogate Key) sinh bằng monotonically_increasing_id()." },
        { name: "source_id", type: "BIGINT", role: "Degenerate", desc: "Mã ID bản ghi gốc từ sell_car1.csv phục vụ truy vết nguồn gốc." },
        { name: "date_key", type: "INT", role: "FK", desc: "Khóa ngoại tham chiếu Dim_Date.date_key (định dạng YYYYMMDD hoặc -1)." },
        { name: "vehicle_key", type: "INT", role: "FK", desc: "Khóa ngoại tham chiếu Dim_Vehicle.vehicle_key." },
        { name: "seller_key", type: "INT", role: "FK", desc: "Khóa ngoại tham chiếu Dim_Seller.seller_key." },
        { name: "location_key", type: "INT", role: "FK", desc: "Khóa ngoại tham chiếu Dim_Location.location_key." },
        { name: "condition", type: "DOUBLE", role: "Metric", desc: "Điểm tình trạng xe (thang chuẩn 1–49; 2 outlier được gắn cờ dq_condition_outlier)." },
        { name: "odometer", type: "DOUBLE", role: "Metric", desc: "Số đo công-tơ-mét quãng đường xe đã đi." },
        { name: "mmr", type: "DOUBLE", role: "Measure", desc: "Giá thị trường tham khảo Manheim Market Report (USD)." },
        { name: "selling_price", type: "DOUBLE", role: "Measure", desc: "Giá bán gõ búa thực tế (USD); SUM là tổng giá trị giao dịch, không phải lợi nhuận." },
        { name: "price_difference", type: "DOUBLE", role: "Measure", desc: "selling_price - mmr (độ lệch tuyệt đối so với giá tham khảo thị trường)." },
        { name: "price_difference_pct", type: "DOUBLE", role: "Measure", desc: "((selling_price - mmr) / mmr) * 100 (tính khi mmr > 0, ngược lại NULL)." },
        { name: "sales_count", type: "INT", role: "Measure", desc: "Hằng số 1 trên mỗi giao dịch; SUM(sales_count) đếm số giao dịch." }
      ]
    },
    Dim_Vehicle: {
      kind: "dim",
      type: "DIMENSION TABLE",
      role: "Mô tả tổ hợp thuộc tính kỹ thuật của xe để phân tích thị hiếu theo hãng, dòng, phiên bản, kiểu dáng, hộp số và màu sắc.",
      grain: "Một dòng = một tổ hợp thuộc tính xe duy nhất (VIN được giữ ở Silver Layer, không đưa vào Dim_Vehicle).",
      primaryKey: "vehicle_key (INT)",
      foreignKeys: [],
      measures: [],
      relationshipSummary: "Dim_Vehicle.vehicle_key (PK) → Fact_Sales.vehicle_key (FK) với quan hệ 1:N.",
      relations: [{ from: "vehicle_key", target: "Fact_Sales", to: "vehicle_key", cardinality: "1:N" }],
      schemaNote: "Lưu ý kiểu thực tế trong Gold Parquet: manufacture_year có kiểu STRING (còn bản ghi Sentinel -1 là NULL).",
      columns: [
        { name: "vehicle_key", type: "INT", role: "PK", desc: "Surrogate Key định danh tổ hợp xe (bao gồm sentinel -1 = Unknown)." },
        { name: "make", type: "STRING", role: "Attr", desc: "Hãng sản xuất xe (chuẩn hóa Title-case)." },
        { name: "model", type: "STRING", role: "Attr", desc: "Dòng xe cụ thể." },
        { name: "trim", type: "STRING", role: "Attr", desc: "Phiên bản / cấp trang bị." },
        { name: "body", type: "STRING", role: "Attr", desc: "Kiểu dáng thân vỏ xe (Sedan, Suv, Minivan...)." },
        { name: "transmission", type: "STRING", role: "Attr", desc: "Loại hộp số (automatic / manual)." },
        { name: "manufacture_year", type: "STRING", role: "Attr", desc: "Năm sản xuất xe (đổi tên từ year ở Silver)." },
        { name: "color", type: "STRING", role: "Attr", desc: "Màu sơn ngoại thất." },
        { name: "interior", type: "STRING", role: "Attr", desc: "Màu nội thất." }
      ]
    },
    Dim_Date: {
      kind: "dim",
      type: "DIMENSION TABLE",
      role: "Quản lý trục thời gian bán (sale_date) phục vụ Roll-up và Drill-down theo ngày, tháng, quý và năm.",
      grain: "Một dòng = một ngày giao dịch duy nhất (+ bản ghi Sentinel -1).",
      primaryKey: "date_key (INT)",
      foreignKeys: [],
      measures: [],
      relationshipSummary: "Dim_Date.date_key (PK) → Fact_Sales.date_key (FK) với quan hệ 1:N.",
      relations: [{ from: "date_key", target: "Fact_Sales", to: "date_key", cardinality: "1:N" }],
      columns: [
        { name: "date_key", type: "INT", role: "PK", desc: "Surrogate Key thông minh dạng YYYYMMDD (hoặc -1 cho Unknown)." },
        { name: "sale_date", type: "DATE", role: "Attr", desc: "Ngày diễn ra giao dịch đấu giá." },
        { name: "day", type: "INT", role: "Attr", desc: "Ngày trong tháng (1–31)." },
        { name: "month", type: "INT", role: "Attr", desc: "Tháng trong năm (1–12)." },
        { name: "month_name", type: "STRING", role: "Attr", desc: "Tên tháng đầy đủ bằng tiếng Anh." },
        { name: "quarter", type: "INT", role: "Attr", desc: "Quý trong năm (1–4)." },
        { name: "year", type: "INT", role: "Attr", desc: "Năm diễn ra giao dịch." }
      ]
    },
    Dim_Seller: {
      kind: "dim",
      type: "DIMENSION TABLE",
      role: "Lưu danh mục người bán / tổ chức ký gửi (ngân hàng, hãng cho thuê xe, đại lý) để đánh giá hiệu suất nguồn cung.",
      grain: "Một dòng = một người bán duy nhất (+ bản ghi Sentinel -1).",
      primaryKey: "seller_key (INT)",
      foreignKeys: [],
      measures: [],
      relationshipSummary: "Dim_Seller.seller_key (PK) → Fact_Sales.seller_key (FK) với quan hệ 1:N.",
      relations: [{ from: "seller_key", target: "Fact_Sales", to: "seller_key", cardinality: "1:N" }],
      columns: [
        { name: "seller_key", type: "INT", role: "PK", desc: "Surrogate Key định danh người bán (-1 = Unknown)." },
        { name: "seller_name", type: "STRING", role: "Attr", desc: "Tên người bán / đơn vị consignor đã chuẩn hóa." }
      ]
    },
    Dim_Location: {
      kind: "dim",
      type: "DIMENSION TABLE",
      role: "Phân cấp địa điểm tổ chức đấu giá theo Quốc gia → Bang/khu vực → Thành phố.",
      grain: "Một dòng = một tổ hợp (state, location, country) duy nhất (+ Sentinel -1).",
      primaryKey: "location_key (INT)",
      foreignKeys: [],
      measures: [],
      relationshipSummary: "Dim_Location.location_key (PK) → Fact_Sales.location_key (FK) với quan hệ 1:N.",
      relations: [{ from: "location_key", target: "Fact_Sales", to: "location_key", cardinality: "1:N" }],
      columns: [
        { name: "location_key", type: "INT", role: "PK", desc: "Surrogate Key định danh địa điểm (-1 = Unknown)." },
        { name: "state", type: "STRING", role: "Attr", desc: "Mã bang / khu vực (viết thường 2 ký tự)." },
        { name: "location", type: "STRING", role: "Attr", desc: "Thành phố / trung tâm tổ chức đấu giá." },
        { name: "country", type: "STRING", role: "Attr", desc: "Quốc gia (giữ nguyên giá trị nguồn, gồm cả 'Italya')." }
      ]
    },
    Fact_Monthly_Market_Summary: {
      kind: "fact",
      type: "AGGREGATE FACT TABLE",
      role: "Bảng Fact tổng hợp sẵn theo tháng và hãng xe từ Fact_Sales, giúp tăng tốc các truy vấn Roll-up tháng và đối sánh MMR.",
      grain: "Một dòng = một tổ hợp (sale_month, make).",
      primaryKey: "summary_key (BIGINT)",
      foreignKeys: [],
      measures: ["total_sales_count", "total_transaction_value", "avg_selling_price", "avg_mmr", "avg_price_difference", "pct_above_mmr"],
      relationshipSummary: "Tổng hợp từ Fact_Sales JOIN Dim_Date JOIN Dim_Vehicle (lưu tại data/gold/fact_monthly_market_summary).",
      columns: [
        { name: "summary_key", type: "BIGINT", role: "PK", desc: "Surrogate Key bảng tổng hợp." },
        { name: "year", type: "INT", role: "Attr", desc: "Năm bán." },
        { name: "month", type: "INT", role: "Attr", desc: "Tháng bán (1–12)." },
        { name: "sale_month", type: "STRING", role: "Attr", desc: "Chuỗi yyyy-MM." },
        { name: "make", type: "STRING", role: "Attr", desc: "Hãng xe." },
        { name: "total_sales_count", type: "BIGINT", role: "Measure", desc: "Tổng số giao dịch trong tháng của hãng." },
        { name: "total_transaction_value", type: "DOUBLE", role: "Measure", desc: "Tổng giá trị giao dịch (USD, không phải lợi nhuận)." },
        { name: "avg_selling_price", type: "DOUBLE", role: "Measure", desc: "Giá bán trung bình." },
        { name: "avg_mmr", type: "DOUBLE", role: "Measure", desc: "MMR trung bình." },
        { name: "avg_price_difference", type: "DOUBLE", role: "Measure", desc: "Độ lệch TB (selling_price - mmr)." },
        { name: "above_mmr_count", type: "BIGINT", role: "Measure", desc: "Số giao dịch bán cao hơn MMR." },
        { name: "below_mmr_count", type: "BIGINT", role: "Measure", desc: "Số giao dịch bán thấp hơn MMR." },
        { name: "equal_mmr_count", type: "BIGINT", role: "Measure", desc: "Số giao dịch bán bằng MMR." },
        { name: "pct_above_mmr", type: "DOUBLE", role: "Measure", desc: "Tỷ lệ % giao dịch bán cao hơn MMR." }
      ]
    },
    Fact_Vehicle_Reauction: {
      kind: "fact",
      type: "SNAPSHOT FACT TABLE",
      role: "Bảng Fact snapshot tích lũy theo dõi các mã VIN xuất hiện >= 2 lần trong Silver Layer (xe tái đấu giá).",
      grain: "Một dòng = một mã VIN có từ 2 giao dịch trở lên.",
      primaryKey: "reauction_key (BIGINT)",
      foreignKeys: [],
      measures: ["auction_count", "days_between_auctions", "first_selling_price", "last_selling_price", "price_delta", "odometer_delta"],
      relationshipSummary: "Xây dựng từ Silver Layer theo phân vùng mã VIN (lưu tại data/gold/fact_vehicle_reauction).",
      columns: [
        { name: "reauction_key", type: "BIGINT", role: "PK", desc: "Surrogate Key cho mỗi VIN tái đấu giá." },
        { name: "vin", type: "STRING", role: "Attr", desc: "Mã VIN duy nhất của xe tái đấu giá." },
        { name: "make", type: "STRING", role: "Attr", desc: "Hãng xe." },
        { name: "model", type: "STRING", role: "Attr", desc: "Dòng xe." },
        { name: "auction_count", type: "BIGINT", role: "Measure", desc: "Số lần xe xuất hiện trên sàn đấu giá (>= 2)." },
        { name: "first_sale_date", type: "DATE", role: "Attr", desc: "Ngày đấu giá đầu tiên ghi nhận." },
        { name: "last_sale_date", type: "DATE", role: "Attr", desc: "Ngày đấu giá gần nhất ghi nhận." },
        { name: "days_between_auctions", type: "INT", role: "Measure", desc: "Số ngày giữa lần đầu và lần cuối." },
        { name: "first_selling_price", type: "DOUBLE", role: "Measure", desc: "Giá bán ở lần đầu tiên (USD)." },
        { name: "last_selling_price", type: "DOUBLE", role: "Measure", desc: "Giá bán ở lần gần nhất (USD)." },
        { name: "price_delta", type: "DOUBLE", role: "Measure", desc: "last_selling_price - first_selling_price." },
        { name: "avg_mmr", type: "DOUBLE", role: "Measure", desc: "MMR trung bình qua các lần đấu giá." },
        { name: "first_odometer", type: "DOUBLE", role: "Measure", desc: "Odometer lần đầu." },
        { name: "last_odometer", type: "DOUBLE", role: "Measure", desc: "Odometer lần cuối." },
        { name: "odometer_delta", type: "DOUBLE", role: "Measure", desc: "Chênh lệch odometer giữa các lần đấu giá." }
      ]
    }
  };

  const connections = [
    ["Dim_Date", "date_key"], ["Dim_Vehicle", "vehicle_key"], ["Dim_Seller", "seller_key"], ["Dim_Location", "location_key"]
  ];

  function roleBadge(role) {
    if (role === "PK") return '<b class="badge-pk">PK</b>';
    if (role === "FK") return '<b class="badge-fk">FK</b>';
    if (role === "Measure") return '<b class="badge-measure">Measure</b>';
    return `<b class="badge-attr">${role}</b>`;
  }

  function renderDetails(table) {
    const info = definitions[table];
    const fkCount = info.foreignKeys.length;
    const measureHtml = info.measures.length
      ? `<div class="detail-fact"><span>Measures (${info.measures.length})</span><strong>${info.measures.join(", ")}</strong></div>`
      : "";
    const fkHtml = fkCount
      ? `<div class="detail-fact"><span>Khóa ngoại (${fkCount})</span><strong>${info.foreignKeys.map((f) => f.fk).join(", ")}</strong></div>`
      : "";
    document.getElementById("schemaDetailContent").innerHTML = `
      <span class="detail-type ${info.kind === "fact" ? "is-fact" : "is-dim"}">${info.type}</span>
      <h2>${table}</h2>
      <p class="detail-role">${info.role}</p>
      <div class="detail-fact"><span>Grain</span><strong>${info.grain}</strong></div>
      <div class="detail-fact"><span>Khóa chính (PK)</span><strong>${info.primaryKey}</strong></div>
      ${fkHtml}
      ${measureHtml}
      <div class="detail-fact"><span>Quan hệ</span><strong>${info.relationshipSummary}</strong></div>
      <h3>Các cột (${info.columns.length})</h3>
      <div class="detail-fields">${info.columns.map((col) => `<span>${col.role === "PK" ? "<b>PK</b>" : col.role === "FK" ? '<b class="fk">FK</b>' : ""}${col.name}</span>`).join("")}</div>
      <button type="button" class="open-modal-btn" id="openSchemaModalBtn">Xem bảng cột &amp; quan hệ đầy đủ</button>`;
    document.getElementById("openSchemaModalBtn")?.addEventListener("click", () => openModal(table));
  }

  function openModal(table) {
    const info = definitions[table];
    const modal = document.getElementById("schemaModal");
    if (!modal || !info) return;

    const relTargets = info.kind === "fact"
      ? info.foreignKeys.map((f) => `<button type="button" class="rel-chip" data-jump="${f.target}"><code>Fact_Sales.${f.fk}</code> → <strong>${f.target}.${f.pk}</strong> (${f.cardinality})</button>`).join("")
      : (info.relations || []).map((r) => `<button type="button" class="rel-chip" data-jump="${r.target}"><code>${table}.${r.from}</code> → <strong>${r.target}.${r.to}</strong> (${r.cardinality})</button>`).join("");

    document.getElementById("schemaModalHeader").innerHTML = `
      <span class="detail-type ${info.kind === "fact" ? "is-fact" : "is-dim"}">${info.type}</span>
      <h2 id="schemaModalTitle">${table}</h2>
      <p class="modal-subtitle">${info.role}</p>`;

    document.getElementById("schemaModalBody").innerHTML = `
      <div class="modal-meta-grid">
        <div class="detail-fact"><span>Grain (Độ hạt)</span><strong>${info.grain}</strong></div>
        <div class="detail-fact"><span>Khóa chính (PK)</span><strong>${info.primaryKey}</strong></div>
        ${info.foreignKeys.length ? `<div class="detail-fact"><span>Khóa ngoại (FK)</span><strong>${info.foreignKeys.map((f) => f.fk).join(", ")}</strong></div>` : ""}
        ${info.measures.length ? `<div class="detail-fact"><span>Measures chính</span><strong>${info.measures.join(", ")}</strong></div>` : ""}
      </div>
      <div class="modal-section">
        <h3>Quan hệ trong Star Schema</h3>
        <div class="rel-chips">${relTargets}</div>
      </div>
      ${info.schemaNote ? `<div class="modal-note">${info.schemaNote}</div>` : ""}
      <div class="modal-section">
        <h3>Danh sách cột chi tiết (${info.columns.length} cột cốt lõi)</h3>
        <div class="table-scroll">
          <table>
            <thead><tr><th>Tên cột</th><th>Kiểu dữ liệu</th><th>Vai trò</th><th>Ý nghĩa nghiệp vụ</th></tr></thead>
            <tbody>
              ${info.columns.map((c) => `<tr><td><code>${c.name}</code></td><td>${c.type}</td><td>${roleBadge(c.role)}</td><td>${c.desc}</td></tr>`).join("")}
            </tbody>
          </table>
        </div>
      </div>`;

    modal.querySelectorAll("[data-jump]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = btn.dataset.jump;
        const targetCard = document.querySelector(`.schema-card[data-table="${target}"]`);
        if (targetCard) {
          document.querySelectorAll(".schema-card").forEach((item) => item.classList.toggle("selected", item === targetCard));
          renderDetails(target);
          drawLines();
        }
        openModal(target);
      });
    });

    modal.classList.remove("hidden", "is-open");
    void modal.offsetWidth;
    modal.classList.add("is-open");
    if (window.lucide) lucide.createIcons();
  }

  function closeModal() {
    const modal = document.getElementById("schemaModal");
    if (!modal) return;
    modal.classList.remove("is-open");
    modal.classList.add("hidden");
  }

  function drawLines() {
    const canvas = document.getElementById("schemaCanvas");
    const svg = document.getElementById("schemaLines");
    if (!canvas || !svg) return;
    const bounds = canvas.getBoundingClientRect();
    svg.setAttribute("viewBox", `0 0 ${bounds.width} ${bounds.height}`);
    svg.setAttribute("width", bounds.width);
    svg.setAttribute("height", bounds.height);
    const factEl = canvas.querySelector('[data-table="Fact_Sales"]');
    if (!factEl) return;
    const selected = canvas.querySelector(".schema-card.selected")?.dataset.table;

    function box(name) {
      const el = canvas.querySelector(`[data-table="${name}"]`);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return {
        left: r.left - bounds.left,
        right: r.right - bounds.left,
        top: r.top - bounds.top,
        bottom: r.bottom - bounds.top,
        cx: r.left + r.width / 2 - bounds.left,
        cy: r.top + r.height / 2 - bounds.top
      };
    }

    const starPaths = connections.map(([name]) => {
      const dim = box(name);
      const fact = box("Fact_Sales");
      if (!dim || !fact) return "";
      const isVertical = name === "Dim_Date" || name === "Dim_Location";
      const start = isVertical
        ? { x: dim.cx, y: name === "Dim_Date" ? dim.bottom : dim.top }
        : { x: name === "Dim_Vehicle" ? dim.right : dim.left, y: dim.cy };
      const end = isVertical
        ? { x: fact.cx, y: name === "Dim_Date" ? fact.top : fact.bottom }
        : { x: name === "Dim_Vehicle" ? fact.left : fact.right, y: fact.cy };
      const active = !selected || selected === "Fact_Sales" || selected === name;
      const middle = isVertical ? (start.y + end.y) / 2 : (start.x + end.x) / 2;
      const path = isVertical
        ? `M ${start.x} ${start.y} L ${start.x} ${middle} L ${end.x} ${middle} L ${end.x} ${end.y}`
        : `M ${start.x} ${start.y} L ${middle} ${start.y} L ${middle} ${end.y} L ${end.x} ${end.y}`;
      const labelX = isVertical ? end.x + 7 : name === "Dim_Vehicle" ? end.x - 19 : end.x + 7;
      const labelY = isVertical ? (name === "Dim_Date" ? end.y + 17 : end.y - 7) : end.y - 7;
      return `<path d="${path}" class="schema-path ${active ? "is-active" : "is-muted"}"></path><text x="${labelX}" y="${labelY}" class="schema-many ${active ? "is-active" : "is-muted"}">N</text>`;
    });

    // Connect supplementary Fact tables into the Star Schema
    const extraLinks = [
      { from: "Dim_Date", to: "Fact_Monthly_Market_Summary", side: "h-left", label: "N", dashed: false },
      { from: "Dim_Vehicle", to: "Fact_Monthly_Market_Summary", side: "v-up", label: "N", dashed: false },
      { from: "Fact_Sales", to: "Fact_Monthly_Market_Summary", side: "diag-tl", label: "", dashed: true },
      { from: "Dim_Vehicle", to: "Fact_Vehicle_Reauction", side: "v-down", label: "N", dashed: false },
      { from: "Fact_Sales", to: "Fact_Vehicle_Reauction", side: "diag-bl", label: "", dashed: true }
    ];

    const extraPaths = extraLinks.map((lnk) => {
      const a = box(lnk.from);
      const b = box(lnk.to);
      if (!a || !b) return "";
      const active = !selected || selected === lnk.from || selected === lnk.to;
      let p = "";
      let lx = 0, ly = 0;
      if (lnk.side === "h-left") {
        const y = Math.min(a.cy, b.cy);
        p = `M ${a.left} ${y} L ${b.right} ${y}`;
        lx = b.right + 7; ly = y - 6;
      } else if (lnk.side === "v-up") {
        p = `M ${a.cx} ${a.top} L ${b.cx} ${b.bottom}`;
        lx = b.cx + 7; ly = b.bottom + 14;
      } else if (lnk.side === "v-down") {
        p = `M ${a.cx} ${a.bottom} L ${b.cx} ${b.top}`;
        lx = b.cx + 7; ly = b.top - 7;
      } else if (lnk.side === "diag-tl") {
        p = `M ${a.left + 12} ${a.top} L ${b.right} ${b.bottom - 10}`;
      } else if (lnk.side === "diag-bl") {
        p = `M ${a.left + 12} ${a.bottom} L ${b.right} ${b.top + 10}`;
      }
      const cls = `schema-path ${active ? "is-active" : "is-muted"} ${lnk.dashed ? "is-dashed" : ""}`;
      const txt = lnk.label ? `<text x="${lx}" y="${ly}" class="schema-many ${active ? "is-active" : "is-muted"}">${lnk.label}</text>` : "";
      return `<path d="${p}" class="${cls}"></path>${txt}`;
    });

    svg.innerHTML = starPaths.join("") + extraPaths.join("");
  }

  function init() {
    const cards = Array.from(document.querySelectorAll(".schema-card"));
    function select(card, shouldOpenModal = false) {
      cards.forEach((item) => item.classList.toggle("selected", item === card));
      renderDetails(card.dataset.table);
      drawLines();
      if (shouldOpenModal) openModal(card.dataset.table);
    }
    cards.forEach((card) => {
      card.addEventListener("click", () => select(card, true));
      card.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          select(card, true);
        }
      });
    });
    document.querySelectorAll(".schema-extra-card").forEach((card) => {
      card.addEventListener("click", () => openModal(card.dataset.table));
      card.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          openModal(card.dataset.table);
        }
      });
    });
    document.getElementById("closeSchemaModal")?.addEventListener("click", closeModal);
    document.getElementById("schemaModal")?.addEventListener("click", (event) => {
      if (event.target.id === "schemaModal") closeModal();
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") closeModal();
    });

    select(document.querySelector('[data-table="Fact_Sales"]'), false);
    window.addEventListener("resize", drawLines);
    if ("ResizeObserver" in window) new ResizeObserver(drawLines).observe(document.getElementById("schemaCanvas"));
  }

  window.VehicleSchema = Object.freeze({ init, definitions, drawLines, openModal, closeModal });
})();
