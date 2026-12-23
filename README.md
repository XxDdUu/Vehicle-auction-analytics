# Vehicle Auction Analytics

Phân tích hiệu suất kinh doanh và thị hiếu thị trường từ dữ liệu đấu giá xe đã qua sử dụng, sử dụng Apache Spark (PySpark) và kiến trúc ETL đa tầng (Bronze → Silver → Gold).

---

## Mục tiêu bài toán

Xây dựng pipeline ETL hoàn chỉnh để:

1. **Ingest** dữ liệu đấu giá xe thô từ CSV vào Bronze Layer.
2. **Làm sạch & chuẩn hóa** dữ liệu tại Silver Layer.
3. **Xây dựng Star Schema** (Data Warehouse) tại Gold Layer.
4. **Trả lời 16 câu hỏi phân tích nghiệp vụ** về hiệu suất kinh doanh, thị hiếu thị trường và phân tích giá MMR.

> **⚠️ Lưu ý về dữ liệu:** `sellingprice` (giá bán) là giá giao dịch đấu giá — **không phải lợi nhuận**. Dataset không có dữ liệu về chi phí mua xe, chi phí vận hành hay chi phí khác. Chênh lệch `selling_price - mmr` là **độ lệch so với giá tham khảo thị trường**, không phải lợi nhuận thực tế.

---

## Dữ liệu đầu vào

**File:** `sell_car1.csv`  
**Kích thước:** ~24 MB, 161,673 bản ghi  
**Encoding:** UTF-8

| Cột | Kiểu | Ý nghĩa |
|---|---|---|
| `ID` | Integer | ID bản ghi |
| `year` | Integer | Năm sản xuất xe (1984–2015) |
| `make` | String | Hãng xe (92 hãng, Ford nhiều nhất với 26,331 xe) |
| `model` | String | Dòng xe |
| `trim` | String | Phiên bản/trim level |
| `body` | String | Kiểu dáng xe (42 loại) |
| `transmission` | String | Hộp số: `automatic` / `manual` |
| `vin` | String | Mã VIN (không dùng làm PK vì có 1,084 VIN trùng) |
| `state` | String | Bang (36 bang) |
| `condition` | Double | Tình trạng xe (thang 1–49; 2 outlier: 1234, 12333) |
| `odometer` | Double | Số km/miles đã đi |
| `color` | String | Màu ngoại thất (19 màu) |
| `interior` | String | Màu nội thất (16 màu) |
| `seller` | String | Tên người/tổ chức bán |
| `mmr` | Double | Giá thị trường tham khảo Manheim (USD) |
| `sellingprice` | Double | Giá bán thực tế tại đấu giá (USD) |
| `saledate` | Date | Ngày bán (định dạng YYYY-MM-DD) |
| `location` | String | Thành phố đấu giá (6 thành phố) |
| `country` | String | Quốc gia (5: USA, Germany, Australia, Canada, Italya) |

### Phát hiện từ phân tích dữ liệu thực tế

- **Không có giá trị null** trong CSV gốc (không cần xử lý null ở bronze).
- **Giá bán:** min=\$1, max=\$169,500, mean=\$12,722.
- **MMR:** min=\$25, max=\$176,000, mean=\$12,977.
- **Condition outliers:** 2 bản ghi có condition=1234 và 12333 (flagged, không xóa).
- **VIN trùng:** 1,084 VIN xuất hiện > 1 lần → xe tái đấu giá, VIN không phải PK.
- **"Italya"** là lỗi chính tả trong dữ liệu gốc (giữ nguyên, không tự sửa).

---

## Kiến trúc ETL

```
sell_car1.csv
      │
      ▼
┌─────────────────────────────┐
│       Bronze Layer          │  ← Đọc CSV nguyên vẹn, validate schema
│  data/bronze/ (Parquet)     │    Không xóa/sửa dữ liệu
└─────────────────────────────┘
      │
      ▼
┌─────────────────────────────┐
│       Silver Layer          │  ← Cast types, chuẩn hóa text,
│  data/silver/ (Parquet)     │    gắn DQ flags, log count
└─────────────────────────────┘
      │
      ▼
┌─────────────────────────────┐
│       Gold Layer            │  ← Star Schema (4 dims + 1 fact)
│  data/gold/ (Parquet)       │    Surrogate keys, computed metrics
└─────────────────────────────┘
      │
      ▼
┌─────────────────────────────┐
│   Business Analytics        │  ← 16 queries → reports/ (Parquet + charts)
│  reports/ (Parquet + PNG)   │
└─────────────────────────────┘
```

---

## Data Warehouse Design (Star Schema)

Mô hình dữ liệu Gold Layer được thiết kế theo chuẩn **Star Schema** (Lược đồ hình sao) tối ưu hóa cho hệ thống xử lý phân tích trực tuyến (**OLAP**). Bảng sự kiện trung tâm `Fact_Sales` được bao quanh bởi 4 bảng chiều phân tích `Dim_Date`, `Dim_Vehicle`, `Dim_Seller` và `Dim_Location`.

### 1. Sơ đồ Star Schema trực quan

![Star Schema Data Warehouse Design](docs/star_schema.png)

*Các định dạng sơ đồ khả dụng trong thư mục `docs/`:*
- 📄 **Mermaid Source:** [`docs/star_schema.mmd`](docs/star_schema.mmd) *(dễ dàng chỉnh sửa, tích hợp tài liệu CI/CD)*
- 🖼️ **Raster Image:** [`docs/star_schema.png`](docs/star_schema.png) *(ảnh độ phân giải cao cho báo cáo và slide)*
- 📐 **Vector Image:** [`docs/star_schema.svg`](docs/star_schema.svg) *(ảnh vector sắc nét, phóng to không vỡ hình)*

### 2. Mô tả vai trò các bảng

#### Bảng Fact trung tâm (`Fact_Sales`)
- **Vai trò:** Lưu trữ toàn bộ các sự kiện giao dịch đấu giá xe diễn ra trong thực tế. Là nơi hội tụ các khóa ngoại kết nối tới các chiều phân tích và chứa các độ đo số học (measures) định lượng cho toàn bộ hệ thống phân tích.
- **Khóa chính:** `sales_key` (Surrogate Key, tự tăng bằng `monotonically_increasing_id`).
- **Khóa ngoại:** `date_key`, `vehicle_key`, `seller_key`, `location_key`.
- **Độ đo & chỉ số:** `selling_price`, `mmr`, `price_difference`, `price_difference_pct`, `sales_count`, cùng 2 chỉ số thực nghiệm là `condition` và `odometer`.

#### Các bảng Dimension
| Bảng Dimension | Vai trò & Ý nghĩa nghiệp vụ | Các thuộc tính chính |
|---|---|---|
| **`Dim_Date`** | Quản lý trục thời gian của phiên đấu giá. Cho phép phân tích biến động thị trường theo chu kỳ ngày, tháng, quý, năm và tính thời vụ. | `date_key` (PK dạng YYYYMMDD), `sale_date`, `day`, `month`, `month_name`, `quarter`, `year` |
| **`Dim_Vehicle`** | Chuẩn hóa toàn bộ thông số kỹ thuật xe. Tập hợp các dòng xe duy nhất theo tổ hợp hãng, dòng xe, phiên bản, kiểu dáng, hộp số, màu sắc và năm sản xuất. | `vehicle_key` (PK), `make`, `model`, `trim`, `body`, `transmission`, `manufacture_year`, `color`, `interior` |
| **`Dim_Seller`** | Quản lý danh mục người gửi bán hoặc các đơn vị/đại lý thanh lý đội xe (rental, leasing, dealerships). Giúp đánh giá uy tín và quy mô của các đối tác nguồn cung. | `seller_key` (PK), `seller_name` |
| **`Dim_Location`** | Phân cấp vị trí địa lý của trung tâm tổ chức phiên đấu giá. Giúp đánh giá sự chênh lệch giá và thị hiếu giữa các vùng lãnh thổ và quốc gia. | `location_key` (PK), `state`, `location` (thành phố), `country` |

### 3. Khóa chính (PK) & Khóa ngoại (FK)

- **Primary Key (PK) độc lập:**
  - Tất cả các bảng Dimension đều sử dụng **Surrogate Key kiểu số nguyên** thay vì Natural Key từ hệ thống nguồn. Điều này tách biệt thiết kế Data Warehouse khỏi sự thay đổi của hệ thống nguồn (OLTP decoupling), tăng tốc độ join qua các khóa số nguyên, và sẵn sàng cho việc mở rộng theo chuẩn SCD (Slowly Changing Dimensions).
  - Bảng `Dim_Date` sử dụng surrogate key có ý nghĩa dạng `YYYYMMDD` (ví dụ: `20150115`), vừa làm khóa chính vừa hỗ trợ partition pruning tức thì mà không cần ép kiểu ngày tháng.
- **Foreign Key (FK) & Tính toàn vẹn quan hệ (Referential Integrity):**
  - Mối quan hệ giữa mỗi Dimension và `Fact_Sales` luôn là quan hệ **`1:N`**: Một ngày, một loại xe, một người bán hoặc một địa điểm có thể phát sinh nhiều giao dịch bán đấu giá (`Fact_Sales`).
  - **Sentinel Record Pattern (`Unknown Key = -1`):** Để bảo toàn 100% dữ liệu giao dịch và không bao giờ để sót bản ghi khi thực hiện join, mỗi Dimension đều chứa sẵn bản ghi sentinel `-1` mang giá trị `"Unknown"`. Nếu bản ghi ở tầng Silver có giá trị bị khuyết hoặc chưa xác định, khóa ngoại trong `Fact_Sales` sẽ tự động trỏ về `-1` thay vì `NULL`. Kết quả kiểm thử thực tế trên 161,673 dòng đạt **0% Unknown Key** trên toàn bộ 4 khóa ngoại.

### 4. Grain của Fact_Sales

- **Grain (Độ hạt):** Một dòng duy nhất trong `Fact_Sales` đại diện cho **chính xác một giao dịch đấu giá xe đã hoàn tất tại một địa điểm vào một ngày cụ thể**.
- **Tính nguyên tử (Atomic Grain):** Đây là mức độ chi tiết nguyên tử cao nhất của nghiệp vụ đấu giá, không qua bất kỳ khâu tổng hợp (aggregation) trước nào. Nhờ đó, người dùng có thể linh hoạt tổng hợp dữ liệu lên bất kỳ cấp bậc thời gian (ngày, tháng, quý) hoặc bất kỳ chiều phân tích nào (hãng xe, người bán, bang, quốc gia) mà không làm biến dạng số liệu gốc.

### 5. Ý nghĩa các độ đo (Measures)

| Measure | Công thức / Định nghĩa | Ý nghĩa nghiệp vụ |
|---|---|---|
| `selling_price` | Giá bán thực tế (USD) | Giá bán gõ búa cuối cùng tại phiên đấu giá. **Lưu ý:** Đây là tổng giá trị giao dịch, không đại diện cho lợi nhuận của người bán hay nhà đấu giá. |
| `mmr` | Manheim Market Report (USD) | Giá tham chiếu thị trường bán buôn Manheim tại thời điểm giao dịch, phản ánh giá trị thị trường trung bình của xe cùng năm, hãng, dòng và tình trạng. |
| `price_difference` | `selling_price - mmr` | Chênh lệch tuyệt đối giữa giá bán thực tế và giá tham khảo thị trường. Dương nghĩa là bán vượt giá thị trường, âm nghĩa là bán dưới giá tham khảo. |
| `price_difference_pct` | `((selling_price - mmr) / mmr) * 100` | Phần trăm chênh lệch tương đối so với giá thị trường tham khảo (chỉ tính khi `mmr > 0`). |
| `sales_count` | Hằng số `1` cho mỗi dòng | Thước đo có tính chất cộng dồn hoàn toàn (fully additive measure), cho phép tính tổng số lượng xe bán (`SUM(sales_count)`) nhanh chóng trong Spark SQL mà không cần dùng `COUNT(DISTINCT)`. |

### 6. Cách Star Schema tối ưu hóa truy vấn OLAP

1. **Giảm thiểu số bước Join (Single-Hop Star Join):**
   - Khác với mô hình Snowflake chuẩn hóa nhiều tầng dẫn đến join phức tạp và tốn kém, Star Schema chỉ yêu cầu đúng **1 bước join trực tiếp** giữa `Fact_Sales` và bất kỳ Dimension nào cần tra cứu. Trong Apache Spark, điều này giúp tối ưu hóa Shuffle Partition và cho phép Spark Optimizer áp dụng **Broadcast Hash Join** với các bảng Dimension nhỏ gọn (`dim_date`: 73 rows, `dim_seller`: 7,756 rows, `dim_location`: 1,007 rows).
2. **Hỗ trợ toàn diện các thao tác phân tích OLAP đa chiều:**
   - **Slice & Dice:** Trích xuất nhanh dữ liệu của một hãng xe tại một thị trường cụ thể (ví dụ: `Dim_Vehicle.make = 'Toyota'` VÀ `Dim_Location.country = 'USA'`).
   - **Roll-up & Drill-down:** Thu phóng linh hoạt doanh thu và số lượng xe từ cấp độ Ngày $\leftrightarrow$ Tháng $\leftrightarrow$ Quý $\leftrightarrow$ Năm thông qua hệ thống phân cấp thời gian có sẵn trong `Dim_Date`.
   - **Pivot:** Dễ dàng tạo bảng chéo đối sánh giữa Kiểu dáng xe (`Dim_Vehicle.body`) và Mức độ chênh lệch giá so với MMR.
3. **Tận dụng định dạng lưu trữ cột Parquet:**
   - Fact_Sales và các Dimension được ghi theo định dạng Parquet với cơ chế nén Snappy. Khi chạy các câu hỏi phân tích chỉ cần một vài cột (ví dụ: Q04 chỉ cần `make`, `selling_price`), Spark chỉ đọc đúng các cột đó từ ổ đĩa (Column Pruning) và tận dụng Min/Max index để bỏ qua các khối dữ liệu không khớp (Predicate Pushdown).

---

## Quy tắc làm sạch (Silver Layer)

| Quy tắc | Hành động |
|---|---|
| Rename columns | `ID→source_id`, `sellingprice→selling_price`, `saledate→sale_date` |
| Cast types | year→INT, condition/odometer/mmr/selling_price→DOUBLE, sale_date→TIMESTAMP |
| Title-case | make, model, body, color, interior, location, country |
| Lowercase | state, vin, transmission |
| Trim + collapse spaces | Tất cả text columns |
| Empty string → NULL | Tất cả text columns |
| Flag condition outliers | condition > 50 hoặc < 1 (2 bản ghi) — chỉ flag, không xóa |
| Flag null prices | selling_price hoặc mmr là NULL — chỉ flag |
| Flag negative odometer | chỉ flag, không xóa |
| Flag year outliers | year < 1980 hoặc > 2030 — chỉ flag |
| **Không xóa bản ghi** | Mọi bản ghi giữ nguyên qua Silver Layer |

---

## Câu hỏi phân tích nghiệp vụ

### Hiệu suất kinh doanh
| # | Câu hỏi |
|---|---|
| Q01 | Tổng giá trị giao dịch theo tháng, quý, năm |
| Q02 | Số lượng xe bán theo tháng |
| Q03 | Giá bán trung bình theo hãng xe |
| Q04 | Top 10 hãng xe có tổng giá trị giao dịch cao nhất |
| Q05 | Top 10 người bán theo doanh thu giao dịch và số lượng |
| Q06 | Xu hướng giá bán theo thời gian (theo tháng) |

### Thị hiếu thị trường
| # | Câu hỏi |
|---|---|
| Q07 | Top 10 dòng xe được giao dịch nhiều nhất |
| Q08 | Phân tích thị hiếu theo kiểu dáng xe (body style) |
| Q09 | Phân tích màu xe phổ biến (ngoại & nội thất) |
| Q10 | So sánh giá bán theo tình trạng xe (condition 1–49) |
| Q11 | Phân tích mối quan hệ giữa odometer và selling_price |

### Phân tích giá MMR
| # | Câu hỏi |
|---|---|
| Q12 | So sánh selling_price với mmr theo tháng |
| Q13 | Hãng xe có giá bán thực tế cao hơn MMR nhiều nhất |
| Q14 | Dòng xe thường bán thấp hơn MMR (min 20 giao dịch) |
| Q15 | Chênh lệch giá bán/MMR theo tình trạng xe |
| Q16 | Tỷ lệ giao dịch bán cao hơn / bằng / thấp hơn MMR |

---

## Hệ thống Phân tích Đa chiều OLAP (Online Analytical Processing)

Module [`src/olap.py`](src/olap.py) cung cấp công cụ phân tích dữ liệu đa chiều tốc độ cao trên nền tảng **Star Schema** (Gold Layer) bằng **Spark SQL**.

### 1. Khái niệm OLAP trong bài toán phân tích đấu giá xe

Trong hệ thống này, **OLAP** là phương thức phân tích cho phép trích xuất linh hoạt các góc nhìn kinh doanh từ hơn 160.000 giao dịch đấu giá xe cũ. Thay vì chỉ xem các báo cáo phẳng cố định, OLAP cho phép nhà quản trị xoay chuyển các chiều dữ liệu (Thời gian, Hãng xe, Người bán, Địa lý) và điều chỉnh mức độ chi tiết từ tổng quan vĩ mô đến từng giao dịch vi mô.

### 2. Vai trò của Star Schema đối với hiệu năng OLAP

- **Single-Hop Star Join:** Bảng trung tâm `Fact_Sales` chứa các khóa ngoại số học kết nối trực tiếp đến từng Dimension (`Dim_Date`, `Dim_Vehicle`, `Dim_Seller`, `Dim_Location`). Mọi truy vấn OLAP chỉ cần đúng 1 bước join duy nhất.
- **Tận dụng Broadcast Hash Join:** Trong Apache Spark, các bảng Dimension có dung lượng nhỏ (`Dim_Date`: 73 dòng, `Dim_Location`: 1.007 dòng, `Dim_Seller`: 7.756 dòng) được tự động broadcast tới các executor, loại bỏ hoàn toàn chi phí Shuffle Partition đắt đỏ.
- **Pruning & Vectorization:** Lưu trữ Parquet kết hợp Star Schema giúp Spark SQL áp dụng cơ chế đọc cột (Column Pruning) và đẩy điều kiện lọc xuống tầng lưu trữ (Predicate Pushdown).

### 3. Các thao tác OLAP cốt lõi đã triển khai

| Thao tác | Bản chất kỹ thuật | Ứng dụng nghiệp vụ thực tế | Hàm API tương ứng |
|---|---|---|---|
| **Roll-up** | Tổng hợp dữ liệu từ mức chi tiết lên mức cao hơn theo cây phân cấp. Hỗ trợ cú pháp Spark SQL `GROUP BY ROLLUP()`. | Xem tổng giá trị giao dịch, số lượng xe và giá trung bình từ Ngày $\rightarrow$ Tháng $\rightarrow$ Quý $\rightarrow$ Năm. | `rollup_sales_by_year()`, `rollup_sales_by_quarter()`, `rollup_sales_by_month()`, `rollup_sales_by_time_hierarchy()` |
| **Drill-down** | Đi sâu từ số liệu tổng quan xuống chi tiết từng cấp con. | Từ doanh số Năm 2015 xem chi tiết từng Quý; từ Quý 1 xem từng Tháng; từ Hãng xe (Ford) xem các Dòng xe (F-150, Focus) và Phiên bản (Trim/Body). | `drilldown_sales_by_time()`, `drilldown_sales_by_vehicle()`, `drilldown_sales_by_geography()`, `drilldown_sales_by_seller()` |
| **Slice** | Cắt lát dữ liệu bằng cách cố định giá trị trên một chiều phân tích duy nhất. | Phân tích toàn bộ thị trường khi chỉ xét hãng xe `BMW` hoặc chỉ xét các giao dịch trong năm `2015`. | `slice_sales(dimension, value)` |
| **Dice** | Đổ xí ngầu: Lọc đồng thời theo một tập hợp nhiều điều kiện trên các chiều khác nhau (tham số hóa an toàn, chống SQL injection). | Tìm các giao dịch xe `Toyota` tại bang `ca`, năm `2015`, với mức giá trong khoảng `$5,000` đến `$25,000`. | `dice_sales(filters)` |
| **Pivot** | Xoay chiều phân tích chéo 2 chiều (Cross-tabulation matrix) sử dụng Spark DataFrame `pivot()`. | Bảng ma trận: Hãng xe $\times$ Năm; Kiểu dáng $\times$ Năm; Hãng xe $\times$ Hạng tình trạng xe (Condition Tiers); Bang $\times$ Hãng xe. | `pivot_make_by_year()`, `pivot_body_by_year()`, `pivot_make_by_condition()`, `pivot_state_by_make()` |
| **Advanced OLAP** | Xếp hạng Window functions, tỷ trọng thị phần và đối sánh giá MMR. | Xếp hạng hãng xe từng năm bằng `DENSE_RANK() OVER (PARTITION BY year)`; Tính thị phần kiểu dáng xe bằng `OVER ()`; Đánh giá tỷ lệ giao dịch bán cao/thấp hơn giá tham khảo MMR. | `get_top_makes()`, `get_top_models()`, `analyze_sellingprice_vs_mmr()`, `rank_makes_by_year_window()`, `analyze_body_style_market_share()` |

### 4. Kết quả thực tế tiêu biểu từ dữ liệu đấu giá

Dưới đây là một số phát hiện rút ra từ 21 truy vấn OLAP chạy trên dữ liệu thực tế:

#### A. Roll-up theo thời gian
- **Năm 2014:** 45.809 giao dịch — Tổng giá trị: **$533.265.116 USD** — Giá bán trung bình: **$11.641 USD**.
- **Năm 2015:** 115.864 giao dịch — Tổng giá trị: **$1.523.495.147 USD** — Giá bán trung bình: **$13.149 USD**.
- **Toàn bộ dataset:** 161.673 giao dịch — Tổng giá trị: **$2.056.760.263 USD** (hơn 2 tỷ USD) — Giá trung bình: **$12.721 USD**.

#### B. Pivot Ma trận: Hãng xe theo Năm (Tổng giá trị giao dịch USD)
| Hãng xe | Doanh thu 2014 | Doanh thu 2015 | Tổng cộng |
|---|---|---|---|
| **Ford** | $72.927.574 | $277.203.009 | **$350.130.583** |
| **Chevrolet** | $53.926.497 | $146.961.450 | **$200.887.947** |
| **Nissan** | $42.056.884 | $117.063.887 | **$159.120.771** |
| **Toyota** | $39.474.651 | $92.544.438 | **$132.019.089** |
| **BMW** | $35.347.180 | $81.708.626 | **$117.055.806** |

#### C. Thị phần Kiểu dáng xe (Body Style Market Share)
- **Sedan:** 87.204 xe (**53,94%** số lượng) — Tổng giá trị: $947,5M (**46,07%** giá trị) — Giá TB: $10.865 USD.
- **SUV:** 55.031 xe (**34,04%** số lượng) — Tổng giá trị: $819,1M (**39,83%** giá trị) — Giá TB: $14.885 USD.

#### D. Đối sánh Giá bán thực tế vs MMR (Thị trường bán sỉ Manheim)
- **54,0%** xe bán **thấp hơn** giá tham khảo MMR (chênh lệch trung bình -$1.254 USD).
- **44,1%** xe bán **cao hơn** giá tham khảo MMR (chênh lệch trung bình +$958 USD).
- **1,9%** xe bán **bằng đúng** giá tham khảo MMR.

---

## Cài đặt & Chạy

### Yêu cầu

- Python 3.10 – 3.13 (đã kiểm tra 3.13; PySpark 3.5.3 lỗi trên 3.14)
- Java 11+ (OpenJDK 21 đã được kiểm tra)
- PySpark 3.5.x

### Cài đặt dependencies

```bash
pip install -r requirements.txt
```

### Chạy Pipeline chính (`main.py`)

Hỗ trợ tham số `--stage` linh hoạt:

```bash
# 1. Chạy TOÀN BỘ pipeline (Bronze -> Silver -> Gold -> Business Analytics -> OLAP Suite)
python3 -m src.main

# 2. Hoặc chỉ chạy riêng khối OLAP Engine trên Gold Layer đã có:
python3 -m src.main --stage olap

# 3. Hoặc chỉ chạy tầng ETL (Bronze -> Silver -> Gold):
python3 -m src.main --stage etl

# 4. Hoặc chỉ chạy 16 câu hỏi Business Analytics:
python3 -m src.main --stage analytics

# 5. Hoặc chỉ xuất dữ liệu Gold cho web demo (cần chạy ETL trước):
python3 -m src.main --stage web
```

### Chạy OLAP CLI chuyên biệt (`olap.py`)

Module `src/olap.py` tích hợp sẵn CLI cho phép chạy từng thao tác phân tích cụ thể:

```bash
# Chạy và xuất tất cả 21 báo cáo OLAP sang CSV:
python3 -m src.olap --all

# Chạy theo nhóm thao tác:
python3 -m src.olap --op rollup
python3 -m src.olap --op pivot
python3 -m src.olap --op advanced

# Khoan sâu (Drill-down):
python3 -m src.olap --op drilldown --year 2015 --quarter 1
python3 -m src.olap --op drilldown --make Ford
python3 -m src.olap --op drilldown --country Usa --state ca

# Cắt lát (Slice):
python3 -m src.olap --op slice --make BMW
python3 -m src.olap --op slice --year 2015

# Đổ xí ngầu (Dice đa chiều):
python3 -m src.olap --op dice --year 2015 --make Toyota --state ca --min-price 5000 --max-price 25000

# Chạy một truy vấn đặt tên cụ thể:
python3 -m src.olap --query sales_by_year
python3 -m src.olap --query make_year_pivot
python3 -m src.olap --query sellingprice_vs_mmr
```

### Chạy Unit Tests

Bộ test gồm 39 test Python (17 ETL/Cleaning, 18 OLAP, 2 fact bổ sung, 2 xuất dữ liệu web) và 6 test JavaScript cho công cụ định giá:

```bash
# Chạy toàn bộ test suite
python3 -m pytest tests/ -v

# Hoặc chỉ chạy kiểm thử OLAP
python3 -m pytest tests/test_olap.py -v

# Kiểm thử công cụ định giá của web demo (cần Node.js 18+)
node --test tests/valuation.test.js
```

---

## Web demo

Mở `web-demo/index.html` bằng trình duyệt, không cần cài đặt hay kết nối mạng. Web dùng đủ 161.673 giao dịch xuất từ Gold Layer và có hai công cụ ứng dụng:

- **Tra cứu giá xe:** ước tính giá từ 20 xe tương tự có số miles gần nhất, và đánh giá giá đang chào là rẻ, hợp lý hay đắt.
- **So sánh người bán:** xếp hạng người bán theo chênh lệch giữa giá bán và MMR.

Chi tiết trong [`web-demo/README.md`](web-demo/README.md).

---

## Kết quả đầu ra

```
data/
├── bronze/vehicle_sales_bronze/     ← Raw CSV → Parquet (161,673 rows)
├── silver/vehicle_sales_silver/     ← Cleaned Parquet với DQ flags
└── gold/
    ├── dim_date/                    ← Dimension ngày (73 rows)
    ├── dim_vehicle/                 ← Dimension xe (68,653 rows)
    ├── dim_seller/                  ← Dimension người bán (7,756 rows)
    ├── dim_location/                ← Dimension địa điểm (1,007 rows)
    ├── fact_sales/                  ← Fact table chính (161,673 rows, 0% unknown keys)
    ├── fact_monthly_market_summary/ ← Aggregate Fact tháng × hãng (224 rows)
    └── fact_vehicle_reauction/      ← Snapshot Fact VIN tái đấu giá (1,084 rows)

reports/
├── Q01_monthly_revenue/             ← 16 Business Queries (Parquet + PNG)
├── Q01-Q16_*.png                    ← 10 biểu đồ trực quan hóa Matplotlib
└── olap/                            ← 21 bảng kết quả OLAP (CSV xem Excel trực tiếp)
    ├── sales_by_year/               ← Roll-up Năm (+ sales_by_year.csv)
    ├── sales_by_quarter/            ← Roll-up Quý (+ sales_by_quarter.csv)
    ├── sales_by_month/              ← Roll-up Tháng (+ sales_by_month.csv)
    ├── sales_time_hierarchy/        ← Multi-level ROLLUP (+ sales_time_hierarchy.csv)
    ├── drilldown_ford_models/       ← Drill-down Model (+ drilldown_ford_models.csv)
    ├── drilldown_time_2015_q1/      ← Drill-down Quý 1/2015 (+ drilldown_time_2015_q1.csv)
    ├── drilldown_usa_states/        ← Drill-down Bang USA (+ drilldown_usa_states.csv)
    ├── slice_make_bmw/              ← Slice Make = BMW (+ slice_make_bmw.csv)
    ├── slice_year_2015/             ← Slice Year = 2015 (+ slice_year_2015.csv)
    ├── dice_toyota_ca_2015/         ← Dice đa chiều (+ dice_toyota_ca_2015.csv)
    ├── make_year_pivot/             ← Pivot Hãng x Năm (+ make_year_pivot.csv)
    ├── body_year_pivot/             ← Pivot Kiểu dáng x Năm (+ body_year_pivot.csv)
    ├── make_condition_pivot/        ← Pivot Hãng x Tình trạng (+ make_condition_pivot.csv)
    ├── state_make_pivot/            ← Pivot Bang x Hãng (+ state_make_pivot.csv)
    ├── top_makes/                   ← Top 10 Hãng xe (+ top_makes.csv)
    ├── top_models/                  ← Top 10 Dòng xe (+ top_models.csv)
    ├── sellingprice_vs_mmr/         ← Đối sánh MMR (+ sellingprice_vs_mmr.csv)
    ├── price_diff_by_make/          ← Độ lệch MMR theo Hãng (+ price_diff_by_make.csv)
    ├── body_style_market_share/     ← Thị phần Kiểu dáng (+ body_style_market_share.csv)
    ├── annual_make_ranking/         ← Xếp hạng Window Function (+ annual_make_ranking.csv)
    └── seller_performance/          ← Hiệu suất người bán (+ seller_performance.csv)
```

---

## Giới hạn dữ liệu

1. **`selling_price` ≠ lợi nhuận.** Đây là giá bán tại phiên đấu giá. Không có dữ liệu về giá mua vào, chi phí vận hành, chi phí đại lý hay bất kỳ chi phí nào khác.

2. **`price_difference = selling_price - mmr` ≠ lợi nhuận.** Đây là độ lệch so với giá tham khảo thị trường Manheim. MMR là giá tham chiếu bán buôn — một xe bán cao hơn MMR không có nghĩa là có lời.

3. **"Italya"** xuất hiện trong cột `country` — có thể là lỗi nhập liệu cho "Italy". Dữ liệu được giữ nguyên; không tự sửa.

4. **Condition thang điểm:** Có 2 giá trị bất thường (1234, 12333). Các bản ghi này được flag (`dq_condition_outlier=True`) và giữ lại để phân tích thêm.

5. **VIN không phải khóa duy nhất:** 1,084 VIN xuất hiện nhiều lần, có thể do xe tái đấu giá hoặc lỗi dữ liệu.

6. **Không so sánh tăng trưởng 2014 với 2015.** Năm 2014 gần như chỉ có tháng 12 (45,632 trên 45,809 giao dịch); năm 2015 chỉ đến ngày 06/03.

7. **Quốc gia và thành phố không khớp nhau.** Mỗi thành phố đều xuất hiện ở cả 5 quốc gia (ví dụ Miami thuộc Germany), nên không dùng hai cột này để kết luận.

8. **`condition` có vẻ gộp hai thang điểm** (1–5 và 11–49, không có giá trị 6–10). Web demo tách nhóm 1–5 riêng.

---

## Cấu trúc project

```
vehicle-auction-analytics/
├── data/
│   ├── raw/           ← Đặt CSV tại đây (hoặc tại project root)
│   ├── bronze/        ← Bronze Parquet (auto-generated)
│   ├── silver/        ← Silver Parquet (auto-generated)
│   └── gold/          ← Gold Star Schema Parquet (auto-generated)
├── docs/
│   ├── star_schema.mmd    ← Sơ đồ Star Schema (Mermaid editable source)
│   ├── star_schema.png    ← Ảnh sơ đồ Star Schema (báo cáo, README)
│   └── star_schema.svg    ← Ảnh vector Star Schema (phóng to không vỡ)
├── src/
│   ├── __init__.py
│   ├── config.py          ← Cấu hình đường dẫn, thông số
│   ├── spark_session.py   ← SparkSession factory
│   ├── ingestion.py       ← Bronze Layer
│   ├── cleaning.py        ← Silver Layer
│   ├── dimensions.py      ← Gold: 4 dimension tables
│   ├── fact_sales.py      ← Gold: Fact_Sales table
│   ├── data_warehouse.py  ← Gold orchestrator
│   ├── analytics.py       ← 16 business analytics queries
│   ├── fact_additional.py ← Gold: 2 bảng fact bổ sung
│   ├── export_web.py      ← Xuất Gold Layer cho web demo
│   ├── olap.py            ← OLAP Engine (Roll-up, Drill-down, Slice, Dice, Pivot)
│   └── main.py            ← Pipeline entry point
├── tests/
│   ├── test_cleaning.py   ← Unit tests: Data Cleaning & Star Schema (17 test cases)
│   ├── test_olap.py       ← Unit tests: OLAP Operations (18 test cases)
│   ├── test_additional_facts.py ← Unit tests: 2 bảng fact bổ sung
│   ├── test_export_web.py ← Unit tests: xuất dữ liệu web
│   └── valuation.test.js  ← Unit tests: công cụ định giá (Node.js)
├── web-demo/              ← Giao diện web (mở index.html)
├── notebooks/             ← Jupyter notebooks (tùy chọn)
├── reports/               ← Query results + charts (auto-generated)
│   └── olap/              ← 21 bảng kết quả OLAP dạng CSV (xem Excel)
├── requirements.txt
├── README.md
└── .gitignore
```

