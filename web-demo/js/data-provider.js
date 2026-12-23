/* Data Access Layer: decouples UI/charts from the underlying data source.
 * Backed by the Gold Layer export (VehicleData.records).
 * To read from a live REST API instead, call VehicleDataProvider.setApiAdapter(fn).
 */
(function () {
  let apiAdapter = null;

  function getSourceMeta() {
    if (apiAdapter) return { mode: "api", label: "BACKEND API · Kết nối trực tiếp" };
    return { mode: "warehouse", label: "DỮ LIỆU THẬT · Gold Layer" };
  }

  function setApiAdapter(adapterFn) {
    if (typeof adapterFn !== "function") {
      throw new Error("API adapter must be a function returning a Promise<Array>.");
    }
    apiAdapter = adapterFn;
  }

  async function loadRecords(filters = {}) {
    const records = apiAdapter ? await apiAdapter(filters) : window.VehicleData?.records;
    if (!Array.isArray(records)) {
      throw new Error("Dữ liệu trả về không đúng định dạng mảng.");
    }
    return { ...getSourceMeta(), records };
  }

  window.VehicleDataProvider = Object.freeze({ getSourceMeta, setApiAdapter, loadRecords });
})();
