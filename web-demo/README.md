# Vehicle Auction Analytics — Web Demo

Giao diện tiếng Việt cho kho dữ liệu đấu giá xe. Mở `index.html` bằng trình duyệt là chạy, không cần cài đặt, máy chủ hay kết nối mạng.

## Dữ liệu

- `data/warehouse-data.js` chứa đủ 161.673 giao dịch, do `src/export_web.py` xuất từ Gold Layer (VIN lấy từ Silver Layer). Không sửa file này bằng tay.
- Tạo lại sau khi chạy ETL: `python3 -m src.main --stage web`.
- Website không gọi Spark. Spark xử lý trước; trình duyệt tính lại các phép lọc và tổng hợp trên dữ liệu đã xuất.
- Tên hãng được viết lại cho dễ đọc (`Bmw` → `BMW`), không gộp nhóm nào.

## Công cụ ứng dụng

### Tra cứu giá xe

1. Tìm xe cùng hãng, dòng, phiên bản và năm sản xuất. Nếu có dưới 10 xe thì bỏ điều kiện phiên bản, rồi mở rộng thêm 1 năm sản xuất.
2. Lấy 20 xe có số miles gần nhất. Giá ước tính là trung vị; "khoảng thường gặp" là phân vị 10%–90%.
3. Nếu có giá đang chào, so với các xe đó: dưới phân vị 25% là rẻ, trên 75% là hơi cao, trên 90% là đắt. Thấp hơn phân vị 10% và rẻ hơn ước tính từ 30% thì cảnh báo bất thường.

Nút **Chạy kiểm định** định giá lại 5.000 xe đã bán, ẩn mọi giao dịch cùng VIN:

| | Sai lệch trung vị | Lệch ≤ 10% | Lệch ≤ 20% |
|---|---|---|---|
| Tra cứu giá xe | 9,4% | 52,5% | 72,5% |
| MMR (cùng các xe đó) | 7,1% | 60,9% | 79,3% |

Ước tính được 97,8% số xe. Đây là giá đấu giá bán buôn 2014–2015, không phải giá bán lẻ hiện nay, và công cụ không biết tình trạng hỏng hóc của xe.

### So sánh người bán

Xếp hạng theo trung vị của `(giá bán - MMR) / MMR`. Giá thấp hơn MMR không chắc là món hời: nhiều người bán đầu bảng chuyên xe cũ, xe từ thiện hoặc xe thu hồi nợ.

## Các trang phân tích

- **Tổng quan**, **Market Insights:** chỉ số, thị hiếu, giá so với MMR.
- **Data Warehouse**, **ETL Pipeline:** mô tả kiến trúc.
- **OLAP Explorer:** Roll-up, Drill-down, Slice, Dice, Pivot.
- **Data Explorer:** schema và toàn bộ giao dịch.

## Cấu trúc

- `js/data-source.js`: giải mã dữ liệu; `js/data-provider.js`: lớp truy cập, có thể gắn API.
- `js/valuation.js`: thuật toán định giá và xếp hạng người bán (không phụ thuộc giao diện).
- `js/price-lookup.js`, `js/sellers.js`: hai trang công cụ.
- `js/olap.js`, `js/olap-explorer.js`, `js/dashboard.js`, `js/market-insights.js`, `js/trend-summary.js`: phân tích.
- `js/star-schema.js`, `js/etl-pipeline.js`, `js/app.js`: kiến trúc, điều hướng và khởi tạo.
- `vendor/`: Chart.js, Lucide và font chữ đóng gói sẵn, kèm giấy phép.
