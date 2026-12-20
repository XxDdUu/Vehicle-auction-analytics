"""
dimensions.py - Gold Layer: build dimension tables from the Silver DataFrame.

Star Schema Dimensions
----------------------
  Dim_Date      — calendar attributes derived from sale_date
  Dim_Vehicle   — vehicle attributes (make, model, trim, body, transmission,
                  manufacture_year, color, interior)
  Dim_Seller    — seller name
  Dim_Location  — state, location, country
"""

import logging
from typing import Tuple

from pyspark.sql import DataFrame, SparkSession
from pyspark.sql import functions as F
from pyspark.sql import Window
from pyspark.sql.types import IntegerType, LongType, StringType

from src import config

logger = logging.getLogger(__name__)

UNK = config.UNKNOWN_SENTINEL          # "Unknown"
UNK_KEY = config.UNKNOWN_INT_KEY       # -1


# ── Public API ─────────────────────────────────────────────────────────────────

def build_all_dimensions(
    spark: SparkSession, df_silver: DataFrame
) -> Tuple[DataFrame, DataFrame, DataFrame, DataFrame]:
    """
    Build and persist all four dimension tables.

    Returns
    -------
    (dim_date, dim_vehicle, dim_seller, dim_location)
    """
    logger.info("[GOLD] Building dimension tables …")

    dim_date     = _build_dim_date(df_silver)
    dim_vehicle  = _build_dim_vehicle(df_silver)
    dim_seller   = _build_dim_seller(df_silver)
    dim_location = _build_dim_location(df_silver)

    _write(dim_date,     config.GOLD_DIM_DATE,     "dim_date")
    _write(dim_vehicle,  config.GOLD_DIM_VEHICLE,  "dim_vehicle")
    _write(dim_seller,   config.GOLD_DIM_SELLER,   "dim_seller")
    _write(dim_location, config.GOLD_DIM_LOCATION, "dim_location")

    return dim_date, dim_vehicle, dim_seller, dim_location


# ── Dim_Date ──────────────────────────────────────────────────────────────────

def _build_dim_date(df: DataFrame) -> DataFrame:
    """
    Generate one row per distinct calendar date present in the Silver data.

    Columns
    -------
    date_key (int)  — YYYYMMDD surrogate key
    sale_date       — date (cast from timestamp)
    day             — day of month (1-31)
    month           — month number (1-12)
    month_name      — full month name (January … December)
    quarter         — 1-4
    year            — calendar year
    """
    logger.info("[GOLD][dim_date] Building …")

    # Unknown/NULL sentinel row
    sentinel = df.sparkSession.createDataFrame(
        [(UNK_KEY, None, None, None, UNK, None, None)],
        schema="date_key INT, sale_date DATE, day INT, month INT, "
               "month_name STRING, quarter INT, year INT",
    )

    dim = (
        df
        .filter(F.col("sale_date").isNotNull())
        .select(F.to_date(F.col("sale_date")).alias("sale_date"))
        .distinct()
        .withColumn("date_key",   F.date_format(F.col("sale_date"), "yyyyMMdd").cast(IntegerType()))
        .withColumn("day",        F.dayofmonth(F.col("sale_date")))
        .withColumn("month",      F.month(F.col("sale_date")))
        .withColumn("month_name", F.date_format(F.col("sale_date"), "MMMM"))
        .withColumn("quarter",    F.quarter(F.col("sale_date")))
        .withColumn("year",       F.year(F.col("sale_date")))
        .select("date_key", "sale_date", "day", "month", "month_name", "quarter", "year")
    )

    result = sentinel.union(dim)
    logger.info("[GOLD][dim_date] Rows: %d", dim.count())
    return result


# ── Dim_Vehicle ───────────────────────────────────────────────────────────────

def _build_dim_vehicle(df: DataFrame) -> DataFrame:
    """
    One row per unique combination of vehicle attributes.

    vehicle_key is a monotonically increasing surrogate key (row_number).

    Note: VIN is intentionally excluded from this dimension; it is retained in
    the Silver Layer for traceability.
    """
    logger.info("[GOLD][dim_vehicle] Building …")

    vehicle_cols = ["make", "model", "trim", "body", "transmission",
                    "year", "color", "interior"]

    # Coalesce NULLs to 'Unknown' before deduplication so they group together
    coalesced = df.select(
        *[F.coalesce(F.col(c), F.lit(UNK)).alias(c) for c in vehicle_cols]
    ).distinct()

    # Surrogate key
    w = Window.orderBy("make", "model", "trim", "body", "transmission",
                       "year", "color", "interior")
    dim = (
        coalesced
        .withColumn("vehicle_key", F.row_number().over(w))
        .withColumnRenamed("year", "manufacture_year")
        .select("vehicle_key", "make", "model", "trim", "body",
                "transmission", "manufacture_year", "color", "interior")
    )

    # Unknown sentinel
    sentinel = df.sparkSession.createDataFrame(
        [(UNK_KEY, UNK, UNK, UNK, UNK, UNK, None, UNK, UNK)],
        schema="vehicle_key INT, make STRING, model STRING, trim STRING, "
               "body STRING, transmission STRING, manufacture_year INT, "
               "color STRING, interior STRING",
    )

    result = sentinel.union(dim)
    logger.info("[GOLD][dim_vehicle] Rows: %d (excl. sentinel)", dim.count())
    return result


# ── Dim_Seller ────────────────────────────────────────────────────────────────

def _build_dim_seller(df: DataFrame) -> DataFrame:
    """
    One row per distinct seller name.
    seller_key is a surrogate integer.
    """
    logger.info("[GOLD][dim_seller] Building …")

    w = Window.orderBy("seller_name")
    dim = (
        df
        .select(
            F.coalesce(F.col("seller"), F.lit(UNK)).alias("seller_name")
        )
        .distinct()
        .withColumn("seller_key", F.row_number().over(w))
        .select("seller_key", "seller_name")
    )

    sentinel = df.sparkSession.createDataFrame(
        [(UNK_KEY, UNK)],
        schema="seller_key INT, seller_name STRING",
    )

    result = sentinel.union(dim)
    logger.info("[GOLD][dim_seller] Rows: %d (excl. sentinel)", dim.count())
    return result


# ── Dim_Location ──────────────────────────────────────────────────────────────

def _build_dim_location(df: DataFrame) -> DataFrame:
    """
    One row per distinct (state, location, country) combination.
    location_key is a surrogate integer.
    """
    logger.info("[GOLD][dim_location] Building …")

    loc_cols = ["state", "location", "country"]
    w = Window.orderBy("state", "location", "country")

    dim = (
        df
        .select(
            *[F.coalesce(F.col(c), F.lit(UNK)).alias(c) for c in loc_cols]
        )
        .distinct()
        .withColumn("location_key", F.row_number().over(w))
        .select("location_key", "state", "location", "country")
    )

    sentinel = df.sparkSession.createDataFrame(
        [(UNK_KEY, UNK, UNK, UNK)],
        schema="location_key INT, state STRING, location STRING, country STRING",
    )

    result = sentinel.union(dim)
    logger.info("[GOLD][dim_location] Rows: %d (excl. sentinel)", dim.count())
    return result


# ── Helper ────────────────────────────────────────────────────────────────────

def _write(df: DataFrame, path: str, name: str) -> None:
    logger.info("[GOLD][%s] Writing Parquet → %s", name, path)
    df.write.mode("overwrite").parquet(path)
    logger.info("[GOLD][%s] Written.", name)

