"""
cleaning.py - Silver Layer: clean, cast, and validate the Bronze DataFrame.

Data Quality Observations (from initial profiling)
---------------------------------------------------
* 161,673 rows total — no nulls reported by CSV reader, but values may be
  empty strings after stripping.
* condition scale: integers 1-49 with 2 extreme outliers (1234, 12333).
  Scale appears to be 1-49. Outliers are FLAGGED but NOT dropped.
* 1,084 VINs appear more than once → duplicated auctions, NOT treated as
  primary key.
* saledate format: YYYY-MM-DD (clean).
* country contains "Italya" (likely typo for "Italy").
* Negative prices/odometer: none found.
* sellingprice == 0 or mmr == 0: none found.
"""

import logging
from typing import Tuple

from pyspark.sql import DataFrame, SparkSession
from pyspark.sql import functions as F
from pyspark.sql.types import (
    DoubleType, IntegerType, LongType, StringType, TimestampType,
)

from src import config

logger = logging.getLogger(__name__)


# ── Public API ────────────────────────────────────────────────────────────────

def run_silver_layer(spark: SparkSession, df_bronze: DataFrame) -> DataFrame:
    """
    Clean and cast the Bronze DataFrame.  Writes result as Parquet.

    Steps (each step logs before/after row counts):
      1. Rename columns to snake_case / normalise names.
      2. Cast numeric and date columns.
      3. Trim & normalise text columns.
      4. Flag data quality issues (null-equivalent, outliers, duplicates).
      5. Write Parquet.

    Returns
    -------
    DataFrame
        Silver DataFrame with quality flags included.
    """
    logger.info("[SILVER] Starting Silver Layer transformation.")
    n_before = df_bronze.count()
    logger.info("[SILVER] Input rows: %d", n_before)
    print(f"[SILVER] Input rows: {n_before:,}")

    df = df_bronze

    # Step 1 — rename / normalise column names
    df = _rename_columns(df)
    _log_step("rename_columns", n_before, df)

    # Step 2 — cast types
    df = _cast_types(df)
    _log_step("cast_types", n_before, df)

    # Step 3 — normalise text values
    df = _normalise_text(df)
    _log_step("normalise_text", n_before, df)

    # Step 4 — data quality flags (no rows are dropped here)
    df = _add_quality_flags(df)
    _log_step("quality_flags", n_before, df)

    n_after = df.count()
    logger.info("[SILVER] Output rows: %d  (delta: %d)", n_after, n_after - n_before)
    print(f"[SILVER] Output rows: {n_after:,}  (delta: {n_after - n_before})")

    # Print quality summary
    _print_quality_summary(df)

    # Write Parquet
    logger.info("[SILVER] Writing Parquet → %s", config.SILVER_PARQUET)
    df.write.mode("overwrite").parquet(config.SILVER_PARQUET)
    logger.info("[SILVER] Done.")
    return df


# ── Step 1: Rename Columns ────────────────────────────────────────────────────

def _rename_columns(df: DataFrame) -> DataFrame:
    """
    Normalise column names:
      ID           → source_id
      sellingprice → selling_price
      saledate     → sale_date
      (all others are already snake_case-friendly lower)
    """
    rename_map = {
        "ID":           "source_id",
        "year":         "year",
        "make":         "make",
        "model":        "model",
        "trim":         "trim",
        "body":         "body",
        "transmission": "transmission",
        "vin":          "vin",
        "state":        "state",
        "condition":    "condition",
        "odometer":     "odometer",
        "color":        "color",
        "interior":     "interior",
        "seller":       "seller",
        "mmr":          "mmr",
        "sellingprice": "selling_price",
        "saledate":     "sale_date",
        "location":     "location",
        "country":      "country",
    }
    for old, new in rename_map.items():
        if old in df.columns:
            df = df.withColumnRenamed(old, new)
    return df


# ── Step 2: Cast Types ────────────────────────────────────────────────────────

def _cast_types(df: DataFrame) -> DataFrame:
    """
    Cast raw string columns to appropriate types.
    Failed casts produce NULL (Spark default behaviour for cast).
    """
    df = (
        df
        # IDs
        .withColumn("source_id",    F.col("source_id").cast(LongType()))
        # Numeric
        .withColumn("year",         F.col("year").cast(IntegerType()))
        .withColumn("condition",    F.col("condition").cast(DoubleType()))
        .withColumn("odometer",     F.col("odometer").cast(DoubleType()))
        .withColumn("mmr",          F.col("mmr").cast(DoubleType()))
        .withColumn("selling_price",F.col("selling_price").cast(DoubleType()))
        # Date — format is YYYY-MM-DD
        .withColumn("sale_date",    F.to_timestamp(F.col("sale_date"), "yyyy-MM-dd"))
    )
    return df


# ── Step 3: Normalise Text ────────────────────────────────────────────────────

_TEXT_COLS = [
    "make", "model", "trim", "body", "transmission",
    "vin", "state", "color", "interior", "seller",
    "location", "country",
]


def _normalise_text(df: DataFrame) -> DataFrame:
    """
    For all text columns:
      * strip leading/trailing whitespace
      * collapse multiple internal spaces
      * convert empty string to NULL
    For 'make', 'model', 'body', 'color', 'interior', 'location', 'country':
      * title-case (first letter of each word capitalised)
    For 'state', 'vin', 'transmission':
      * lowercase
    """
    # Strip + collapse + empty→null for all text cols
    for col in _TEXT_COLS:
        if col in df.columns:
            df = df.withColumn(
                col,
                F.when(
                    F.trim(F.regexp_replace(F.col(col), r"\s+", " ")) == "",
                    F.lit(None).cast(StringType()),
                ).otherwise(
                    F.trim(F.regexp_replace(F.col(col), r"\s+", " "))
                ),
            )

    # Title-case
    title_cols = ["make", "model", "body", "color", "interior", "location", "country"]
    for col in title_cols:
        if col in df.columns:
            df = df.withColumn(col, F.initcap(F.col(col)))

    # Lowercase
    lower_cols = ["state", "vin", "transmission"]
    for col in lower_cols:
        if col in df.columns:
            df = df.withColumn(col, F.lower(F.col(col)))

    # seller: strip only (preserve original casing for readability)
    if "seller" in df.columns:
        df = df.withColumn(
            "seller",
            F.when(
                F.trim(F.regexp_replace(F.col("seller"), r"\s+", " ")) == "",
                F.lit(None).cast(StringType()),
            ).otherwise(
                F.trim(F.regexp_replace(F.col("seller"), r"\s+", " "))
            ),
        )

    # trim (vehicle trim level) — preserve original mixed case
    if "trim" in df.columns:
        df = df.withColumn(
            "trim",
            F.when(
                F.trim(F.col("trim")) == "",
                F.lit(None).cast(StringType()),
            ).otherwise(F.trim(F.col("trim"))),
        )

    return df


# ── Step 4: Quality Flags ─────────────────────────────────────────────────────

def _add_quality_flags(df: DataFrame) -> DataFrame:
    """
    Add boolean flag columns for downstream monitoring.
    NO ROWS ARE DROPPED.

    Flags:
      dq_null_selling_price  — selling_price is NULL
      dq_null_mmr            — mmr is NULL
      dq_null_year           — year is NULL
      dq_null_sale_date      — sale_date is NULL after cast
      dq_selling_price_zero  — selling_price == 0
      dq_mmr_zero            — mmr == 0
      dq_odometer_negative   — odometer < 0
      dq_condition_outlier   — condition > CONDITION_OUTLIER_THRESHOLD or < 1
      dq_year_outlier        — year < YEAR_MIN or year > YEAR_MAX
    """
    threshold = config.CONDITION_OUTLIER_THRESHOLD

    df = (
        df
        .withColumn("dq_null_selling_price",  F.col("selling_price").isNull())
        .withColumn("dq_null_mmr",            F.col("mmr").isNull())
        .withColumn("dq_null_year",           F.col("year").isNull())
        .withColumn("dq_null_sale_date",      F.col("sale_date").isNull())
        .withColumn("dq_selling_price_zero",  F.col("selling_price") == 0)
        .withColumn("dq_mmr_zero",            F.col("mmr") == 0)
        .withColumn("dq_odometer_negative",
                    F.col("odometer").isNotNull() & (F.col("odometer") < 0))
        .withColumn("dq_condition_outlier",
                    F.col("condition").isNotNull() &
                    ((F.col("condition") > threshold) | (F.col("condition") < 1)))
        .withColumn("dq_year_outlier",
                    F.col("year").isNotNull() &
                    ((F.col("year") < config.YEAR_MIN) | (F.col("year") > config.YEAR_MAX)))
    )
    return df


# ── Helpers ───────────────────────────────────────────────────────────────────

def _log_step(step_name: str, n_before: int, df: DataFrame) -> None:
    n = df.count()
    logger.debug("[SILVER][%s] rows=%d  delta=%d", step_name, n, n - n_before)


def _print_quality_summary(df: DataFrame) -> None:
    flag_cols = [c for c in df.columns if c.startswith("dq_")]
    if not flag_cols:
        return

    print("\n[SILVER] Data Quality Summary:")
    total = df.count()
    agg_exprs = [F.sum(F.col(c).cast(LongType())).alias(c) for c in flag_cols]
    result = df.agg(*agg_exprs).collect()[0]
    for col in flag_cols:
        cnt = result[col] or 0
        pct = cnt / total * 100 if total else 0
        print(f"  {col:<35} {cnt:>7,}  ({pct:.2f}%)")
    print()

