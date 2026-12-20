# Vehicle Auction Analytics — Web Demo

Giao diện trình diễn tiếng Việt cho đề tài phân tích đấu giá xe bằng Apache Spark, Star Schema và OLAP. Trang chạy độc lập trong trình duyệt, không cần cài framework hoặc khởi chạy backend.

## Chạy

Mở `index.html` trực tiếp bằng trình duyệt. Chart.js, Lucide Icons và font web được tải từ CDN; cần kết nối Internet để hiển thị các biểu đồ và biểu tượng đầy đủ. Điều hướng, bảng dữ liệu và logic lọc vẫn chạy cục bộ.

## Phạm vi dữ liệu và backend

- Website hiện dùng **DEMO DATA — Dữ liệu minh họa** được tạo có tính xác định trong `js/demo-data.js` (384 bản ghi). Mọi chỉ số, biểu đồ, bảng và thao tác OLAP đều tính trên cùng nguồn này.
- Dữ liệu demo không được đọc từ `sell_car1.csv` và không đại diện cho kết quả thực tế của file đó.
- Repository cấp trên đã có pipeline PySpark, Data Warehouse và truy vấn OLAP trong `../src/`; tuy nhiên website này **chưa kết nối API/backend** và không thực thi Spark.
- Để tích hợp sau này, thay `VehicleDemo.records` bằng adapter gọi API, giữ nguyên cấu trúc bản ghi nguồn hoặc thêm bước ánh xạ trong `js/demo-data.js`.
- Tổng `sellingprice` là tổng giá trị giao dịch, không phải lợi nhuận. `mmr` là giá thị trường tham khảo; chênh lệch selling price với MMR không phải lợi nhuận.
- Cột nguồn `ID` được chuẩn hóa thành `id` trong schema explorer, cùng cách hiển thị cột sau ETL.

## Chức năng

- **Tổng quan:** KPI, bộ lọc năm/hãng xe, xu hướng giao dịch, Top hãng, cơ cấu kiểu dáng và bảng giao dịch gần đây.
- **Data Warehouse:** Sơ đồ Fact_Sales với bốn dimension, PK/FK, quan hệ 1:N, chọn bảng để xem vai trò và danh sách cột.
- **ETL Pipeline:** Chọn Bronze, Silver, Gold và OLAP để đọc mục đích, đầu vào/đầu ra, bước xử lý và công nghệ; chỉ là minh họa kiến trúc.
- **OLAP Explorer:** Roll-up theo năm/quý/tháng; drill-down theo thời gian, xe hoặc địa lý; Slice theo một chiều; Dice với bộ lọc kết hợp; Pivot với lựa chọn hàng, cột và measure. Bảng và biểu đồ được tính lại trên dữ liệu demo.
- **Market Insights:** Top hãng/dòng xe, giá trung bình, kiểu dáng, màu, condition, odometer, so sánh selling price với MMR và tỷ lệ giao dịch trên/bằng/dưới MMR.
- **Data Explorer:** Schema 19 cột, số null của dữ liệu demo, tìm kiếm, lọc hãng, phân trang và reset.
- **Giao diện:** Nút sáng/tối trên thanh điều hướng; lựa chọn được lưu trong trình duyệt.

## Cấu trúc

- `index.html`: khung trang và nội dung các khu vực.
- `css/styles.css`: bố cục responsive và giao diện.
- `js/demo-data.js`: nguồn dữ liệu mẫu và schema.
- `js/olap.js`, `js/olap-explorer.js`: phép tổng hợp, lọc và giao diện OLAP.
- `js/dashboard.js`, `js/market-insights.js`: biểu đồ và dashboard.
- `js/star-schema.js`, `js/etl-pipeline.js`: sơ đồ kho dữ liệu và minh họa pipeline.
- `js/app.js`: điều hướng, Data Explorer và khởi tạo ứng dụng.
