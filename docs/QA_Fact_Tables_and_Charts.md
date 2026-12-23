# Tổng Hợp Trả Lời: Các Bảng Fact & So Sánh Biểu Đồ

Tài liệu này tổng hợp câu trả lời chi tiết cho 3 câu hỏi trọng tâm khi bảo vệ và trình bày đồ án **Vehicle Auction Analytics** (dựa trên cấu trúc kho dữ liệu và giao diện thực tế hiện tại trong repository).

---

## Câu 1: Project có bao nhiêu bảng Fact?

Hiện tại, tầng **Gold Layer** của project có **3 bảng Fact** (kết hợp với **4 bảng Dimension** gồm `Dim_Date`, `Dim_Vehicle`, `Dim_Seller`, `Dim_Location`), tạo thành mô hình Star Schema mở rộng:

| STT | Tên bảng Fact | Loại bảng Fact | Nguồn tạo trong code | Số dòng thực tế (`sell_car1.csv`) |
|---|---|---|---|---|
| 1 | **`Fact_Sales`** | Transaction Fact *(Fact chính)* | [`src/fact_sales.py`](../src/fact_sales.py) | **161.673 dòng** |
| 2 | **`Fact_Monthly_Market_Summary`** | Aggregate Fact *(Fact tổng hợp)* | [`src/fact_additional.py`](../src/fact_additional.py) | **224 dòng** |
| 3 | **`Fact_Vehicle_Reauction`** | Accumulating Snapshot Fact *(Fact tái đấu giá)* | [`src/fact_additional.py`](../src/fact_additional.py) | **1.084 dòng** |

---

## Câu 2: Mỗi bảng Fact dùng để làm gì và khai thác được gì?

### 1. `Fact_Sales` — Bảng Fact giao dịch trung tâm (Transaction Fact)

- **Grain (Độ hạt):** `1 dòng = 1 giao dịch đấu giá xe` tại một địa điểm vào một ngày cụ thể.
- **Khóa chính & Khóa ngoại:** `sales_key` (PK), `date_key`, `vehicle_key`, `seller_key`, `location_key` (dùng bản ghi Sentinel `-1` để đạt **0% Unknown FK**, không làm mất bất kỳ giao dịch nào).
- **Measures:** `selling_price`, `mmr`, `price_difference` (`selling_price - mmr`), `price_difference_pct`, `sales_count` (`= 1`), cùng `condition`, `odometer` và 9 cờ kiểm soát chất lượng (`dq_*`).
- **Dùng để làm gì & Khai thác được gì:**
  - Là nguồn dữ liệu nguyên tử gốc cho toàn bộ 16 câu hỏi phân tích nghiệp vụ ([`src/analytics.py`](../src/analytics.py)) và các truy vấn OLAP ([`src/olap.py`](../src/olap.py)).
  - **Hiệu suất kinh doanh:** Tổng giá trị giao dịch (`SUM(selling_price)` — *lưu ý không phải lợi nhuận*), sản lượng xe bán (`SUM(sales_count)`), giá bán trung bình theo Năm/Quý/Tháng, theo hãng xe và người bán.
  - **Thị hiếu thị trường:** Top dòng xe bán chạy, tỷ trọng kiểu dáng (`body`), xu hướng màu sắc (`color`), hộp số (`transmission`), tổ hợp `color × transmission`, mức giá theo tình trạng xe (`condition`) và đường cong khấu hao theo `odometer`.
  - **Định giá & Đối sánh MMR:** Phân tích tỷ lệ giao dịch chốt cao hơn / bằng / thấp hơn giá tham chiếu thị trường Manheim (`mmr`).

### 2. `Fact_Monthly_Market_Summary` — Bảng Fact tổng hợp tháng × hãng (Aggregate Fact)

- **Grain (Độ hạt):** `1 dòng = 1 tổ hợp (sale_month, make)`.
- **Measures:** `total_sales_count`, `total_transaction_value`, `avg_selling_price`, `avg_mmr`, `avg_price_difference`, `above_mmr_count`, `below_mmr_count`, `equal_mmr_count`, `pct_above_mmr`.
- **Dùng để làm gì & Khai thác được gì:**
  - **Tối ưu hiệu năng OLAP & Dashboard:** Thay vì phải quét toàn bộ 161.673 dòng ở `Fact_Sales` mỗi khi xem xu hướng tháng theo hãng, hệ thống chỉ cần đọc **224 dòng** đã tổng hợp sẵn.
  - **Khai thác nhanh:** So sánh quy mô giao dịch hàng tháng giữa các hãng xe, theo dõi biến động giá trung bình so với MMR và tỷ lệ vượt MMR (`pct_above_mmr`) theo từng tháng.

### 3. `Fact_Vehicle_Reauction` — Bảng Fact theo dõi xe tái đấu giá (Snapshot Fact)

- **Grain (Độ hạt):** `1 dòng = 1 mã VIN` xuất hiện từ **2 lần trở lên** trong tầng Silver (`auction_count >= 2`).
- **Measures & Attributes:** `vin`, `make`, `model`, `auction_count`, `first_sale_date`, `last_sale_date`, `days_between_auctions`, `first_selling_price`, `last_selling_price`, `price_delta` (`last_selling_price - first_selling_price`), `avg_mmr`, `first_odometer`, `last_odometer`, `odometer_delta`.
- **Dùng để làm gì & Khai thác được gì:**
  - Giải quyết trực tiếp phát hiện ở khâu khảo sát dữ liệu: có **1.084 mã VIN trùng lặp** (nên không thể dùng VIN làm khóa chính ở `Dim_Vehicle`).
  - **Khai thác được:** Xác định những xe phải đưa lên sàn đấu giá nhiều lần, số ngày quay vòng giữa lần đầu và lần cuối (`days_between_auctions`), mức tăng/giảm giá bán (`price_delta`) và mức chênh lệch công-tơ-mét (`odometer_delta`) qua các lần tái đấu giá.

---

## Câu 3: So sánh các biểu đồ trong Project

Project sử dụng 6 dạng biểu đồ chính (trên bộ ảnh tĩnh Matplotlib trong `reports/`, báo cáo đồ án và giao diện tương tác `web-demo/`). Mỗi loại biểu đồ phục vụ một mục đích phân tích riêng:

| Loại biểu đồ | Vị trí xuất hiện trong Project | Điểm mạnh & Mục đích sử dụng | Hạn chế cần lưu ý |
|---|---|---|---|
| **Bar dọc** *(Column Chart)* | `Q01` Doanh thu tháng, `Q04` Top hãng, `Q08` Kiểu dáng, Giá theo `condition`, OLAP Roll-up / Drill-down | So sánh nhanh độ lớn giữa các danh mục rời rạc hoặc ít mốc thời gian; dễ nhận biết giá trị cao nhất/thấp nhất. | Khó đọc nếu nhãn trục X dài hoặc có quá nhiều cột (> 12). |
| **Bar ngang** *(Horizontal Bar)* | `Xu hướng màu sắc`, `Top 10 hãng/dòng xe`, `Giá TB theo hãng`, OLAP Slice (`web-demo/`) | Nhãn chữ dài (tên hãng, dòng xe, màu xe) nằm ngang dễ đọc, xếp hạng giảm dần từ trên xuống rất trực quan. | Không phù hợp biểu diễn chuỗi thời gian liên tục. |
| **Grouped Bar** *(Cột nhóm)* | `Kết hợp màu sắc & hộp số`, `OLAP Pivot` (`Make × Year`, `Body × Year`) | So sánh đồng thời **2 chiều** trên cùng một khung hình (ví dụ: từng màu xe chia theo các cột `Automatic` / `Manual` / `Chưa xác định`). | Rối mắt nếu có quá nhiều nhóm con (> 5 series) trên cùng trục. |
| **Line / Multi-line** *(Biểu đồ đường)* | `Q06` Giá bán vs MMR theo tháng, `Q11` Odometer vs Giá, `Xu hướng hộp số theo thời gian`, OLAP Dice | Thể hiện rõ **xu hướng tăng/giảm theo thời gian** (`Dim_Date.sale_date`) hoặc đường cong khấu hao; dễ đối chiếu 2–3 chuỗi song song. | Dễ gây hiểu nhầm nếu khoảng cách thời gian không đều hoặc có kỳ quá ít mẫu (ví dụ tháng 02/2014 chỉ có 1 xe). |
| **Doughnut / Pie** *(Tròn / Vành khuyên)* | `Q16` Tỷ lệ so với MMR, `Doanh số theo hộp số`, `Cơ cấu kiểu dáng` | Nhìn tức thì **tỷ trọng %** của từng phần trong tổng thể 100%; tối ưu khi chỉ có 2–5 nhóm (`Cao hơn / Bằng / Thấp hơn MMR`, `Automatic / Manual`). | Khó phân biệt khi các lát có tỷ lệ xấp xỉ nhau hoặc có quá nhiều nhóm nhỏ. |
| **Scatter** *(Phân tán)* | `Odometer và giá bán`, `Selling price và MMR` (`web-demo/`) | Quan sát **mối tương quan ở mức từng giao dịch đơn lẻ** và phát hiện nhanh các điểm ngoại lai (outliers) lệch khỏi đường xu hướng (`y = x`). | Dễ bị chồng điểm (overplotting) khi dữ liệu lớn, cần lấy mẫu hoặc kết hợp đường tham chiếu. |
| **Heatmap** *(Biểu đồ nhiệt)* | Ma trận OLAP Pivot `Hãng xe × Phân hạng Condition` (trong Báo cáo & Slide) | Hiển thị ma trận 2 chiều nhiều hàng × nhiều cột bằng thang màu đậm/nhạt kèm số trực tiếp trong ô, dễ thấy vùng giá cao/thấp nhất. | Không phù hợp để đọc xu hướng thời gian liên tục bằng biểu đồ đường. |
