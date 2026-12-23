/* A deterministic local dataset. Replace this provider with an API adapter when one exists. */
(function () {
  const vehicles = {
    Ford: [["F-150", "XLT", "truck"], ["Focus", "SE", "sedan"], ["Escape", "SE", "suv"], ["Fusion", "SEL", "sedan"]],
    Toyota: [["Camry", "LE", "sedan"], ["Corolla", "LE", "sedan"], ["RAV4", "XLE", "suv"], ["Prius", "Two", "hatchback"]],
    Chevrolet: [["Malibu", "LT", "sedan"], ["Cruze", "LT", "sedan"], ["Equinox", "LS", "suv"], ["Silverado", "LT", "truck"]],
    Nissan: [["Altima", "2.5 S", "sedan"], ["Rogue", "SV", "suv"], ["Sentra", "SV", "sedan"]],
    Honda: [["Accord", "EX", "sedan"], ["Civic", "LX", "sedan"], ["CR-V", "EX", "suv"]],
    BMW: [["3 Series", "328i", "sedan"], ["5 Series", "528i", "sedan"], ["X5", "xDrive35i", "suv"]],
    Hyundai: [["Sonata", "SE", "sedan"], ["Elantra", "SE", "sedan"], ["Santa Fe", "Sport", "suv"]],
    Dodge: [["Charger", "SE", "sedan"], ["Grand Caravan", "SXT", "van"], ["Journey", "SXT", "suv"]],
    Kia: [["Optima", "LX", "sedan"], ["Soul", "Base", "hatchback"], ["Sorento", "LX", "suv"]],
    Volkswagen: [["Jetta", "SE", "sedan"], ["Passat", "SE", "sedan"], ["Tiguan", "S", "suv"]],
    Jeep: [["Grand Cherokee", "Laredo", "suv"], ["Wrangler", "Sport", "suv"], ["Compass", "Sport", "suv"]],
    Mercedes: [["C-Class", "C300", "sedan"], ["E-Class", "E350", "sedan"], ["GLK", "GLK350", "suv"]]
  };
  const makes = Object.keys(vehicles);
  const colors = ["Black", "White", "Silver", "Gray", "Blue", "Red", "Green", "Beige", "Brown"];
  const locations = [
    ["CA", "Los Angeles", "USA"], ["TX", "Houston", "USA"], ["FL", "Miami", "USA"],
    ["NY", "New York", "USA"], ["IL", "Chicago", "USA"], ["WA", "Seattle", "USA"],
    ["ON", "Toronto", "Canada"], ["NSW", "Sydney", "Australia"]
  ];
  const sellers = ["Metro Auto Auction", "Premier Fleet Remarketing", "Northstar Motors", "Central Vehicle Group", "Summit Auto Exchange", "Harbor Fleet Services"];
  const interiors = ["Black", "Gray", "Tan", "Beige", "Brown"];
  const transmissions = ["automatic", "Automatic", "automatic", "manual", "Manual", "automatic"];
  const dateLabels = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

  function makeRecord(i) {
    const monthIndex = Math.floor(i / 8);
    const year = 2013 + Math.floor(monthIndex / 12);
    const month = monthIndex % 12;
    const make = makes[(i * 7 + Math.floor(i / 9)) % makes.length];
    const modelOptions = vehicles[make];
    const vehicle = modelOptions[(i * 3 + Math.floor(i / 5)) % modelOptions.length];
    const location = locations[(i * 5 + Math.floor(i / 11)) % locations.length];
    const condition = 18 + ((i * 13 + Math.floor(i / 4)) % 32);
    const odometer = 9500 + ((i * 7919) % 187000);
    const makeFactor = 0.83 + (makes.indexOf(make) % 6) * 0.095;
    const ageFactor = Math.max(0.42, 1 - (2016 - year) * 0.055);
    const mmr = Math.round((5600 + (i * 947) % 24500) * makeFactor * ageFactor / 100) * 100;
    const adjustment = ((i * 37) % 33 - 15) / 100 + (condition - 34) / 220;
    const sellingprice = Math.max(900, Math.round(mmr * (1 + adjustment) / 50) * 50);
    const saleDate = new Date(Date.UTC(year, month, 2 + (i * 7) % 26)).toISOString().slice(0, 10);
    return {
      id: 120001 + i,
      year: 2007 + (i * 5 + Math.floor(i / 12)) % 9,
      make,
      model: vehicle[0],
      trim: vehicle[1],
      body: vehicle[2],
      transmission: i % 41 === 0 ? null : i % 67 === 0 ? "" : transmissions[i % transmissions.length],
      vin: "DEMO" + String(10000000000000000 + i * 81731).slice(1),
      state: location[0],
      condition,
      odometer,
      color: i % 37 === 0 ? null : i % 59 === 0 ? "  " : colors[(i * 5 + Math.floor(i / 8)) % colors.length],
      interior: i % 37 === 0 ? null : interiors[(i * 3 + 1) % interiors.length],
      seller: sellers[(i * 5 + Math.floor(i / 17)) % sellers.length],
      mmr,
      sellingprice,
      saledate: saleDate,
      location: location[1],
      country: location[2],
      month_name: dateLabels[month]
    };
  }

  const records = Array.from({ length: 48 * 8 }, (_, i) => makeRecord(i));
  window.VehicleDemo = Object.freeze({
    source: "local-generated-demo",
    records: Object.freeze(records.map((record) => Object.freeze(record))),
    columns: [
      { key: "id", type: "Integer", description: "Mã bản ghi nguồn; hiển thị chữ thường sau chuẩn hóa.", nullable: false },
      { key: "year", type: "Integer", description: "Năm sản xuất xe (manufacture year).", nullable: false },
      { key: "make", type: "String", description: "Hãng sản xuất xe.", nullable: false },
      { key: "model", type: "String", description: "Dòng xe.", nullable: false },
      { key: "trim", type: "String", description: "Phiên bản / cấp trang bị.", nullable: false },
      { key: "body", type: "String", description: "Kiểu dáng thân xe.", nullable: false },
      { key: "transmission", type: "String", description: "Loại hộp số.", nullable: true },
      { key: "vin", type: "String", description: "Mã nhận dạng xe (VIN).", nullable: false },
      { key: "state", type: "String", description: "Bang / khu vực tổ chức đấu giá.", nullable: false },
      { key: "condition", type: "Number", description: "Điểm tình trạng xe trong dữ liệu.", nullable: false },
      { key: "odometer", type: "Number", description: "Số đo công-tơ-mét.", nullable: false },
      { key: "color", type: "String", description: "Màu ngoại thất (có thể thiếu/rỗng trong dữ liệu demo).", nullable: true },
      { key: "interior", type: "String", description: "Màu nội thất.", nullable: true },
      { key: "seller", type: "String", description: "Người bán / đơn vị consignor.", nullable: false },
      { key: "mmr", type: "Number", description: "Giá thị trường tham khảo (USD).", nullable: false },
      { key: "sellingprice", type: "Number", description: "Giá bán đấu giá (USD); không đồng nghĩa lợi nhuận.", nullable: false },
      { key: "saledate", type: "Date", description: "Ngày giao dịch đấu giá.", nullable: false },
      { key: "location", type: "String", description: "Thành phố / địa điểm đấu giá.", nullable: false },
      { key: "country", type: "String", description: "Quốc gia của địa điểm.", nullable: false }
    ]
  });
})();
