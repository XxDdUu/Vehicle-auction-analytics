(function () {
  const O = window.VehicleOLAP;
  const pageTitles = {
    price: "Tra cứu giá xe", sellers: "So sánh người bán",
    overview: "Tổng quan", warehouse: "Data Warehouse", pipeline: "ETL Pipeline",
    olap: "OLAP Explorer", insights: "Market Insights", explorer: "Data Explorer"
  };
  const pageSize = 12;
  let currentPage = 0;
  let toastTimer;

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
  }
  function toast(message) {
    const element = document.getElementById("toast");
    element.textContent = message;
    element.classList.add("visible");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => element.classList.remove("visible"), 2600);
  }
  function setTheme(theme, persist = true) {
    const isDark = theme === "dark";
    document.documentElement.dataset.theme = isDark ? "dark" : "light";
    document.querySelector('meta[name="theme-color"]').content = isDark ? "#111827" : "#f5f7fb";
    const toggle = document.getElementById("themeToggle");
    toggle.setAttribute("aria-pressed", String(isDark));
    toggle.setAttribute("aria-label", isDark ? "Bật giao diện sáng" : "Bật giao diện tối");
    toggle.title = isDark ? "Bật giao diện sáng" : "Bật giao diện tối";
    if (persist) {
      try {
        localStorage.setItem("vehicle-analytics-theme", isDark ? "dark" : "light");
      } catch {
        toast("Không thể lưu tùy chọn giao diện trên trình duyệt này.");
      }
    }
    window.VehicleCharts?.setTheme(isDark);
  }
  function showPage(name) {
    const page = pageTitles[name] ? name : "overview";
    window.scrollTo(0, 0);
    document.querySelectorAll(".page").forEach((item) => item.classList.toggle("active", item.id === `page-${page}`));
    document.querySelectorAll(".nav-link").forEach((item) => item.classList.toggle("active", item.dataset.page === page));
    document.getElementById("breadcrumbCurrent").textContent = pageTitles[page];
    document.title = `${pageTitles[page]} · Vehicle Auction Analytics`;
    document.getElementById("sidebar").classList.remove("open");
    if (page === "overview") VehicleDashboard.renderOverview();
    if (page === "price") VehiclePriceLookup.render();
    if (page === "sellers") VehicleSellers.render();
    if (page === "olap") VehicleOlapExplorer.render();
    if (page === "insights") VehicleInsights.render();
    if (page === "warehouse") requestAnimationFrame(VehicleSchema.drawLines);
  }
  function fillMakeFilters() {
    const makes = Array.from(new Set(O.records.map((row) => row.make))).sort();
    ["overviewMake", "insightMake", "dataMakeFilter"].forEach((id) => {
      const select = document.getElementById(id);
      if (select) select.innerHTML = `<option value="">Tất cả hãng xe</option>${makes.map((make) => `<option value="${escapeHtml(make)}">${escapeHtml(make)}</option>`).join("")}`;
    });
  }
  function fillYearFilter() {
    const years = Array.from(new Set(O.records.map(O.saleYear))).sort();
    document.getElementById("overviewPeriod").innerHTML = `<option value="all">Toàn thời gian</option>${years.map((year) => `<option value="${year}">Năm ${year}</option>`).join("")}`;
  }
  function debounce(callback, delay = 250) {
    let timer;
    return (...args) => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => callback(...args), delay);
    };
  }
  function renderSchema(filter = "") {
    const query = filter.toLowerCase();
    const matches = VehicleData.columns.filter((column) => `${column.key} ${column.type} ${column.description}`.toLowerCase().includes(query));
    document.getElementById("schemaRows").innerHTML = matches.map((column) => {
      const nulls = O.records.filter((row) => row[column.key] == null || row[column.key] === "").length;
      return `<tr><td><code>${escapeHtml(column.key)}</code>${column.key === "id" ? '<span class="normalized-badge">normalized</span>' : ""}</td><td>${escapeHtml(column.type)}${column.nullable ? " · nullable" : ""}</td><td>${escapeHtml(column.description)}</td><td>${O.number.format(nulls)}</td></tr>`;
    }).join("") || `<tr><td colspan="4" class="empty-row">Không tìm thấy cột phù hợp.</td></tr>`;
  }
  function filteredExplorerRows() {
    const query = document.getElementById("dataSearch").value.trim().toLowerCase();
    const make = document.getElementById("dataMakeFilter").value;
    return O.records.filter((row) => (!make || row.make === make) && (!query || Object.values(row).some((item) => String(item ?? "").toLowerCase().includes(query))));
  }
  function renderExplorer() {
    const rows = filteredExplorerRows();
    const pages = Math.ceil(rows.length / pageSize);
    currentPage = Math.min(currentPage, Math.max(0, pages - 1));
    const shown = rows.slice(currentPage * pageSize, (currentPage + 1) * pageSize);
    const fields = VehicleData.columns.map((column) => column.key);
    document.getElementById("dataHead").innerHTML = `<tr>${fields.map((field) => `<th>${escapeHtml(field)}</th>`).join("")}</tr>`;
    document.getElementById("dataRows").innerHTML = shown.length ? shown.map((row) => `<tr>${fields.map((field) => `<td>${row[field] == null ? '<span class="null-value">NULL</span>' : escapeHtml(field === "saledate" ? row[field] : field === "mmr" || field === "sellingprice" ? O.currency.format(row[field]) : row[field])}</td>`).join("")}</tr>`).join("") : `<tr><td colspan="${fields.length}" class="empty-row">Không có bản ghi phù hợp.</td></tr>`;
    document.getElementById("explorerCount").textContent = O.number.format(O.records.length);
    const nullCount = VehicleData.columns.reduce((total, column) => total + O.records.filter((row) => row[column.key] == null || row[column.key] === "").length, 0);
    document.getElementById("explorerNulls").textContent = O.number.format(nullCount);
    document.getElementById("recordsMeta").textContent = `${O.number.format(rows.length)} / ${O.number.format(O.records.length)} bản ghi · đang hiển thị tối đa ${pageSize} dòng mỗi trang`;
    document.getElementById("pageInfo").textContent = pages ? `Trang ${currentPage + 1} / ${pages} · ${O.number.format(rows.length)} bản ghi` : "Không có trang";
    document.getElementById("previousPage").disabled = currentPage <= 0;
    document.getElementById("nextPage").disabled = currentPage >= pages - 1;
  }
  function initNavigation() {
    document.querySelectorAll(".nav-link").forEach((button) => button.addEventListener("click", () => showPage(button.dataset.page)));
    document.querySelectorAll("[data-go]").forEach((button) => button.addEventListener("click", () => showPage(button.dataset.go)));
    document.getElementById("helpButton").addEventListener("click", () => toast("Dữ liệu thật do Spark xử lý sẵn, xuất từ Gold Layer. Website tính toán ngay trong trình duyệt, không cần mạng."));
    document.getElementById("themeToggle").addEventListener("click", () => {
      setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");
    });
    document.getElementById("menuToggle").addEventListener("click", () => document.getElementById("sidebar").classList.toggle("open"));
    document.addEventListener("click", (event) => {
      const sidebar = document.getElementById("sidebar");
      if (sidebar.classList.contains("open") && !sidebar.contains(event.target) && !event.target.closest("#menuToggle")) sidebar.classList.remove("open");
    });
  }
  function initExplorer() {
    document.getElementById("schemaSearch").addEventListener("input", debounce((event) => renderSchema(event.target.value)));
    document.getElementById("dataSearch").addEventListener("input", debounce(() => { currentPage = 0; renderExplorer(); }));
    document.getElementById("dataMakeFilter").addEventListener("change", () => { currentPage = 0; renderExplorer(); });
    document.getElementById("previousPage").addEventListener("click", () => { currentPage -= 1; renderExplorer(); });
    document.getElementById("nextPage").addEventListener("click", () => { currentPage += 1; renderExplorer(); });
    document.getElementById("resetExplorer").addEventListener("click", () => {
      document.getElementById("dataSearch").value = "";
      document.getElementById("dataMakeFilter").value = "";
      currentPage = 0;
      renderExplorer();
    });
    renderSchema();
    renderExplorer();
  }
  function init() {
    if (window.lucide) lucide.createIcons();
    setTheme(document.documentElement.dataset.theme === "dark" ? "dark" : "light", false);
    if (!O.records.length) {
      document.getElementById("dataMissing").classList.remove("hidden");
      document.querySelectorAll(".page").forEach((page) => page.classList.remove("active"));
      return;
    }
    fillMakeFilters();
    fillYearFilter();
    initNavigation();
    document.getElementById("overviewPeriod").addEventListener("change", () => VehicleDashboard.renderOverview());
    document.getElementById("overviewMake").addEventListener("change", () => VehicleDashboard.renderOverview());
    VehicleSchema.init();
    VehiclePipeline.init();
    VehicleOlapExplorer.init();
    VehicleInsights.init();
    VehiclePriceLookup.init();
    VehicleSellers.init();
    initExplorer();
    VehicleDashboard.renderOverview();
    window.addEventListener("hashchange", () => {
      const requested = location.hash.replace("#", "");
      if (pageTitles[requested]) showPage(requested);
    });
    const requested = location.hash.replace("#", "");
    if (pageTitles[requested]) showPage(requested);
  }
  window.VehicleApp = Object.freeze({ init, showPage, toast });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
