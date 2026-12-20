"""
fact_sales.py - Gold Layer: build Fact_Sales table.

Grain: one row = one auction transaction.

Computed columns
----------------
  price_difference     = selling_price - mmr
  price_difference_pct = (selling_price - mmr) / mmr * 100   (NULL when mmr = 0)
  sales_count          = 1 (per transaction)

Foreign-key integrity
---------------------
  After joining each dimension, rows with missing keys are set to the
  UNKNOWN sentinel key (-1) — NO TRANSACTION IS LOST.
"""

import logging

from pyspark.sql import DataFrame, SparkSession
from pyspark.sql import functions as F
from pyspark.sql.types import IntegerType, LongType

from src import config

logger = logging.getLogger(__name__)

UNK_KEY = config.UNKNOWN_INT_KEY   # -1
UNK     = config.UNKNOWN_SENTINEL  # "Unknown"


# ── Public API ────────────────────────────────────────────────────────────────

def build_fact_sales(
    spark: SparkSession,
    df_silver:    DataFrame,
    dim_date:     DataFrame,
    dim_vehicle:  DataFrame,
    dim_seller:   DataFrame,
    dim_location: DataFrame,
) -> DataFrame:
    """
    Build Fact_Sales by joining Silver data to each dimension.

    Returns
    -------
    DataFrame
        fact_sales Parquet-backed DataFrame.
    """
    logger.info("[GOLD][fact_sales] Building Fact_Sales …")
    n_before = df_silver.count()
    logger.info("[GOLD][fact_sales] Silver input rows: %d", n_before)
    print(f"[GOLD][fact_sales] Silver input rows: {n_before:,}")

    df = df_silver

    # ── 1. Join Dim_Date ──────────────────────────────────────────────────────
    dim_date_slim = dim_date.select(
        F.col("date_key"),
        F.col("sale_date").alias("_dim_date"),
    )
    df = (
        df
        .withColumn("_sale_date_only", F.to_date(F.col("sale_date")))
        .join(
            dim_date_slim,
            F.col("_sale_date_only") == F.col("_dim_date"),
            how="left",
        )
        .withColumn("date_key",
                    F.coalesce(F.col("date_key"), F.lit(UNK_KEY)))
        .drop("_dim_date", "_sale_date_only")
    )
    _check_fk_nulls(df, "date_key", n_before)

    # ── 2. Join Dim_Vehicle ───────────────────────────────────────────────────
    dim_vehicle_slim = dim_vehicle.filter(
        F.col("vehicle_key") != UNK_KEY
    ).select(
        "vehicle_key", "make", "model", "trim", "body",
        "transmission", "manufacture_year", "color", "interior",
    )

    # Build join key from silver side — same coalescing as in dimensions.py
    vehicle_join_cols = ["make", "model", "trim", "body", "transmission",
                         "color", "interior"]

    # Rename dim columns to avoid ambiguity
    for c in vehicle_join_cols:
        dim_vehicle_slim = dim_vehicle_slim.withColumnRenamed(c, f"_dv_{c}")
    dim_vehicle_slim = dim_vehicle_slim.withColumnRenamed("manufacture_year", "_dv_year")

    join_cond = (
        (F.coalesce(F.col("make"), F.lit(UNK))         == F.col("_dv_make")) &
        (F.coalesce(F.col("model"), F.lit(UNK))        == F.col("_dv_model")) &
        (F.coalesce(F.col("trim"), F.lit(UNK))         == F.col("_dv_trim")) &
        (F.coalesce(F.col("body"), F.lit(UNK))         == F.col("_dv_body")) &
        (F.coalesce(F.col("transmission"), F.lit(UNK)) == F.col("_dv_transmission")) &
        (F.coalesce(F.col("color"), F.lit(UNK))        == F.col("_dv_color")) &
        (F.coalesce(F.col("interior"), F.lit(UNK))     == F.col("_dv_interior")) &
        (F.coalesce(F.col("year").cast(IntegerType()), F.lit(-9999)) == F.col("_dv_year"))
    )

    df = (
        df.join(dim_vehicle_slim, on=join_cond, how="left")
        .withColumn("vehicle_key",
                    F.coalesce(F.col("vehicle_key"), F.lit(UNK_KEY)))
        .drop(*[c for c in df.columns if c.startswith("_dv_")])
    )
    _check_fk_nulls(df, "vehicle_key", n_before)

    # ── 3. Join Dim_Seller ────────────────────────────────────────────────────
    dim_seller_slim = dim_seller.filter(
        F.col("seller_key") != UNK_KEY
    ).withColumnRenamed("seller_name", "_ds_seller")

    df = (
        df.join(
            dim_seller_slim,
            F.coalesce(F.col("seller"), F.lit(UNK)) == F.col("_ds_seller"),
            how="left",
        )
        .withColumn("seller_key",
                    F.coalesce(F.col("seller_key"), F.lit(UNK_KEY)))
        .drop("_ds_seller")
    )
    _check_fk_nulls(df, "seller_key", n_before)

    # ── 4. Join Dim_Location ──────────────────────────────────────────────────
    dim_location_slim = dim_location.filter(
        F.col("location_key") != UNK_KEY
    ).select(
        "location_key",
        F.col("state").alias("_dl_state"),
        F.col("location").alias("_dl_location"),
        F.col("country").alias("_dl_country"),
    )

    join_loc = (
        (F.coalesce(F.col("state"), F.lit(UNK))    == F.col("_dl_state")) &
        (F.coalesce(F.col("location"), F.lit(UNK)) == F.col("_dl_location")) &
        (F.coalesce(F.col("country"), F.lit(UNK))  == F.col("_dl_country"))
    )

    df = (
        df.join(dim_location_slim, on=join_loc, how="left")
        .withColumn("location_key",
                    F.coalesce(F.col("location_key"), F.lit(UNK_KEY)))
        .drop("_dl_state", "_dl_location", "_dl_country")
    )
    _check_fk_nulls(df, "location_key", n_before)

    # ── 5. Computed Metrics ───────────────────────────────────────────────────
    df = (
        df
        .withColumn("price_difference",
                    F.col("selling_price") - F.col("mmr"))
        .withColumn("price_difference_pct",
                    F.when(
                        F.col("mmr").isNotNull() & (F.col("mmr") > 0),
                        (F.col("selling_price") - F.col("mmr")) / F.col("mmr") * 100,
                    ).otherwise(F.lit(None).cast("double")))
        .withColumn("sales_count", F.lit(1).cast(IntegerType()))
    )

    # ── 6. Add surrogate sales_key ────────────────────────────────────────────
    df = df.withColumn("sales_key", F.monotonically_increasing_id())

    # ── 7. Select Fact columns ────────────────────────────────────────────────
    fact = df.select(
        F.col("sales_key"),
        F.col("source_id"),
        F.col("date_key"),
        F.col("vehicle_key"),
        F.col("seller_key"),
        F.col("location_key"),
        F.col("condition"),
        F.col("odometer"),
        F.col("mmr"),
        F.col("selling_price"),
        F.col("price_difference"),
        F.col("price_difference_pct"),
        F.col("sales_count"),
        # Carry DQ flags for reporting
        *[c for c in df.columns if c.startswith("dq_")],
    )

    n_after = fact.count()
    logger.info("[GOLD][fact_sales] Output rows: %d (delta: %d)", n_after, n_after - n_before)
    print(f"[GOLD][fact_sales] Output rows: {n_after:,}  (delta: {n_after - n_before})")

    _verify_fk_integrity(fact)

    # Write Parquet
    logger.info("[GOLD][fact_sales] Writing Parquet → %s", config.GOLD_FACT_SALES)
    fact.write.mode("overwrite").parquet(config.GOLD_FACT_SALES)
    logger.info("[GOLD][fact_sales] Done.")

    return fact


# ── Helpers ───────────────────────────────────────────────────────────────────

def _check_fk_nulls(df: DataFrame, key_col: str, n_before: int) -> None:
    """Log how many rows ended up with UNKNOWN sentinel after a join."""
    n_total = df.count()
    n_unk = df.filter(F.col(key_col) == UNK_KEY).count()
    logger.info(
        "[GOLD][fact_sales] After joining %s: total=%d  unknown_key=%d",
        key_col, n_total, n_unk,
    )
    if n_total != n_before:
        logger.warning(
            "[GOLD][fact_sales] Row count changed after joining %s: before=%d  after=%d",
            key_col, n_before, n_total,
        )
        print(f"  [WARNING] Row count changed after {key_col} join: {n_before} → {n_total}")


def _verify_fk_integrity(fact: DataFrame) -> None:
    """Print FK null/unknown rates for each dimension key."""
    print("\n[GOLD][fact_sales] Foreign Key Integrity Check:")
    total = fact.count()
    for col in ["date_key", "vehicle_key", "seller_key", "location_key"]:
        n_unk = fact.filter(F.col(col) == UNK_KEY).count()
        pct   = n_unk / total * 100 if total else 0
        status = "✓" if n_unk == 0 else "⚠"
        print(f"  {status} {col:<20} unknown_key={n_unk:>7,}  ({pct:.2f}%)")
    print()

