/* Data Access Layer: decouples UI/charts from the underlying data source.
 * Currently backed by local deterministic demo data (VehicleDemo.records).
 * To connect a real Spark SQL / Parquet REST API later, call VehicleDataProvider.setApiAdapter(fn).
 */
(function () {
  let apiAdapter = null;

  function getSourceMeta() {
    if (apiAdapter) {
      return {
        mode: "api",
        label: "BACKEND API · Kết nối dữ liệu thực tế",
        isDemo: false
      };
    }
    return {
      mode: "demo",
      label: "DEMO DATA · Dữ liệu minh họa (chưa kết nối Spark/Parquet)",
      isDemo: true
    };
  }

  function setApiAdapter(adapterFn) {
    if (typeof adapterFn !== "function") {
      throw new Error("API adapter must be a function returning a Promise<Array>.");
    }
    apiAdapter = adapterFn;
  }

  async function loadRecords(filters = {}) {
    if (apiAdapter) {
      const records = await apiAdapter(filters);
      if (!Array.isArray(records)) {
        throw new Error("Dữ liệu trả về từ API không đúng định dạng mảng.");
      }
      return { ...getSourceMeta(), records };
    }
    const records = window.VehicleDemo?.records;
    if (!Array.isArray(records)) {
      throw new Error("Không tìm thấy nguồn dữ liệu demo (VehicleDemo.records).");
    }
    return { ...getSourceMeta(), records };
  }

  window.VehicleDataProvider = Object.freeze({
    getSourceMeta,
    setApiAdapter,
    loadRecords
  });
})();
