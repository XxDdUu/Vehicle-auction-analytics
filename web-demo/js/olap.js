(function () {
  const records = window.VehicleData.records;
  const currency = new Intl.NumberFormat("vi-VN", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
  const number = new Intl.NumberFormat("vi-VN");
  const dimensions = {
    make: { label: "Hãng xe", field: "make" },
    model: { label: "Dòng xe", field: "model" },
    trim: { label: "Phiên bản", field: "trim" },
    body: { label: "Kiểu dáng", field: "body" },
    state: { label: "Bang / khu vực", field: "state" },
    country: { label: "Quốc gia", field: "country" },
    seller: { label: "Người bán", field: "seller" },
    saleYear: { label: "Năm bán", field: "saleYear" },
    year: { label: "Năm", field: "saleYear" },
    condition: { label: "Nhóm tình trạng", field: "conditionBand" }
  };

  const conditionBands = ["Thang 1–5", "Thấp (11–26)", "Trung bình (27–37)", "Cao (38–49)", "Bất thường (> 49)"];

  function saleYear(row) { return Number(row.saledate.slice(0, 4)); }
  function quarter(row) { return Math.floor((Number(row.saledate.slice(5, 7)) - 1) / 3) + 1; }
  function month(row) { return Number(row.saledate.slice(5, 7)); }
  function monthLabel(row) { return `${row.saledate.slice(0, 4)}-${row.saledate.slice(5, 7)}`; }
  function conditionBand(row) {
    // The source mixes two scales: 1–5 and 11–49, so 1–5 is kept as its own group.
    if (row.condition <= 5) return conditionBands[0];
    if (row.condition < 27) return conditionBands[1];
    if (row.condition < 38) return conditionBands[2];
    if (row.condition <= 49) return conditionBands[3];
    return conditionBands[4];
  }
  /* Labels repeat across many thousands of rows, so each distinct value is normalised once. */
  function memoize(fn) {
    const cache = new Map();
    return (raw) => {
      if (!cache.has(raw)) cache.set(raw, fn(raw));
      return cache.get(raw);
    };
  }
  const normalizeColor = memoize((raw) => {
    if (raw == null) return "Chưa xác định (Unknown)";
    const cleaned = String(raw).trim();
    if (!cleaned) return "Chưa xác định (Unknown)";
    return cleaned.charAt(0).toUpperCase() + cleaned.slice(1).toLowerCase();
  });
  const normalizeTransmission = memoize((raw) => {
    if (raw == null) return "Chưa xác định";
    const cleaned = String(raw).trim();
    if (!cleaned) return "Chưa xác định";
    const lower = cleaned.toLowerCase();
    if (lower === "automatic" || lower === "auto") return "Automatic";
    if (lower === "manual") return "Manual";
    return cleaned;
  });
  function value(row, key) {
    if (key === "saleYear") return saleYear(row);
    if (key === "saleQuarter") return `Q${quarter(row)}`;
    if (key === "saleMonth") return monthLabel(row);
    if (key === "conditionBand") return conditionBand(row);
    if (key === "color") return normalizeColor(row.color);
    if (key === "transmission") return normalizeTransmission(row.transmission);
    return row[key] == null || row[key] === "" ? "Unknown" : row[key];
  }
  function sum(rows, field) { return rows.reduce((total, row) => total + (Number(row[field]) || 0), 0); }
  function average(rows, field) { return rows.length ? sum(rows, field) / rows.length : 0; }
  function group(rows, keyFn) {
    const grouped = new Map();
    rows.forEach((row) => {
      const key = String(keyFn(row));
      if (!grouped.has(key)) grouped.set(key, []);
      grouped.get(key).push(row);
    });
    return grouped;
  }
  function sortLabels(labels, field) {
    if (field === "saleYear" || field === "saleMonth") return labels.sort((a, b) => String(a).localeCompare(String(b)));
    if (field === "saleQuarter") return labels.sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
    return labels.sort((a, b) => a.localeCompare(b));
  }
  function rollup(level, rows = records) {
    const fields = level === "year" ? ["saleYear"] : level === "quarter" ? ["saleYear", "saleQuarter"] : ["saleMonth"];
    const keyFn = (row) => fields.map((field) => value(row, field)).join(" ");
    const grouped = group(rows, keyFn);
    return Array.from(grouped, ([label, groupRows]) => ({
      label,
      count: groupRows.length,
      total: sum(groupRows, "sellingprice"),
      average: average(groupRows, "sellingprice"),
      mmr: average(groupRows, "mmr")
    })).sort((a, b) => a.label.localeCompare(b.label));
  }
  function hierarchyRows(dimension, level, parent, rows = records) {
    const hierarchy = dimension === "time" ? ["saleYear", "saleQuarter", "saleMonth"]
      : dimension === "vehicle" ? ["make", "model", "trim"]
        : ["country", "state", "location"];
    const field = hierarchy[level];
    const filtered = parent ? rows.filter((row) => {
      if (dimension === "time") {
        if (level === 1) return saleYear(row) === Number(parent);
        if (level === 2) {
          const match = parent.match(/^(\d{4})-Q([1-4])$/);
          return match && saleYear(row) === Number(match[1]) && quarter(row) === Number(match[2]);
        }
      } else if (dimension === "vehicle") {
        const [make, model] = parent.split(" / ");
        return level === 1 ? row.make === parent : row.make === make && row.model === model;
      } else {
        const [country, state] = parent.split(" / ");
        return level === 1 ? row.country === parent : row.country === country && row.state === state;
      }
      return true;
    }) : rows;
    const grouped = group(filtered, (row) => value(row, field));
    const labels = Array.from(grouped.keys());
    sortLabels(labels, field);
    return labels.map((label) => {
      const items = grouped.get(label);
      return { label, count: items.length, total: sum(items, "sellingprice"), average: average(items, "sellingprice") };
    });
  }
  function filterRows(filters, rows = records) {
    return rows.filter((row) => {
      if (filters.year && saleYear(row) !== Number(filters.year)) return false;
      if (filters.make && row.make !== filters.make) return false;
      if (filters.color && normalizeColor(row.color) !== filters.color) return false;
      if (filters.transmission && normalizeTransmission(row.transmission) !== filters.transmission) return false;
      if (filters.body && row.body !== filters.body) return false;
      if (filters.state && row.state !== filters.state) return false;
      if (filters.seller && row.seller !== filters.seller) return false;
      if (filters.from && row.saledate < filters.from) return false;
      if (filters.to && row.saledate > filters.to) return false;
      if (filters.minPrice && row.sellingprice < Number(filters.minPrice)) return false;
      if (filters.maxPrice && row.sellingprice > Number(filters.maxPrice)) return false;
      if (filters.minCondition && row.condition < Number(filters.minCondition)) return false;
      if (filters.maxCondition && row.condition > Number(filters.maxCondition)) return false;
      if (filters.search && !Object.values(row).some((item) => String(item ?? "").toLowerCase().includes(filters.search.toLowerCase()))) return false;
      return true;
    });
  }
  function pivot(rows, rowKey, colKey, metric) {
    const rowsByKey = Array.from(group(rows, (row) => value(row, rowKey)));
    const cols = Array.from(group(rows, (row) => value(row, colKey))).map(([key]) => key);
    sortLabels(cols, colKey);
    const matrix = rowsByKey.map(([rowLabel, rowItems]) => {
      const byCol = group(rowItems, (row) => value(row, colKey));
      const values = cols.map((col) => {
        const items = byCol.get(col) || [];
        if (metric === "count") return items.length;
        if (metric === "average") return items.length ? average(items, "sellingprice") : null;
        return sum(items, "sellingprice");
      });
      return {
        label: rowLabel,
        values,
        total: metric === "average" ? average(rowItems, "sellingprice") : values.reduce((a, b) => a + b, 0)
      };
    }).sort((a, b) => b.total - a.total);
    return { columns: cols, rows: matrix };
  }

  window.VehicleOLAP = Object.freeze({
    records, currency, number, dimensions, saleYear, quarter, month, monthLabel, conditionBand, conditionBands,
    normalizeColor, normalizeTransmission,
    value, sum, average, group, rollup, hierarchyRows, filterRows, pivot
  });
})();
