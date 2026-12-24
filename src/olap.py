"""
olap.py - Online Analytical Processing (OLAP) module for Vehicle Auction Analytics.

This module provides multi-dimensional OLAP analysis on top of the Star Schema
(Fact_Sales + Dimensions: Dim_Date, Dim_Vehicle, Dim_Seller, Dim_Location)
using Spark SQL.

OLAP Operations Implemented:
  1. Roll-up     - Aggregate from day -> month -> quarter -> year
  2. Drill-down  - Navigate from summary to granular details (time, vehicle, geo, seller)
  3. Slice       - Filter on a single dimension
  4. Dice        - Filter across multiple dimensions simultaneously
  5. Pivot       - Multi-dimensional cross-tabulation
  6. Advanced    - Top N rankings, Window functions, Market share, MMR deviation analysis

Terminology Notice:
  - `selling_price` is the actual transaction price at auction, NOT profit.
  - `total_transaction_value` = SUM(selling_price), NOT net profit.
  - `price_difference` = selling_price - mmr (deviation from Manheim Market Report).
"""

import argparse
import logging
import os
import shutil
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional

from pyspark.sql import DataFrame, SparkSession
from pyspark.sql import functions as F
from pyspark.sql.window import Window

from src import config
from src.spark_session import get_spark, stop_spark

logger = logging.getLogger(__name__)


# ═══════════════════════════════════════════════════════════════════════════════
# 1. View Registration & Schema Initialization
# ═══════════════════════════════════════════════════════════════════════════════

def init_olap_views(spark: SparkSession) -> Dict[str, DataFrame]:
    """
    Read Parquet tables from the Gold Layer and register them as temporary views
    for Spark SQL querying.

    Views registered:
      - `dim_date`
      - `dim_vehicle`
      - `dim_seller`
      - `dim_location`
      - `fact_sales`
      - `v_sales_star` (denormalized Star Schema view for fast joins)

    Returns
    -------
    dict
        Mapping of table names to their underlying DataFrames.
    """
    logger.info("[OLAP] Loading Gold Layer Parquet tables...")
    tables = {
        "dim_date": config.GOLD_DIM_DATE,
        "dim_vehicle": config.GOLD_DIM_VEHICLE,
        "dim_seller": config.GOLD_DIM_SELLER,
        "dim_location": config.GOLD_DIM_LOCATION,
        "fact_sales": config.GOLD_FACT_SALES,
    }

    dfs = {}
    for view_name, path in tables.items():
        if not Path(path).exists():
            raise FileNotFoundError(
                f"[OLAP] Gold layer table '{view_name}' not found at: {path}. "
                f"Please run the ETL pipeline first (python3 -m src.main)."
            )
        df = spark.read.parquet(path)
        df.createOrReplaceTempView(view_name)
        dfs[view_name] = df
        logger.info("[OLAP] View registered: %s (%d rows)", view_name, df.count())

    optional_facts = {
        "fact_monthly_market_summary": config.GOLD_FACT_MONTHLY_SUMMARY,
        "fact_vehicle_reauction": config.GOLD_FACT_REAUCTION,
    }
    for view_name, path in optional_facts.items():
        if Path(path).exists():
            df = spark.read.parquet(path)
            df.createOrReplaceTempView(view_name)
            dfs[view_name] = df
            logger.info("[OLAP] Optional Fact View registered: %s (%d rows)", view_name, df.count())

    # Create a comprehensive joined view for dimensional operations
    spark.sql("""
        CREATE OR REPLACE TEMP VIEW v_sales_star AS
        SELECT
            f.sales_key,
            f.source_id,
            f.date_key,
            d.sale_date,
            d.day,
            d.month,
            d.month_name,
            d.quarter,
            d.year AS sale_year,
            f.vehicle_key,
            v.make,
            v.model,
            v.trim,
            v.body,
            v.transmission,
            v.manufacture_year,
            v.color,
            v.interior,
            f.seller_key,
            s.seller_name,
            f.location_key,
            l.state,
            l.location,
            l.country,
            f.condition,
            f.odometer,
            f.mmr,
            f.selling_price,
            f.price_difference,
            f.price_difference_pct,
            f.sales_count
        FROM fact_sales f
        LEFT JOIN dim_date d ON f.date_key = d.date_key
        LEFT JOIN dim_vehicle v ON f.vehicle_key = v.vehicle_key
        LEFT JOIN dim_seller s ON f.seller_key = s.seller_key
        LEFT JOIN dim_location l ON f.location_key = l.location_key
    """)
    logger.info("[OLAP] View registered: v_sales_star (Star Schema Joined View)")
    return dfs


# ═══════════════════════════════════════════════════════════════════════════════
# 2. Roll-up Operations (Tổng hợp dữ liệu theo trục thời gian)
# ═══════════════════════════════════════════════════════════════════════════════

def rollup_sales_by_year(spark: SparkSession) -> DataFrame:
    """
    Roll-up: Tổng giá trị giao dịch, số lượng xe và giá trung bình theo Năm.
    """
    query = """
        SELECT
            d.year,
            SUM(f.selling_price) AS total_transaction_value,
            SUM(f.sales_count) AS transaction_count,
            ROUND(AVG(f.selling_price), 2) AS avg_selling_price
        FROM fact_sales f
        JOIN dim_date d ON f.date_key = d.date_key
        WHERE d.year IS NOT NULL AND d.date_key != -1
        GROUP BY d.year
        ORDER BY d.year
    """
    return spark.sql(query)


def rollup_sales_by_quarter(spark: SparkSession) -> DataFrame:
    """
    Roll-up: Tổng giá trị giao dịch, số lượng xe và giá trung bình theo Quý.
    """
    query = """
        SELECT
            d.year,
            d.quarter,
            CONCAT(d.year, '-Q', d.quarter) AS period,
            SUM(f.selling_price) AS total_transaction_value,
            SUM(f.sales_count) AS transaction_count,
            ROUND(AVG(f.selling_price), 2) AS avg_selling_price
        FROM fact_sales f
        JOIN dim_date d ON f.date_key = d.date_key
        WHERE d.year IS NOT NULL AND d.quarter IS NOT NULL AND d.date_key != -1
        GROUP BY d.year, d.quarter
        ORDER BY d.year, d.quarter
    """
    return spark.sql(query)


def rollup_sales_by_month(spark: SparkSession) -> DataFrame:
    """
    Roll-up: Tổng giá trị giao dịch, số lượng xe và giá trung bình theo Tháng.
    """
    query = """
        SELECT
            d.year,
            d.quarter,
            d.month,
            d.month_name,
            CONCAT(d.year, '-', LPAD(d.month, 2, '0')) AS period,
            SUM(f.selling_price) AS total_transaction_value,
            SUM(f.sales_count) AS transaction_count,
            ROUND(AVG(f.selling_price), 2) AS avg_selling_price
        FROM fact_sales f
        JOIN dim_date d ON f.date_key = d.date_key
        WHERE d.year IS NOT NULL AND d.month IS NOT NULL AND d.date_key != -1
        GROUP BY d.year, d.quarter, d.month, d.month_name
        ORDER BY d.year, d.month
    """
    return spark.sql(query)


def rollup_sales_by_time_hierarchy(spark: SparkSession) -> DataFrame:
    """
    Roll-up đa cấp độ (Multi-level Rollup): Sử dụng Spark SQL GROUP BY ROLLUP
    để tính toán đồng thời tổng phụ theo Tháng, Quý, Năm và Tổng toàn bộ.
    """
    query = """
        SELECT
            COALESCE(CAST(d.year AS STRING), 'ALL_YEARS') AS year,
            COALESCE(CONCAT('Q', d.quarter), 'ALL_QUARTERS') AS quarter,
            COALESCE(LPAD(d.month, 2, '0'), 'ALL_MONTHS') AS month,
            SUM(f.selling_price) AS total_transaction_value,
            SUM(f.sales_count) AS transaction_count,
            ROUND(AVG(f.selling_price), 2) AS avg_selling_price
        FROM fact_sales f
        JOIN dim_date d ON f.date_key = d.date_key
        WHERE d.date_key != -1
        GROUP BY ROLLUP(d.year, d.quarter, d.month)
        ORDER BY
            CASE WHEN year = 'ALL_YEARS' THEN 1 ELSE 0 END,
            year,
            CASE WHEN quarter = 'ALL_QUARTERS' THEN 1 ELSE 0 END,
            quarter,
            CASE WHEN month = 'ALL_MONTHS' THEN 1 ELSE 0 END,
            month
    """
    return spark.sql(query)


def rollup_avg_price_by_year(spark: SparkSession) -> DataFrame:
    """
    Roll-up: So sánh giá bán thực tế trung bình và giá MMR tham khảo theo Năm.
    """
    query = """
        SELECT
            d.year,
            ROUND(AVG(f.selling_price), 2) AS avg_selling_price,
            ROUND(AVG(f.mmr), 2) AS avg_mmr,
            ROUND(AVG(f.price_difference), 2) AS avg_price_difference,
            ROUND(AVG(f.price_difference_pct), 2) AS avg_price_diff_pct,
            SUM(f.sales_count) AS transaction_count
        FROM fact_sales f
        JOIN dim_date d ON f.date_key = d.date_key
        WHERE d.year IS NOT NULL AND d.date_key != -1
        GROUP BY d.year
        ORDER BY d.year
    """
    return spark.sql(query)


# ═══════════════════════════════════════════════════════════════════════════════
# 3. Drill-down Operations (Xem chi tiết từng cấp độ phân cấp)
# ═══════════════════════════════════════════════════════════════════════════════

def drilldown_sales_by_time(
    spark: SparkSession,
    year: Optional[int] = None,
    quarter: Optional[int] = None,
    month: Optional[int] = None,
) -> DataFrame:
    """
    Drill-down trục thời gian: Năm -> Quý -> Tháng -> Ngày.

    Parameters
    ----------
    year : int, optional
        Năm cần xem chi tiết (ví dụ: 2014, 2015).
    quarter : int, optional
        Quý cần xem chi tiết (1-4).
    month : int, optional
        Tháng cần xem chi tiết (1-12).
    """
    if year is None:
        # Level 1: Years overview
        return rollup_sales_by_year(spark)

    if quarter is None and month is None:
        # Level 2: Drill-down into Quarters of specified year
        query = f"""
            SELECT
                d.year,
                d.quarter,
                CONCAT(d.year, '-Q', d.quarter) AS period,
                SUM(f.selling_price) AS total_transaction_value,
                SUM(f.sales_count) AS transaction_count,
                ROUND(AVG(f.selling_price), 2) AS avg_selling_price
            FROM fact_sales f
            JOIN dim_date d ON f.date_key = d.date_key
            WHERE d.year = {int(year)} AND d.date_key != -1
            GROUP BY d.year, d.quarter
            ORDER BY d.quarter
        """
        return spark.sql(query)

    if month is None:
        # Level 3: Drill-down into Months of specified quarter
        q_filter = f"AND d.quarter = {int(quarter)}" if quarter else ""
        query = f"""
            SELECT
                d.year,
                d.quarter,
                d.month,
                d.month_name,
                CONCAT(d.year, '-', LPAD(d.month, 2, '0')) AS period,
                SUM(f.selling_price) AS total_transaction_value,
                SUM(f.sales_count) AS transaction_count,
                ROUND(AVG(f.selling_price), 2) AS avg_selling_price
            FROM fact_sales f
            JOIN dim_date d ON f.date_key = d.date_key
            WHERE d.year = {int(year)} {q_filter} AND d.date_key != -1
            GROUP BY d.year, d.quarter, d.month, d.month_name
            ORDER BY d.month
        """
        return spark.sql(query)

    # Level 4: Drill-down into specific Days of month
    query = f"""
        SELECT
            d.sale_date,
            d.year,
            d.month,
            d.day,
            SUM(f.selling_price) AS total_transaction_value,
            SUM(f.sales_count) AS transaction_count,
            ROUND(AVG(f.selling_price), 2) AS avg_selling_price
        FROM fact_sales f
        JOIN dim_date d ON f.date_key = d.date_key
        WHERE d.year = {int(year)} AND d.month = {int(month)} AND d.date_key != -1
        GROUP BY d.sale_date, d.year, d.month, d.day
        ORDER BY d.sale_date
    """
    return spark.sql(query)


def drilldown_sales_by_vehicle(
    spark: SparkSession,
    make: Optional[str] = None,
    model: Optional[str] = None,
    limit: int = 50,
) -> DataFrame:
    """
    Drill-down phân cấp xe: Hãng xe (Make) -> Dòng xe (Model) -> Phiên bản/Kiểu dáng (Trim & Body).

    Parameters
    ----------
    make : str, optional
        Hãng xe (ví dụ: 'Ford', 'Toyota', 'BMW').
    model : str, optional
        Dòng xe (ví dụ: 'F-150', 'Camry', '3 Series').
    limit : int, default 50
        Số lượng bản ghi tối đa trả về.
    """
    if make is None:
        # Level 1: All makes
        query = f"""
            SELECT
                v.make,
                SUM(f.sales_count) AS transaction_count,
                SUM(f.selling_price) AS total_transaction_value,
                ROUND(AVG(f.selling_price), 2) AS avg_selling_price
            FROM fact_sales f
            JOIN dim_vehicle v ON f.vehicle_key = v.vehicle_key
            WHERE v.make != 'Unknown' AND v.vehicle_key != -1
            GROUP BY v.make
            ORDER BY transaction_count DESC
            LIMIT {int(limit)}
        """
        return spark.sql(query)

    safe_make = make.replace("'", "''")

    if model is None:
        # Level 2: Drill-down to models of specified make
        query = f"""
            SELECT
                v.make,
                v.model,
                SUM(f.sales_count) AS transaction_count,
                SUM(f.selling_price) AS total_transaction_value,
                ROUND(AVG(f.selling_price), 2) AS avg_selling_price,
                ROUND(AVG(f.mmr), 2) AS avg_mmr
            FROM fact_sales f
            JOIN dim_vehicle v ON f.vehicle_key = v.vehicle_key
            WHERE LOWER(v.make) = LOWER('{safe_make}') AND v.vehicle_key != -1
            GROUP BY v.make, v.model
            ORDER BY transaction_count DESC
            LIMIT {int(limit)}
        """
        return spark.sql(query)

    # Level 3: Drill-down to trims and bodies of specified model
    safe_model = model.replace("'", "''")
    query = f"""
        SELECT
            v.make,
            v.model,
            v.trim,
            v.body,
            v.transmission,
            SUM(f.sales_count) AS transaction_count,
            SUM(f.selling_price) AS total_transaction_value,
            ROUND(AVG(f.selling_price), 2) AS avg_selling_price
        FROM fact_sales f
        JOIN dim_vehicle v ON f.vehicle_key = v.vehicle_key
        WHERE LOWER(v.make) = LOWER('{safe_make}')
          AND LOWER(v.model) = LOWER('{safe_model}')
          AND v.vehicle_key != -1
        GROUP BY v.make, v.model, v.trim, v.body, v.transmission
        ORDER BY transaction_count DESC
        LIMIT {int(limit)}
    """
    return spark.sql(query)


def drilldown_sales_by_geography(
    spark: SparkSession,
    country: Optional[str] = None,
    state: Optional[str] = None,
    limit: int = 50,
) -> DataFrame:
    """
    Drill-down phân cấp địa lý: Quốc gia (Country) -> Bang/Khu vực (State) -> Thành phố (Location).
    """
    if country is None:
        # Level 1: Countries
        query = f"""
            SELECT
                l.country,
                SUM(f.sales_count) AS transaction_count,
                SUM(f.selling_price) AS total_transaction_value,
                ROUND(AVG(f.selling_price), 2) AS avg_selling_price
            FROM fact_sales f
            JOIN dim_location l ON f.location_key = l.location_key
            WHERE l.country != 'Unknown' AND l.location_key != -1
            GROUP BY l.country
            ORDER BY transaction_count DESC
        """
        return spark.sql(query)

    safe_country = country.replace("'", "''")

    if state is None:
        # Level 2: States in country
        query = f"""
            SELECT
                l.country,
                l.state,
                SUM(f.sales_count) AS transaction_count,
                SUM(f.selling_price) AS total_transaction_value,
                ROUND(AVG(f.selling_price), 2) AS avg_selling_price
            FROM fact_sales f
            JOIN dim_location l ON f.location_key = l.location_key
            WHERE LOWER(l.country) = LOWER('{safe_country}') AND l.location_key != -1
            GROUP BY l.country, l.state
            ORDER BY transaction_count DESC
            LIMIT {int(limit)}
        """
        return spark.sql(query)

    # Level 3: Cities in state
    safe_state = state.replace("'", "''")
    query = f"""
        SELECT
            l.country,
            l.state,
            l.location,
            SUM(f.sales_count) AS transaction_count,
            SUM(f.selling_price) AS total_transaction_value,
            ROUND(AVG(f.selling_price), 2) AS avg_selling_price
        FROM fact_sales f
        JOIN dim_location l ON f.location_key = l.location_key
        WHERE LOWER(l.country) = LOWER('{safe_country}')
          AND LOWER(l.state) = LOWER('{safe_state}')
          AND l.location_key != -1
        GROUP BY l.country, l.state, l.location
        ORDER BY transaction_count DESC
        LIMIT {int(limit)}
    """
    return spark.sql(query)


def drilldown_sales_by_seller(
    spark: SparkSession,
    seller_name: str,
    limit: int = 50,
) -> DataFrame:
    """
    Drill-down: Xem các giao dịch cụ thể của một người bán / đại lý.
    """
    if not seller_name or not seller_name.strip():
        raise ValueError("[OLAP][Drill-down] seller_name must not be empty.")

    safe_seller = seller_name.strip().replace("'", "''")
    query = f"""
        SELECT
            f.source_id,
            d.sale_date,
            v.make,
            v.model,
            v.trim,
            v.body,
            f.condition,
            f.odometer,
            f.mmr,
            f.selling_price,
            f.price_difference,
            f.price_difference_pct,
            l.state,
            l.location
        FROM fact_sales f
        JOIN dim_seller s ON f.seller_key = s.seller_key
        JOIN dim_date d ON f.date_key = d.date_key
        JOIN dim_vehicle v ON f.vehicle_key = v.vehicle_key
        JOIN dim_location l ON f.location_key = l.location_key
        WHERE LOWER(s.seller_name) LIKE LOWER('%{safe_seller}%')
        ORDER BY d.sale_date DESC, f.selling_price DESC
        LIMIT {int(limit)}
    """
    return spark.sql(query)


# ═══════════════════════════════════════════════════════════════════════════════
# 4. Slice Operations (Lọc dữ liệu theo một chiều phân tích)
# ═══════════════════════════════════════════════════════════════════════════════

_ALLOWED_SLICE_DIMENSIONS = {
    "year": "d.year",
    "make": "v.make",
    "state": "l.state",
    "seller": "s.seller_name",
    "body": "v.body",
    "country": "l.country",
    "model": "v.model",
}


def slice_sales(
    spark: SparkSession,
    dimension: str,
    value: Any,
    aggregate: bool = True,
    limit: int = 50,
) -> DataFrame:
    """
    Slice: Cắt lát dữ liệu bằng cách cố định giá trị trên một chiều phân tích.

    Parameters
    ----------
    dimension : str
        Tên chiều: 'year', 'make', 'state', 'seller', 'body', 'country', 'model'.
    value : Any
        Giá trị cần lọc (ví dụ: 2015, 'Ford', 'ca', 'Sedan').
    aggregate : bool, default True
        Nếu True, trả về bảng tổng hợp. Nếu False, trả về chi tiết giao dịch.
    limit : int, default 50
    """
    dim_lower = dimension.strip().lower()
    if dim_lower not in _ALLOWED_SLICE_DIMENSIONS:
        raise ValueError(
            f"[OLAP][Slice] Dimension '{dimension}' not supported. "
            f"Allowed: {sorted(list(_ALLOWED_SLICE_DIMENSIONS.keys()))}"
        )

    col_expr = _ALLOWED_SLICE_DIMENSIONS[dim_lower]

    # Type validation and SQL parameter safety
    if dim_lower == "year":
        try:
            val_int = int(value)
            where_clause = f"{col_expr} = {val_int}"
        except (ValueError, TypeError):
            raise ValueError(f"[OLAP][Slice] Year value must be integer, got: {value}")
    elif dim_lower == "seller":
        safe_val = str(value).replace("'", "''").strip()
        where_clause = f"LOWER({col_expr}) LIKE LOWER('%{safe_val}%')"
    else:
        safe_val = str(value).replace("'", "''").strip()
        where_clause = f"LOWER({col_expr}) = LOWER('{safe_val}')"

    if aggregate:
        query = f"""
            SELECT
                '{dim_lower}' AS sliced_dimension,
                '{str(value).replace("'", "''")}' AS sliced_value,
                SUM(f.sales_count) AS transaction_count,
                SUM(f.selling_price) AS total_transaction_value,
                ROUND(AVG(f.selling_price), 2) AS avg_selling_price,
                ROUND(AVG(f.mmr), 2) AS avg_mmr,
                ROUND(AVG(f.price_difference), 2) AS avg_price_difference,
                ROUND(AVG(f.odometer), 1) AS avg_odometer,
                ROUND(AVG(f.condition), 1) AS avg_condition
            FROM fact_sales f
            JOIN dim_date d ON f.date_key = d.date_key
            JOIN dim_vehicle v ON f.vehicle_key = v.vehicle_key
            JOIN dim_seller s ON f.seller_key = s.seller_key
            JOIN dim_location l ON f.location_key = l.location_key
            WHERE {where_clause}
        """
    else:
        query = f"""
            SELECT
                f.source_id,
                d.sale_date,
                v.make,
                v.model,
                v.body,
                l.state,
                s.seller_name,
                f.selling_price,
                f.mmr,
                f.price_difference
            FROM fact_sales f
            JOIN dim_date d ON f.date_key = d.date_key
            JOIN dim_vehicle v ON f.vehicle_key = v.vehicle_key
            JOIN dim_seller s ON f.seller_key = s.seller_key
            JOIN dim_location l ON f.location_key = l.location_key
            WHERE {where_clause}
            ORDER BY f.selling_price DESC
            LIMIT {int(limit)}
        """
    return spark.sql(query)


# ═══════════════════════════════════════════════════════════════════════════════
# 5. Dice Operations (Lọc dữ liệu đồng thời trên nhiều chiều)
# ═══════════════════════════════════════════════════════════════════════════════

def dice_sales(
    spark: SparkSession,
    filters: Dict[str, Any],
    aggregate: bool = True,
    limit: int = 50,
) -> DataFrame:
    """
    Dice: Đổ xí ngầu - Lọc đồng thời theo một tập hợp nhiều điều kiện trên các chiều khác nhau.

    Supported filters:
      - year : int
      - make : str
      - model : str
      - body : str
      - state : str
      - country : str
      - seller : str
      - min_price : float
      - max_price : float
      - min_condition : float
      - max_condition : float
      - start_date : str (YYYY-MM-DD)
      - end_date : str (YYYY-MM-DD)

    Parameters
    ----------
    filters : dict
        Từ điển các điều kiện lọc.
    aggregate : bool, default True
        Nếu True, trả về tổng hợp thống kê. Nếu False, trả về chi tiết giao dịch.
    limit : int, default 50
    """
    conditions = ["1=1"]

    if "year" in filters and filters["year"] is not None:
        conditions.append(f"d.year = {int(filters['year'])}")

    if "make" in filters and filters["make"]:
        safe = str(filters["make"]).replace("'", "''").strip()
        conditions.append(f"LOWER(v.make) = LOWER('{safe}')")

    if "model" in filters and filters["model"]:
        safe = str(filters["model"]).replace("'", "''").strip()
        conditions.append(f"LOWER(v.model) = LOWER('{safe}')")

    if "body" in filters and filters["body"]:
        safe = str(filters["body"]).replace("'", "''").strip()
        conditions.append(f"LOWER(v.body) = LOWER('{safe}')")

    if "state" in filters and filters["state"]:
        safe = str(filters["state"]).replace("'", "''").strip()
        conditions.append(f"LOWER(l.state) = LOWER('{safe}')")

    if "country" in filters and filters["country"]:
        safe = str(filters["country"]).replace("'", "''").strip()
        conditions.append(f"LOWER(l.country) = LOWER('{safe}')")

    if "seller" in filters and filters["seller"]:
        safe = str(filters["seller"]).replace("'", "''").strip()
        conditions.append(f"LOWER(s.seller_name) LIKE LOWER('%{safe}%')")

    if "min_price" in filters and filters["min_price"] is not None:
        conditions.append(f"f.selling_price >= {float(filters['min_price'])}")

    if "max_price" in filters and filters["max_price"] is not None:
        conditions.append(f"f.selling_price <= {float(filters['max_price'])}")

    if "min_condition" in filters and filters["min_condition"] is not None:
        conditions.append(f"f.condition >= {float(filters['min_condition'])}")

    if "max_condition" in filters and filters["max_condition"] is not None:
        conditions.append(f"f.condition <= {float(filters['max_condition'])}")

    if "start_date" in filters and filters["start_date"]:
        safe = str(filters["start_date"]).replace("'", "''").strip()
        conditions.append(f"d.sale_date >= DATE('{safe}')")

    if "end_date" in filters and filters["end_date"]:
        safe = str(filters["end_date"]).replace("'", "''").strip()
        conditions.append(f"d.sale_date <= DATE('{safe}')")

    where_clause = " AND ".join(conditions)

    if aggregate:
        query = f"""
            SELECT
                SUM(f.sales_count) AS transaction_count,
                SUM(f.selling_price) AS total_transaction_value,
                ROUND(AVG(f.selling_price), 2) AS avg_selling_price,
                ROUND(AVG(f.mmr), 2) AS avg_mmr,
                ROUND(AVG(f.price_difference), 2) AS avg_price_difference,
                ROUND(AVG(f.price_difference_pct), 2) AS avg_price_diff_pct,
                ROUND(AVG(f.odometer), 1) AS avg_odometer,
                ROUND(AVG(f.condition), 1) AS avg_condition
            FROM fact_sales f
            JOIN dim_date d ON f.date_key = d.date_key
            JOIN dim_vehicle v ON f.vehicle_key = v.vehicle_key
            JOIN dim_seller s ON f.seller_key = s.seller_key
            JOIN dim_location l ON f.location_key = l.location_key
            WHERE {where_clause}
        """
    else:
        query = f"""
            SELECT
                f.source_id,
                d.sale_date,
                v.make,
                v.model,
                v.body,
                f.condition,
                f.odometer,
                f.selling_price,
                f.mmr,
                f.price_difference,
                l.state,
                s.seller_name
            FROM fact_sales f
            JOIN dim_date d ON f.date_key = d.date_key
            JOIN dim_vehicle v ON f.vehicle_key = v.vehicle_key
            JOIN dim_seller s ON f.seller_key = s.seller_key
            JOIN dim_location l ON f.location_key = l.location_key
            WHERE {where_clause}
            ORDER BY f.selling_price DESC
            LIMIT {int(limit)}
        """
    return spark.sql(query)


# ═══════════════════════════════════════════════════════════════════════════════
# 6. Pivot Operations (Xoay chiều phân tích chéo)
# ═══════════════════════════════════════════════════════════════════════════════

def pivot_make_by_year(spark: SparkSession, top_makes_limit: int = 10) -> DataFrame:
    """
    Pivot 1: Hãng xe theo Năm -> Tổng giá trị giao dịch (SUM(selling_price)).
    """
    # 1. Identify top makes to avoid unreadable column proliferation
    top_makes_df = spark.sql(f"""
        SELECT v.make
        FROM fact_sales f
        JOIN dim_vehicle v ON f.vehicle_key = v.vehicle_key
        WHERE v.make != 'Unknown'
        GROUP BY v.make
        ORDER BY SUM(f.selling_price) DESC
        LIMIT {int(top_makes_limit)}
    """)
    top_makes = [row.make for row in top_makes_df.collect()]

    # 2. Pivot using DataFrame API with explicit values for performance
    df_star = spark.table("v_sales_star")
    pivoted = (
        df_star
        .filter(F.col("make").isin(top_makes) & F.col("sale_year").isNotNull())
        .groupBy("make")
        .pivot("sale_year")
        .agg(F.round(F.sum("selling_price"), 2))
        .na.fill(0.0)
    )

    # Compute Total column
    year_cols = [c for c in pivoted.columns if c != "make"]
    total_expr = sum([F.col(c) for c in year_cols])
    return pivoted.withColumn("Total", F.round(total_expr, 2)).orderBy(F.desc("Total"))


def pivot_body_by_year(spark: SparkSession, top_bodies_limit: int = 10) -> DataFrame:
    """
    Pivot 2: Kiểu dáng xe (Body Style) theo Năm -> Số lượng giao dịch (SUM(sales_count)).
    """
    top_bodies_df = spark.sql(f"""
        SELECT v.body
        FROM fact_sales f
        JOIN dim_vehicle v ON f.vehicle_key = v.vehicle_key
        WHERE v.body != 'Unknown'
        GROUP BY v.body
        ORDER BY SUM(f.sales_count) DESC
        LIMIT {int(top_bodies_limit)}
    """)
    top_bodies = [row.body for row in top_bodies_df.collect()]

    df_star = spark.table("v_sales_star")
    pivoted = (
        df_star
        .filter(F.col("body").isin(top_bodies) & F.col("sale_year").isNotNull())
        .groupBy("body")
        .pivot("sale_year")
        .agg(F.sum("sales_count"))
        .na.fill(0)
    )

    year_cols = [c for c in pivoted.columns if c != "body"]
    total_expr = sum([F.col(c) for c in year_cols])
    return pivoted.withColumn("Total", total_expr).orderBy(F.desc("Total"))


def pivot_make_by_condition(spark: SparkSession, top_makes_limit: int = 10) -> DataFrame:
    """
    Pivot 3: Hãng xe theo Tình trạng xe (Condition Tiers) -> Giá bán trung bình.

    Condition Tiers:
      - 1: Poor (1.0 - 19.9)
      - 2: Fair (20.0 - 29.9)
      - 3: Good (30.0 - 39.9)
      - 4: Excellent (40.0 - 49.9)
    """
    top_makes_df = spark.sql(f"""
        SELECT v.make
        FROM fact_sales f
        JOIN dim_vehicle v ON f.vehicle_key = v.vehicle_key
        WHERE v.make != 'Unknown'
        GROUP BY v.make
        ORDER BY SUM(f.sales_count) DESC
        LIMIT {int(top_makes_limit)}
    """)
    top_makes = [row.make for row in top_makes_df.collect()]

    df_star = spark.table("v_sales_star")
    tier_df = df_star.withColumn(
        "condition_tier",
        F.when(F.col("condition") < 20.0, "1_Poor")
         .when((F.col("condition") >= 20.0) & (F.col("condition") < 30.0), "2_Fair")
         .when((F.col("condition") >= 30.0) & (F.col("condition") < 40.0), "3_Good")
         .when((F.col("condition") >= 40.0) & (F.col("condition") <= 50.0), "4_Excellent")
         .otherwise(None)
    )

    pivoted = (
        tier_df
        .filter(F.col("make").isin(top_makes) & F.col("condition_tier").isNotNull())
        .groupBy("make")
        .pivot("condition_tier", ["1_Poor", "2_Fair", "3_Good", "4_Excellent"])
        .agg(F.round(F.avg("selling_price"), 2))
        .na.fill(0.0)
    )
    return pivoted.orderBy("make")


def pivot_state_by_make(
    spark: SparkSession,
    top_states_limit: int = 10,
    top_makes_limit: int = 8,
) -> DataFrame:
    """
    Pivot 4: Bang (State) theo Hãng xe -> Số lượng giao dịch.
    """
    top_states_df = spark.sql(f"""
        SELECT l.state
        FROM fact_sales f
        JOIN dim_location l ON f.location_key = l.location_key
        WHERE l.state != 'Unknown'
        GROUP BY l.state
        ORDER BY SUM(f.sales_count) DESC
        LIMIT {int(top_states_limit)}
    """)
    top_states = [row.state for row in top_states_df.collect()]

    top_makes_df = spark.sql(f"""
        SELECT v.make
        FROM fact_sales f
        JOIN dim_vehicle v ON f.vehicle_key = v.vehicle_key
        WHERE v.make != 'Unknown'
        GROUP BY v.make
        ORDER BY SUM(f.sales_count) DESC
        LIMIT {int(top_makes_limit)}
    """)
    top_makes = [row.make for row in top_makes_df.collect()]

    df_star = spark.table("v_sales_star")
    pivoted = (
        df_star
        .filter(F.col("state").isin(top_states) & F.col("make").isin(top_makes))
        .groupBy("state")
        .pivot("make", top_makes)
        .agg(F.sum("sales_count"))
        .na.fill(0)
    )

    make_cols = [c for c in pivoted.columns if c != "state"]
    total_expr = sum([F.col(c) for c in make_cols])
    return pivoted.withColumn("Total", total_expr).orderBy(F.desc("Total"))


# ═══════════════════════════════════════════════════════════════════════════════
# 7. Advanced OLAP (Xếp hạng Window, Tỷ trọng, Phân tích MMR)
# ═══════════════════════════════════════════════════════════════════════════════

def get_top_makes(spark: SparkSession, limit: int = 10) -> DataFrame:
    """Top N hãng xe có tổng giá trị giao dịch cao nhất."""
    query = f"""
        SELECT
            v.make,
            SUM(f.selling_price) AS total_transaction_value,
            SUM(f.sales_count) AS transaction_count,
            ROUND(AVG(f.selling_price), 2) AS avg_selling_price
        FROM fact_sales f
        JOIN dim_vehicle v ON f.vehicle_key = v.vehicle_key
        WHERE v.make != 'Unknown'
        GROUP BY v.make
        ORDER BY total_transaction_value DESC
        LIMIT {int(limit)}
    """
    return spark.sql(query)


def get_top_models(spark: SparkSession, limit: int = 10) -> DataFrame:
    """Top N dòng xe (Make + Model) được giao dịch nhiều nhất."""
    query = f"""
        SELECT
            v.make,
            v.model,
            CONCAT(v.make, ' ', v.model) AS vehicle_name,
            SUM(f.sales_count) AS transaction_count,
            SUM(f.selling_price) AS total_transaction_value,
            ROUND(AVG(f.selling_price), 2) AS avg_selling_price
        FROM fact_sales f
        JOIN dim_vehicle v ON f.vehicle_key = v.vehicle_key
        WHERE v.make != 'Unknown' AND v.model != 'Unknown'
        GROUP BY v.make, v.model
        ORDER BY transaction_count DESC
        LIMIT {int(limit)}
    """
    return spark.sql(query)


def analyze_sellingprice_vs_mmr(spark: SparkSession) -> DataFrame:
    """
    Phân tích so sánh selling_price và mmr: tỷ lệ phần trăm giao dịch bán
    cao hơn, bằng, hoặc thấp hơn giá tham khảo thị trường theo Tháng.
    """
    query = """
        SELECT
            d.year,
            d.month,
            d.month_name,
            SUM(f.sales_count) AS transaction_count,
            ROUND(AVG(f.selling_price), 2) AS avg_selling_price,
            ROUND(AVG(f.mmr), 2) AS avg_mmr,
            ROUND(AVG(f.price_difference), 2) AS avg_price_difference,
            ROUND(AVG(f.price_difference_pct), 2) AS avg_price_diff_pct,
            ROUND(SUM(CASE WHEN f.selling_price > f.mmr THEN 1 ELSE 0 END) * 100.0 / COUNT(*), 1) AS pct_above_mmr,
            ROUND(SUM(CASE WHEN f.selling_price < f.mmr THEN 1 ELSE 0 END) * 100.0 / COUNT(*), 1) AS pct_below_mmr,
            ROUND(SUM(CASE WHEN f.selling_price = f.mmr THEN 1 ELSE 0 END) * 100.0 / COUNT(*), 1) AS pct_equal_mmr
        FROM fact_sales f
        JOIN dim_date d ON f.date_key = d.date_key
        WHERE d.year IS NOT NULL AND d.date_key != -1
        GROUP BY d.year, d.month, d.month_name
        ORDER BY d.year, d.month
    """
    return spark.sql(query)


def analyze_price_diff_by_make(
    spark: SparkSession,
    min_transactions: int = 50,
    limit: int = 15,
) -> DataFrame:
    """
    Chênh lệch trung bình giữa giá bán thực tế và MMR theo hãng xe.
    """
    query = f"""
        SELECT
            v.make,
            SUM(f.sales_count) AS transaction_count,
            ROUND(AVG(f.selling_price), 2) AS avg_selling_price,
            ROUND(AVG(f.mmr), 2) AS avg_mmr,
            ROUND(AVG(f.price_difference), 2) AS avg_price_difference,
            ROUND(AVG(f.price_difference_pct), 2) AS avg_price_diff_pct
        FROM fact_sales f
        JOIN dim_vehicle v ON f.vehicle_key = v.vehicle_key
        WHERE v.make != 'Unknown'
        GROUP BY v.make
        HAVING transaction_count >= {int(min_transactions)}
        ORDER BY avg_price_difference DESC
        LIMIT {int(limit)}
    """
    return spark.sql(query)


def analyze_seller_performance_by_region(
    spark: SparkSession,
    limit: int = 20,
) -> DataFrame:
    """Hiệu suất của các người bán lớn nhất theo từng khu vực (State / Region)."""
    query = f"""
        SELECT
            s.seller_name,
            l.state,
            l.country,
            SUM(f.sales_count) AS transaction_count,
            SUM(f.selling_price) AS total_transaction_value,
            ROUND(AVG(f.selling_price), 2) AS avg_selling_price
        FROM fact_sales f
        JOIN dim_seller s ON f.seller_key = s.seller_key
        JOIN dim_location l ON f.location_key = l.location_key
        WHERE s.seller_name != 'Unknown' AND l.state != 'Unknown'
        GROUP BY s.seller_name, l.state, l.country
        ORDER BY total_transaction_value DESC
        LIMIT {int(limit)}
    """
    return spark.sql(query)


def analyze_body_style_market_share(spark: SparkSession) -> DataFrame:
    """
    Tỷ trọng phần trăm số lượng giao dịch của từng kiểu dáng xe trên toàn thị trường
    sử dụng Spark SQL Window function OVER ().
    """
    query = """
        WITH body_summary AS (
            SELECT
                v.body,
                SUM(f.sales_count) AS transaction_count,
                SUM(f.selling_price) AS total_transaction_value,
                ROUND(AVG(f.selling_price), 2) AS avg_selling_price
            FROM fact_sales f
            JOIN dim_vehicle v ON f.vehicle_key = v.vehicle_key
            WHERE v.body != 'Unknown'
            GROUP BY v.body
        )
        SELECT
            body,
            transaction_count,
            total_transaction_value,
            avg_selling_price,
            ROUND(transaction_count * 100.0 / SUM(transaction_count) OVER (), 2) AS volume_share_pct,
            ROUND(total_transaction_value * 100.0 / SUM(total_transaction_value) OVER (), 2) AS value_share_pct
        FROM body_summary
        ORDER BY transaction_count DESC
    """
    return spark.sql(query)


def rank_makes_by_year_window(
    spark: SparkSession,
    top_n_per_year: int = 5,
) -> DataFrame:
    """
    Xếp hạng các hãng xe theo tổng giá trị giao dịch trong từng năm
    sử dụng Window function DENSE_RANK() OVER (PARTITION BY d.year ...).
    """
    query = f"""
        WITH annual_makes AS (
            SELECT
                d.year,
                v.make,
                SUM(f.selling_price) AS total_transaction_value,
                SUM(f.sales_count) AS transaction_count,
                ROUND(AVG(f.selling_price), 2) AS avg_selling_price,
                DENSE_RANK() OVER (
                    PARTITION BY d.year
                    ORDER BY SUM(f.selling_price) DESC
                ) AS make_rank
            FROM fact_sales f
            JOIN dim_date d ON f.date_key = d.date_key
            JOIN dim_vehicle v ON f.vehicle_key = v.vehicle_key
            WHERE d.year IS NOT NULL AND v.make != 'Unknown' AND d.date_key != -1
            GROUP BY d.year, v.make
        )
        SELECT
            year,
            make_rank,
            make,
            total_transaction_value,
            transaction_count,
            avg_selling_price
        FROM annual_makes
        WHERE make_rank <= {int(top_n_per_year)}
        ORDER BY year, make_rank
    """
    return spark.sql(query)


def analyze_sales_by_color(spark: SparkSession) -> DataFrame:
    """
    Phân tích số lượng giao dịch, giá bán trung bình và tỷ trọng thị trường theo màu xe (Dim_Vehicle.color).
    """
    query = """
        SELECT
            CASE
                WHEN v.color IS NULL OR TRIM(v.color) = '' THEN 'Unknown'
                ELSE INITCAP(TRIM(v.color))
            END AS color,
            SUM(f.sales_count) AS sales_count,
            ROUND(AVG(f.selling_price), 2) AS avg_selling_price,
            ROUND(SUM(f.sales_count) * 100.0 / SUM(SUM(f.sales_count)) OVER (), 2) AS market_share_pct
        FROM fact_sales f
        JOIN dim_vehicle v ON f.vehicle_key = v.vehicle_key
        GROUP BY 1
        ORDER BY sales_count DESC
    """
    return spark.sql(query)


def analyze_sales_by_transmission(spark: SparkSession) -> DataFrame:
    """
    Phân tích số lượng giao dịch, giá bán trung bình và tỷ trọng theo loại hộp số (Dim_Vehicle.transmission).
    Chuẩn hóa cách viết tương đương nhưng giữ nguyên giá trị chưa xác định.
    """
    query = """
        SELECT
            CASE
                WHEN v.transmission IS NULL OR TRIM(v.transmission) = '' THEN 'Unknown'
                WHEN LOWER(TRIM(v.transmission)) IN ('automatic', 'auto') THEN 'Automatic'
                WHEN LOWER(TRIM(v.transmission)) = 'manual' THEN 'Manual'
                ELSE TRIM(v.transmission)
            END AS transmission,
            SUM(f.sales_count) AS sales_count,
            ROUND(AVG(f.selling_price), 2) AS avg_selling_price,
            ROUND(SUM(f.sales_count) * 100.0 / SUM(SUM(f.sales_count)) OVER (), 2) AS market_share_pct
        FROM fact_sales f
        JOIN dim_vehicle v ON f.vehicle_key = v.vehicle_key
        GROUP BY 1
        ORDER BY sales_count DESC
    """
    return spark.sql(query)


def analyze_color_by_transmission(spark: SparkSession) -> DataFrame:
    """
    Phân tích kết hợp số lượng giao dịch, giá bán TB và tỷ trọng theo color + transmission.
    """
    query = """
        SELECT
            CASE
                WHEN v.color IS NULL OR TRIM(v.color) = '' THEN 'Unknown'
                ELSE INITCAP(TRIM(v.color))
            END AS color,
            CASE
                WHEN v.transmission IS NULL OR TRIM(v.transmission) = '' THEN 'Unknown'
                WHEN LOWER(TRIM(v.transmission)) IN ('automatic', 'auto') THEN 'Automatic'
                WHEN LOWER(TRIM(v.transmission)) = 'manual' THEN 'Manual'
                ELSE TRIM(v.transmission)
            END AS transmission,
            SUM(f.sales_count) AS sales_count,
            ROUND(AVG(f.selling_price), 2) AS avg_selling_price,
            ROUND(SUM(f.sales_count) * 100.0 / SUM(SUM(f.sales_count)) OVER (), 2) AS market_share_pct
        FROM fact_sales f
        JOIN dim_vehicle v ON f.vehicle_key = v.vehicle_key
        GROUP BY 1, 2
        ORDER BY sales_count DESC
    """
    return spark.sql(query)


def analyze_monthly_trend_color_transmission(spark: SparkSession) -> DataFrame:
    """
    Phân tích xu hướng doanh số theo tháng dựa trên Dim_Date.sale_date cho tổ hợp color + transmission.
    """
    query = """
        SELECT
            DATE_FORMAT(d.sale_date, 'yyyy-MM') AS sale_month,
            CASE
                WHEN v.color IS NULL OR TRIM(v.color) = '' THEN 'Unknown'
                ELSE INITCAP(TRIM(v.color))
            END AS color,
            CASE
                WHEN v.transmission IS NULL OR TRIM(v.transmission) = '' THEN 'Unknown'
                WHEN LOWER(TRIM(v.transmission)) IN ('automatic', 'auto') THEN 'Automatic'
                WHEN LOWER(TRIM(v.transmission)) = 'manual' THEN 'Manual'
                ELSE TRIM(v.transmission)
            END AS transmission,
            SUM(f.sales_count) AS sales_count,
            ROUND(AVG(f.selling_price), 2) AS avg_selling_price
        FROM fact_sales f
        JOIN dim_vehicle v ON f.vehicle_key = v.vehicle_key
        JOIN dim_date d ON f.date_key = d.date_key
        WHERE d.sale_date IS NOT NULL
        GROUP BY 1, 2, 3
        ORDER BY sale_month, sales_count DESC
    """
    return spark.sql(query)


def analyze_monthly_market_summary_from_fact(spark: SparkSession, limit: int = 20) -> DataFrame:
    """
    Truy vấn trực tiếp bảng Aggregate Fact `fact_monthly_market_summary` để tổng hợp hiệu suất tháng × hãng.
    """
    query = f"""
        SELECT
            sale_month,
            make,
            total_sales_count,
            total_transaction_value,
            avg_selling_price,
            avg_mmr,
            avg_price_difference,
            pct_above_mmr
        FROM fact_monthly_market_summary
        ORDER BY total_transaction_value DESC
        LIMIT {int(limit)}
    """
    return spark.sql(query)


def analyze_vehicle_reauctions(spark: SparkSession, limit: int = 20) -> DataFrame:
    """
    Truy vấn bảng Accumulating Snapshot `fact_vehicle_reauction` (các xe có >= 2 lần đấu giá).
    """
    query = f"""
        SELECT
            vin,
            make,
            model,
            auction_count,
            first_sale_date,
            last_sale_date,
            days_between_auctions,
            first_selling_price,
            last_selling_price,
            price_delta,
            odometer_delta
        FROM fact_vehicle_reauction
        ORDER BY auction_count DESC, ABS(price_delta) DESC
        LIMIT {int(limit)}
    """
    return spark.sql(query)


def rollup_monthly_market_from_fact(spark: SparkSession) -> DataFrame:
    """
    Roll-up bảng Aggregate Fact `fact_monthly_market_summary` từ cấp (tháng × hãng) lên cấp tháng.
    """
    query = """
        SELECT
            sale_month,
            COUNT(DISTINCT make) AS active_makes,
            SUM(total_sales_count) AS total_sales_count,
            ROUND(SUM(total_transaction_value), 2) AS total_transaction_value,
            ROUND(SUM(total_transaction_value) / NULLIF(SUM(total_sales_count), 0), 2) AS weighted_avg_selling_price,
            ROUND(SUM(avg_mmr * total_sales_count) / NULLIF(SUM(total_sales_count), 0), 2) AS weighted_avg_mmr,
            ROUND(SUM(pct_above_mmr * total_sales_count) / NULLIF(SUM(total_sales_count), 0), 2) AS weighted_pct_above_mmr
        FROM fact_monthly_market_summary
        GROUP BY sale_month
        ORDER BY sale_month
    """
    return spark.sql(query)


def slice_monthly_market_summary(
    spark: SparkSession,
    sale_month: Optional[str] = None,
    make: Optional[str] = None,
    limit: int = 30,
) -> DataFrame:
    """
    Slice/Dice trên bảng `fact_monthly_market_summary` theo tháng bán và/hoặc hãng xe.
    """
    df = spark.table("fact_monthly_market_summary")
    if sale_month:
        df = df.filter(F.col("sale_month") == sale_month)
    if make:
        df = df.filter(F.lower(F.col("make")) == make.strip().lower())
    return df.orderBy(F.desc("total_transaction_value")).limit(int(limit))


def pivot_monthly_market_make_by_month(spark: SparkSession, limit_makes: int = 10) -> DataFrame:
    """
    Pivot trên `fact_monthly_market_summary`: Top N hãng xe (hàng) × tháng bán (cột) theo tổng giá trị giao dịch.
    """
    top_makes_rows = (
        spark.table("fact_monthly_market_summary")
        .groupBy("make")
        .agg(F.sum("total_transaction_value").alias("total_val"))
        .orderBy(F.desc("total_val"))
        .limit(int(limit_makes))
        .select("make")
        .collect()
    )
    top_makes = [r["make"] for r in top_makes_rows]
    if not top_makes:
        return spark.createDataFrame([], "make STRING")

    return (
        spark.table("fact_monthly_market_summary")
        .filter(F.col("make").isin(top_makes))
        .groupBy("make")
        .pivot("sale_month")
        .agg(F.round(F.sum("total_transaction_value"), 2))
        .orderBy("make")
    )


def analyze_reauction_summary_by_make(spark: SparkSession, limit: int = 15) -> DataFrame:
    """
    Roll-up bảng `fact_vehicle_reauction` theo hãng xe: số VIN đấu giá lại, số ngày TB giữa các lần,
    biến động giá (price_delta) và tỷ lệ xe bán giá cao hơn lần đầu.
    """
    query = f"""
        SELECT
            make,
            COUNT(*) AS reauctioned_vins,
            ROUND(AVG(auction_count), 2) AS avg_auction_count,
            ROUND(AVG(days_between_auctions), 1) AS avg_days_between,
            ROUND(AVG(price_delta), 2) AS avg_price_delta,
            ROUND(AVG(odometer_delta), 1) AS avg_odometer_delta,
            SUM(CASE WHEN price_delta > 0 THEN 1 ELSE 0 END) AS price_increased_count,
            SUM(CASE WHEN price_delta < 0 THEN 1 ELSE 0 END) AS price_decreased_count,
            ROUND(SUM(CASE WHEN price_delta > 0 THEN 1 ELSE 0 END) * 100.0 / COUNT(*), 2) AS pct_price_increased
        FROM fact_vehicle_reauction
        GROUP BY make
        ORDER BY reauctioned_vins DESC
        LIMIT {int(limit)}
    """
    return spark.sql(query)


def slice_vehicle_reauctions(
    spark: SparkSession,
    make: Optional[str] = None,
    price_direction: Optional[str] = None,
    limit: int = 30,
) -> DataFrame:
    """
    Slice trên bảng `fact_vehicle_reauction` theo hãng xe và/hoặc chiều biến động giá ('up' / 'down').
    """
    df = spark.table("fact_vehicle_reauction")
    if make:
        df = df.filter(F.lower(F.col("make")) == make.strip().lower())
    if price_direction == "up":
        df = df.filter(F.col("price_delta") > 0)
    elif price_direction == "down":
        df = df.filter(F.col("price_delta") < 0)
    return df.orderBy(F.desc("auction_count"), F.desc(F.abs(F.col("price_delta")))).limit(int(limit))


# ═══════════════════════════════════════════════════════════════════════════════
# 8. Export Utilities & Full Execution
# ═══════════════════════════════════════════════════════════════════════════════

def export_olap_to_csv(
    df: DataFrame,
    folder_name: str,
    output_dir: Optional[Path] = None,
    single_file: bool = True,
) -> str:
    """
    Ghi kết quả DataFrame ra CSV vào reports/olap/<folder_name>/
    để người dùng dễ dàng xem trực tiếp bằng Microsoft Excel.

    Parameters
    ----------
    df : DataFrame
        Spark DataFrame kết quả.
    folder_name : str
        Tên thư mục con trong reports/olap/ (ví dụ: 'sales_by_year').
    output_dir : Path, optional
        Thư mục cha (mặc định config.REPORTS_OLAP_DIR).
    single_file : bool, default True
        Ghi thành 1 partition duy nhất (coalesce(1)) và tạo file CSV tiện xem.
    """
    base_dir = output_dir or config.REPORTS_OLAP_DIR
    target_path = Path(base_dir) / folder_name
    target_path.parent.mkdir(parents=True, exist_ok=True)

    # Write using Spark CSV format
    writer = df.coalesce(1) if single_file else df
    (
        writer.write
        .mode("overwrite")
        .option("header", "true")
        .option("timestampFormat", "yyyy-MM-dd")
        .csv(str(target_path))
    )

    # For user convenience: copy the single part file to <folder_name>.csv
    if single_file:
        try:
            part_files = list(target_path.glob("part-*.csv"))
            if part_files:
                convenience_file = target_path.parent / f"{folder_name}.csv"
                shutil.copyfile(part_files[0], convenience_file)
        except Exception as e:
            logger.debug("[OLAP] Notice when copying convenience csv: %s", e)

    logger.info("[OLAP] Exported CSV -> %s", target_path)
    return str(target_path)


def print_olap_preview(df: DataFrame, title: str, n: int = 15) -> None:
    """In tiêu đề đẹp và preview bảng dữ liệu ra stdout."""
    print("\n" + "═" * 78)
    print(f"  OLAP QUERY: {title}")
    print("═" * 78)
    df.show(n, truncate=False)


def run_all_olap_queries(spark: SparkSession, export_csv: bool = True) -> Dict[str, DataFrame]:
    """
    Chạy toàn bộ các truy vấn OLAP tiêu biểu và xuất báo cáo CSV.
    """
    init_olap_views(spark)
    results = {}

    print("\n" + "█" * 78)
    print("  EXECUTING ALL OLAP OPERATIONS (SPARK SQL)")
    print("█" * 78)

    # A. Roll-up
    r1 = rollup_sales_by_year(spark)
    print_olap_preview(r1, "A1. Roll-up — Sales by Year")
    results["sales_by_year"] = r1

    r2 = rollup_sales_by_quarter(spark)
    print_olap_preview(r2, "A2. Roll-up — Sales by Quarter")
    results["sales_by_quarter"] = r2

    r3 = rollup_sales_by_month(spark)
    print_olap_preview(r3, "A3. Roll-up — Sales by Month")
    results["sales_by_month"] = r3

    r4 = rollup_sales_by_time_hierarchy(spark)
    print_olap_preview(r4, "A4. Roll-up — Multi-Level Hierarchy (Year -> Quarter -> Month)", n=20)
    results["sales_time_hierarchy"] = r4

    # B. Drill-down
    dd1 = drilldown_sales_by_time(spark, year=2015, quarter=1)
    print_olap_preview(dd1, "B1. Drill-down — Year 2015 -> Q1 -> Months")
    results["drilldown_time_2015_q1"] = dd1

    dd2 = drilldown_sales_by_vehicle(spark, make="Ford")
    print_olap_preview(dd2, "B2. Drill-down — Make 'Ford' -> Models")
    results["drilldown_ford_models"] = dd2

    dd3 = drilldown_sales_by_geography(spark, country="Usa")
    print_olap_preview(dd3, "B3. Drill-down — Country 'Usa' -> States")
    results["drilldown_usa_states"] = dd3

    # C. Slice
    s1 = slice_sales(spark, dimension="make", value="BMW")
    print_olap_preview(s1, "C1. Slice — Fixed Dimension: Make = 'BMW'")
    results["slice_make_bmw"] = s1

    s2 = slice_sales(spark, dimension="year", value=2015)
    print_olap_preview(s2, "C2. Slice — Fixed Dimension: Year = 2015")
    results["slice_year_2015"] = s2

    # D. Dice
    dice_filter = {
        "year": 2015,
        "make": "Toyota",
        "state": "ca",
        "min_price": 5000,
        "max_price": 25000,
    }
    d1 = dice_sales(spark, filters=dice_filter, aggregate=True)
    print_olap_preview(d1, f"D1. Dice — Multi-dimensional Filter: {dice_filter}")
    results["dice_toyota_ca_2015"] = d1

    # E. Pivot
    p1 = pivot_make_by_year(spark, top_makes_limit=10)
    print_olap_preview(p1, "E1. Pivot — Top Makes by Year (Total Transaction Value USD)")
    results["make_year_pivot"] = p1

    p2 = pivot_body_by_year(spark, top_bodies_limit=10)
    print_olap_preview(p2, "E2. Pivot — Body Style by Year (Transaction Volume)")
    results["body_year_pivot"] = p2

    p3 = pivot_make_by_condition(spark, top_makes_limit=8)
    print_olap_preview(p3, "E3. Pivot — Top Makes by Condition Tiers (Avg Selling Price USD)")
    results["make_condition_pivot"] = p3

    p4 = pivot_state_by_make(spark, top_states_limit=10, top_makes_limit=6)
    print_olap_preview(p4, "E4. Pivot — Top States by Top Makes (Transaction Count)")
    results["state_make_pivot"] = p4

    # F. Advanced OLAP
    adv1 = get_top_makes(spark, limit=10)
    print_olap_preview(adv1, "F1. Top 10 Makes by Total Transaction Value")
    results["top_makes"] = adv1

    adv2 = get_top_models(spark, limit=10)
    print_olap_preview(adv2, "F2. Top 10 Models by Transaction Volume")
    results["top_models"] = adv2

    adv3 = analyze_sellingprice_vs_mmr(spark)
    print_olap_preview(adv3, "F3. Selling Price vs MMR Monthly Comparison (% Above / Below MMR)")
    results["sellingprice_vs_mmr"] = adv3

    adv4 = analyze_price_diff_by_make(spark, min_transactions=50, limit=10)
    print_olap_preview(adv4, "F4. Average Deviation from MMR by Make")
    results["price_diff_by_make"] = adv4

    adv5 = analyze_body_style_market_share(spark)
    print_olap_preview(adv5, "F5. Body Style Market Share (Window Function OVER ())")
    results["body_style_market_share"] = adv5

    adv6 = rank_makes_by_year_window(spark, top_n_per_year=5)
    print_olap_preview(adv6, "F6. Annual Make Ranking (Window Function DENSE_RANK())")
    results["annual_make_ranking"] = adv6

    adv7 = analyze_seller_performance_by_region(spark, limit=10)
    print_olap_preview(adv7, "F7. Seller Performance by Region")
    results["seller_performance"] = adv7

    adv8 = analyze_sales_by_color(spark)
    print_olap_preview(adv8, "F8. Sales Count & Market Share by Color")
    results["sales_by_color"] = adv8

    adv9 = analyze_sales_by_transmission(spark)
    print_olap_preview(adv9, "F9. Sales Count & Market Share by Transmission")
    results["sales_by_transmission"] = adv9

    adv10 = analyze_color_by_transmission(spark)
    print_olap_preview(adv10, "F10. Sales Count & Avg Price by Color and Transmission")
    results["color_by_transmission"] = adv10

    adv11 = analyze_monthly_trend_color_transmission(spark)
    print_olap_preview(adv11, "F11. Monthly Sales Trend by Color and Transmission (sale_date)")
    results["monthly_trend_color_transmission"] = adv11

    if "fact_monthly_market_summary" in spark.catalog.listTables() or spark.catalog.tableExists("fact_monthly_market_summary"):
        adv12 = analyze_monthly_market_summary_from_fact(spark, limit=20)
        print_olap_preview(adv12, "F12. Monthly Market Summary (Aggregate Fact)")
        results["monthly_market_summary"] = adv12

        adv12_rollup = rollup_monthly_market_from_fact(spark)
        print_olap_preview(adv12_rollup, "F12b. Roll-up Monthly Market from Aggregate Fact")
        results["monthly_market_rollup"] = adv12_rollup

        adv12_pivot = pivot_monthly_market_make_by_month(spark, limit_makes=10)
        print_olap_preview(adv12_pivot, "F12c. Pivot Top 10 Makes × Month (from Aggregate Fact)")
        results["monthly_market_pivot"] = adv12_pivot

    if "fact_vehicle_reauction" in spark.catalog.listTables() or spark.catalog.tableExists("fact_vehicle_reauction"):
        adv13 = analyze_vehicle_reauctions(spark, limit=20)
        print_olap_preview(adv13, "F13. Vehicle Re-auctions (Repeated VIN Snapshot Fact)")
        results["vehicle_reauctions"] = adv13

        adv13_make = analyze_reauction_summary_by_make(spark, limit=15)
        print_olap_preview(adv13_make, "F13b. Re-auction Summary by Make (Snapshot Fact Roll-up)")
        results["reauction_summary_by_make"] = adv13_make

    if export_csv:
        print("\n" + "─" * 78)
        print(f"  Exporting all {len(results)} OLAP tables to CSV in {config.REPORTS_OLAP_DIR}...")
        for name, df in results.items():
            export_olap_to_csv(df, name)
        print(f"  All OLAP CSV exports complete!")
        print("─" * 78)

    return results


# ═══════════════════════════════════════════════════════════════════════════════
# 9. CLI Entry Point
# ═══════════════════════════════════════════════════════════════════════════════

def build_cli_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Vehicle Auction Analytics - OLAP Operations Engine (Spark SQL)"
    )
    parser.add_argument(
        "--all", action="store_true",
        help="Run all OLAP operations and export reports to CSV"
    )
    parser.add_argument(
        "--op", choices=["rollup", "drilldown", "slice", "dice", "pivot", "advanced"],
        help="Run a specific category of OLAP operations"
    )
    parser.add_argument(
        "--query", type=str,
        help="Execute a specific named query (e.g., sales_by_year, top_makes, make_year_pivot)"
    )
    parser.add_argument(
        "--no-export", action="store_true",
        help="Skip CSV export to disk (preview in terminal only)"
    )
    # Parameters for interactive filtering
    parser.add_argument("--year", type=int, help="Filter by Year")
    parser.add_argument("--quarter", type=int, help="Filter by Quarter (1-4)")
    parser.add_argument("--month", type=int, help="Filter by Month (1-12)")
    parser.add_argument("--make", type=str, help="Filter by Vehicle Make")
    parser.add_argument("--model", type=str, help="Filter by Vehicle Model")
    parser.add_argument("--state", type=str, help="Filter by State code (e.g. ca, fl)")
    parser.add_argument("--country", type=str, help="Filter by Country (e.g. Usa)")
    parser.add_argument("--body", type=str, help="Filter by Body style (e.g. Sedan, SUV)")
    parser.add_argument("--seller", type=str, help="Filter by Seller name")
    parser.add_argument("--min-price", type=float, help="Minimum selling price")
    parser.add_argument("--max-price", type=float, help="Maximum selling price")
    return parser


def main() -> None:
    parser = build_cli_parser()
    args = parser.parse_args()

    spark = get_spark(app_name="VehicleAuctionAnalytics-OLAP")
    export_enabled = not args.no_export

    try:
        init_olap_views(spark)

        if args.query:
            query_map = {
                "sales_by_year": rollup_sales_by_year,
                "sales_by_quarter": rollup_sales_by_quarter,
                "sales_by_month": rollup_sales_by_month,
                "sales_time_hierarchy": rollup_sales_by_time_hierarchy,
                "top_makes": lambda s: get_top_makes(s, limit=10),
                "top_models": lambda s: get_top_models(s, limit=10),
                "make_year_pivot": pivot_make_by_year,
                "body_year_pivot": pivot_body_by_year,
                "make_condition_pivot": pivot_make_by_condition,
                "state_make_pivot": pivot_state_by_make,
                "sellingprice_vs_mmr": analyze_sellingprice_vs_mmr,
                "body_style_market_share": analyze_body_style_market_share,
                "annual_make_ranking": rank_makes_by_year_window,
                "monthly_market_summary": analyze_monthly_market_summary_from_fact,
                "monthly_market_rollup": rollup_monthly_market_from_fact,
                "monthly_market_pivot": pivot_monthly_market_make_by_month,
                "vehicle_reauctions": analyze_vehicle_reauctions,
                "reauction_summary_by_make": analyze_reauction_summary_by_make,
            }
            if args.query not in query_map:
                print(f"Unknown query '{args.query}'. Available: {list(query_map.keys())}")
                sys.exit(1)
            df = query_map[args.query](spark)
            print_olap_preview(df, f"Query: {args.query}")
            if export_enabled:
                export_olap_to_csv(df, args.query)

        elif args.op == "rollup":
            r1 = rollup_sales_by_year(spark)
            print_olap_preview(r1, "Roll-up: Sales by Year")
            r2 = rollup_sales_by_quarter(spark)
            print_olap_preview(r2, "Roll-up: Sales by Quarter")
            r3 = rollup_sales_by_month(spark)
            print_olap_preview(r3, "Roll-up: Sales by Month")
            if export_enabled:
                export_olap_to_csv(r1, "sales_by_year")
                export_olap_to_csv(r2, "sales_by_quarter")
                export_olap_to_csv(r3, "sales_by_month")

        elif args.op == "drilldown":
            if args.make or args.model:
                df = drilldown_sales_by_vehicle(spark, make=args.make, model=args.model)
                title = f"Drill-down: Vehicle (make={args.make}, model={args.model})"
            elif args.country or args.state:
                df = drilldown_sales_by_geography(spark, country=args.country, state=args.state)
                title = f"Drill-down: Geography (country={args.country}, state={args.state})"
            elif args.seller:
                df = drilldown_sales_by_seller(spark, seller_name=args.seller)
                title = f"Drill-down: Seller ({args.seller})"
            else:
                df = drilldown_sales_by_time(spark, year=args.year, quarter=args.quarter, month=args.month)
                title = f"Drill-down: Time (year={args.year}, quarter={args.quarter}, month={args.month})"
            print_olap_preview(df, title)

        elif args.op == "slice":
            dim = "year" if args.year else ("make" if args.make else ("state" if args.state else "body"))
            val = args.year or args.make or args.state or args.body or "Ford"
            df = slice_sales(spark, dimension=dim, value=val)
            print_olap_preview(df, f"Slice on {dim} = {val}")

        elif args.op == "dice":
            filters = {}
            if args.year: filters["year"] = args.year
            if args.make: filters["make"] = args.make
            if args.state: filters["state"] = args.state
            if args.body: filters["body"] = args.body
            if args.min_price: filters["min_price"] = args.min_price
            if args.max_price: filters["max_price"] = args.max_price
            df = dice_sales(spark, filters=filters)
            print_olap_preview(df, f"Dice with filters: {filters}")

        elif args.op == "pivot":
            p1 = pivot_make_by_year(spark)
            print_olap_preview(p1, "Pivot: Make by Year")
            p2 = pivot_body_by_year(spark)
            print_olap_preview(p2, "Pivot: Body by Year")
            p3 = pivot_make_by_condition(spark)
            print_olap_preview(p3, "Pivot: Make by Condition")
            if export_enabled:
                export_olap_to_csv(p1, "make_year_pivot")
                export_olap_to_csv(p2, "body_year_pivot")
                export_olap_to_csv(p3, "make_condition_pivot")

        elif args.op == "advanced":
            a1 = get_top_makes(spark)
            print_olap_preview(a1, "Top 10 Makes")
            a2 = analyze_sellingprice_vs_mmr(spark)
            print_olap_preview(a2, "Selling Price vs MMR Comparison")
            a3 = rank_makes_by_year_window(spark)
            print_olap_preview(a3, "Make Annual Rankings (Window Function)")
            if export_enabled:
                export_olap_to_csv(a1, "top_makes")
                export_olap_to_csv(a2, "sellingprice_vs_mmr")
                export_olap_to_csv(a3, "annual_make_ranking")

        else:
            # Default or --all: run full suite
            run_all_olap_queries(spark, export_csv=export_enabled)

    finally:
        stop_spark()


if __name__ == "__main__":
    main()

