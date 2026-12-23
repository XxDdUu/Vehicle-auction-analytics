(function () {
  const stages = {
    bronze: {
      title: "Bronze Layer", purpose: "Lưu giữ bản sao dữ liệu nguồn theo dạng thô để truy xuất và kiểm tra nguồn gốc.",
      input: "sell_car1.csv · 161.673 giao dịch, 19 cột", output: "data/bronze · Parquet giữ nguyên giá trị nguồn",
      steps: ["Đọc CSV và nhận diện schema", "Ghi dữ liệu thô, không áp dụng quy tắc nghiệp vụ", "Giữ dấu vết nguồn để đối soát"],
      technology: "Apache Spark / PySpark · Spark CSV reader · Parquet"
    },
    silver: {
      title: "Silver Layer", purpose: "Chuẩn hóa kiểu dữ liệu và văn bản; chuẩn bị bản ghi tin cậy cho mô hình phân tích.",
      input: "Dữ liệu Bronze", output: "Bản ghi đã cast kiểu, chuẩn hóa và sẵn sàng tạo chiều / fact.",
      steps: ["Cast ngày, giá, odometer và condition", "Chuẩn hóa giá trị text và xử lý thiếu theo quy tắc", "Gắn cờ chất lượng dữ liệu, không âm thầm loại giao dịch"],
      technology: "Apache Spark / PySpark · DataFrame transformations"
    },
    gold: {
      title: "Gold Layer · Star Schema", purpose: "Tạo mô hình dữ liệu tối ưu cho truy vấn phân tích theo nhiều chiều.",
      input: "Dữ liệu Silver", output: "Fact_Sales và Dim_Date, Dim_Vehicle, Dim_Seller, Dim_Location.",
      steps: ["Tạo surrogate key cho các dimension", "Nối giao dịch tới các dimension bằng foreign key", "Tính price_difference và price_difference_pct; sales_count = 1"],
      technology: "Apache Spark / PySpark · joins · Parquet"
    },
    olap: {
      title: "OLAP Analytics", purpose: "Tổng hợp và truy vấn Star Schema để trả lời câu hỏi kinh doanh.",
      input: "Fact_Sales cùng bốn dimension ở Gold", output: "Báo cáo OLAP trong reports/ và file dữ liệu cho website này",
      steps: ["Đăng ký view từ Gold tables", "Kết hợp measure và dimension theo câu hỏi", "Xuất báo cáo CSV và dữ liệu Gold cho website (src/export_web.py)"],
      technology: "Spark SQL / PySpark · DataFrame aggregations"
    }
  };
  function render(stage) {
    const item = stages[stage];
    document.getElementById("pipelineDetails").innerHTML = `
      <div class="panel-heading"><div><span class="detail-type">PIPELINE STAGE</span><h2>${item.title}</h2></div><span class="simulation-tag">MÔ TẢ KIẾN TRÚC · KHÔNG CHẠY JOB</span></div>
      <p class="pipeline-purpose">${item.purpose}</p>
      <div class="pipeline-io"><div><span>ĐẦU VÀO</span><strong>${item.input}</strong></div><i data-lucide="arrow-right"></i><div><span>ĐẦU RA</span><strong>${item.output}</strong></div></div>
      <div class="pipeline-bottom"><div><h3>Các bước xử lý</h3><ol>${item.steps.map((step) => `<li>${step}</li>`).join("")}</ol></div><div class="tech-used"><h3>Công nghệ sử dụng</h3><strong><i data-lucide="cpu"></i> ${item.technology}</strong></div></div>`;
    if (window.lucide) lucide.createIcons();
  }
  function init() {
    document.querySelectorAll(".pipeline-stage").forEach((button) => button.addEventListener("click", () => {
      document.querySelectorAll(".pipeline-stage").forEach((stage) => stage.classList.toggle("active", stage === button));
      render(button.dataset.stage);
    }));
    render("bronze");
  }
  window.VehiclePipeline = Object.freeze({ init, render, stages });
})();
