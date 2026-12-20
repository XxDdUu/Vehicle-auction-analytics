(function () {
  const definitions = {
    Fact_Sales: {
      type: "FACT TABLE", role: "Bảng sự kiện trung tâm, mỗi dòng biểu diễn một giao dịch đấu giá xe. Fact kết nối các chiều phân tích và lưu measure định lượng.",
      grain: "Một dòng = một giao dịch đấu giá.", relationship: "Mỗi khóa ngoại tham chiếu một bản ghi dimension; một bản ghi dimension có thể liên kết nhiều giao dịch.",
      fields: ["sales_key (PK)", "source_id", "date_key (FK)", "vehicle_key (FK)", "seller_key (FK)", "location_key (FK)", "condition", "odometer", "mmr", "selling_price", "price_difference", "price_difference_pct", "sales_count"]
    },
    Dim_Date: {
      type: "DATE DIMENSION", role: "Cung cấp lịch phân tích để tổng hợp và so sánh giao dịch theo ngày, tháng, quý và năm.",
      grain: "Một dòng = một ngày lịch duy nhất.", relationship: "date_key (PK) → Fact_Sales.date_key (FK), quan hệ 1:N.",
      fields: ["date_key (PK)", "sale_date", "day", "month", "month_name", "quarter", "year"]
    },
    Dim_Vehicle: {
      type: "VEHICLE DIMENSION", role: "Mô tả thuộc tính xe để phân tích theo hãng, dòng, phiên bản, kiểu dáng và thông số.",
      grain: "Một dòng = một tổ hợp thuộc tính xe duy nhất.", relationship: "vehicle_key (PK) → Fact_Sales.vehicle_key (FK), quan hệ 1:N.",
      fields: ["vehicle_key (PK)", "make", "model", "trim", "body", "transmission", "manufacture_year", "color", "interior"]
    },
    Dim_Seller: {
      type: "SELLER DIMENSION", role: "Lưu danh mục người bán / đơn vị consignor để đối chiếu nguồn cung và hiệu suất giao dịch.",
      grain: "Một dòng = một người bán.", relationship: "seller_key (PK) → Fact_Sales.seller_key (FK), quan hệ 1:N.",
      fields: ["seller_key (PK)", "seller_name"]
    },
    Dim_Location: {
      type: "LOCATION DIMENSION", role: "Mô tả khu vực đấu giá theo quốc gia, bang/khu vực và thành phố.",
      grain: "Một dòng = một tổ hợp địa điểm.", relationship: "location_key (PK) → Fact_Sales.location_key (FK), quan hệ 1:N.",
      fields: ["location_key (PK)", "state", "location", "country"]
    }
  };
  const connections = [
    ["Dim_Date", "date_key"], ["Dim_Vehicle", "vehicle_key"], ["Dim_Seller", "seller_key"], ["Dim_Location", "location_key"]
  ];

  function renderDetails(table) {
    const info = definitions[table];
    document.getElementById("schemaDetailContent").innerHTML = `
      <span class="detail-type">${info.type}</span><h2>${table}</h2><p class="detail-role">${info.role}</p>
      <div class="detail-fact"><span>Grain</span><strong>${info.grain}</strong></div>
      <div class="detail-fact"><span>Quan hệ</span><strong>${info.relationship}</strong></div>
      <h3>Các cột (${info.fields.length})</h3>
      <div class="detail-fields">${info.fields.map((field) => `<span>${field.includes("(PK)") ? '<b>PK</b>' : field.includes("(FK)") ? '<b class="fk">FK</b>' : ""}${field.replace(" (PK)", "").replace(" (FK)", "")}</span>`).join("")}</div>`;
  }
  function drawLines() {
    const canvas = document.getElementById("schemaCanvas");
    const svg = document.getElementById("schemaLines");
    if (!canvas || !svg) return;
    const bounds = canvas.getBoundingClientRect();
    svg.setAttribute("viewBox", `0 0 ${bounds.width} ${bounds.height}`);
    svg.setAttribute("width", bounds.width);
    svg.setAttribute("height", bounds.height);
    const fact = canvas.querySelector('[data-table="Fact_Sales"]').getBoundingClientRect();
    const selected = canvas.querySelector(".schema-card.selected")?.dataset.table;
    svg.innerHTML = connections.map(([name, key]) => {
      const dim = canvas.querySelector(`[data-table="${name}"]`).getBoundingClientRect();
      const isVertical = name === "Dim_Date" || name === "Dim_Location";
      const start = isVertical
        ? { x: dim.left + dim.width / 2 - bounds.left, y: name === "Dim_Date" ? dim.bottom - bounds.top : dim.top - bounds.top }
        : { x: name === "Dim_Vehicle" ? dim.right - bounds.left : dim.left - bounds.left, y: dim.top + dim.height / 2 - bounds.top };
      const end = isVertical
        ? { x: fact.left + fact.width / 2 - bounds.left, y: name === "Dim_Date" ? fact.top - bounds.top : fact.bottom - bounds.top }
        : { x: name === "Dim_Vehicle" ? fact.left - bounds.left : fact.right - bounds.left, y: fact.top + fact.height / 2 - bounds.top };
      const active = !selected || selected === "Fact_Sales" || selected === name;
      const middle = isVertical ? (start.y + end.y) / 2 : (start.x + end.x) / 2;
      const path = isVertical
        ? `M ${start.x} ${start.y} L ${start.x} ${middle} L ${end.x} ${middle} L ${end.x} ${end.y}`
        : `M ${start.x} ${start.y} L ${middle} ${start.y} L ${middle} ${end.y} L ${end.x} ${end.y}`;
      const labelX = isVertical ? end.x + 7 : name === "Dim_Vehicle" ? end.x - 19 : end.x + 7;
      const labelY = isVertical ? (name === "Dim_Date" ? end.y + 17 : end.y - 7) : end.y - 7;
      return `<path d="${path}" class="schema-path ${active ? "is-active" : "is-muted"}"></path><text x="${labelX}" y="${labelY}" class="schema-many ${active ? "is-active" : "is-muted"}">N</text>`;
    }).join("");
  }
  function init() {
    const cards = Array.from(document.querySelectorAll(".schema-card"));
    function select(card) {
      cards.forEach((item) => item.classList.toggle("selected", item === card));
      renderDetails(card.dataset.table);
      drawLines();
    }
    cards.forEach((card) => {
      card.addEventListener("click", () => select(card));
      card.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") { event.preventDefault(); select(card); }
      });
    });
    select(document.querySelector('[data-table="Fact_Sales"]'));
    window.addEventListener("resize", drawLines);
    if ("ResizeObserver" in window) new ResizeObserver(drawLines).observe(document.getElementById("schemaCanvas"));
  }
  window.VehicleSchema = Object.freeze({ init, definitions, drawLines });
})();
