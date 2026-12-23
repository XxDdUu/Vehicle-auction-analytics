/* Decodes data/warehouse-data.js (written by src/export_web.py from the Gold Layer)
 * into the plain record objects every page works on. */
(function () {
  const columns = [
    { key: "id", type: "Integer", description: "Mã bản ghi nguồn; hiển thị chữ thường sau chuẩn hóa.", nullable: false },
    { key: "year", type: "Integer", description: "Năm sản xuất xe (manufacture year).", nullable: false },
    { key: "make", type: "String", description: "Hãng sản xuất xe.", nullable: false },
    { key: "model", type: "String", description: "Dòng xe.", nullable: false },
    { key: "trim", type: "String", description: "Phiên bản / cấp trang bị.", nullable: false },
    { key: "body", type: "String", description: "Kiểu dáng thân xe.", nullable: false },
    { key: "transmission", type: "String", description: "Loại hộp số.", nullable: false },
    { key: "vin", type: "String", description: "Mã nhận dạng xe (VIN); lấy từ Silver Layer.", nullable: false },
    { key: "state", type: "String", description: "Bang / khu vực tổ chức đấu giá.", nullable: false },
    { key: "condition", type: "Number", description: "Điểm tình trạng xe trong dữ liệu nguồn (1–5 và 11–49).", nullable: false },
    { key: "odometer", type: "Number", description: "Số đo công-tơ-mét (miles).", nullable: false },
    { key: "color", type: "String", description: "Màu ngoại thất.", nullable: false },
    { key: "interior", type: "String", description: "Màu nội thất.", nullable: false },
    { key: "seller", type: "String", description: "Người bán / đơn vị consignor.", nullable: false },
    { key: "mmr", type: "Number", description: "Giá thị trường tham khảo (USD).", nullable: false },
    { key: "sellingprice", type: "Number", description: "Giá bán đấu giá (USD); không đồng nghĩa lợi nhuận.", nullable: false },
    { key: "saledate", type: "Date", description: "Ngày giao dịch đấu giá.", nullable: false },
    { key: "location", type: "String", description: "Thành phố trong dữ liệu nguồn (không khớp với quốc gia).", nullable: false },
    { key: "country", type: "String", description: "Quốc gia trong dữ liệu nguồn (không khớp với thành phố).", nullable: false }
  ];
  const arrayTypes = { u1: Uint8Array, u2: Uint16Array, u4: Uint32Array, f4: Float32Array };

  function decodeColumn(spec) {
    const binary = atob(spec.data);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return new arrayTypes[spec.type](bytes.buffer);
  }

  function decode(warehouse) {
    const readers = {};
    columns.forEach(({ key }) => {
      const values = decodeColumn(warehouse.columns[key]);
      const labels = warehouse.dictionaries[key];
      if (values.length !== warehouse.meta.rows) throw new Error(`Cột ${key} thiếu dữ liệu.`);
      readers[key] = labels ? (i) => labels[values[i]] : (i) => values[i];
    });
    return Array.from({ length: warehouse.meta.rows }, (_, i) => {
      const row = {};
      columns.forEach(({ key }) => { row[key] = readers[key](i); });
      return row;
    });
  }

  const warehouse = window.VehicleWarehouse;
  const records = warehouse ? decode(warehouse) : [];
  const meta = warehouse ? warehouse.meta : null;
  // The encoded copy is no longer needed once decoded.
  window.VehicleWarehouse = null;

  window.VehicleData = Object.freeze({ records, columns, meta });
})();
