"""
fact_additional.py - Gold Layer: build supplementary Fact tables.

1. Fact_Monthly_Market_Summary (Aggregate Fact)
   Grain: one row = one (year, month, make) combination.
   Speeds up monthly OLAP roll-ups, MMR tracking, and dashboard queries.

2. Fact_Vehicle_Reauction (Accumulating Snapshot Fact)
   Grain: one row = one distinct VIN that appeared >= 2 times across auctions.
   Captures re-auction frequency, time between auctions, price delta, and odometer delta.
"""

import logging

from pyspark.sql import DataFrame, SparkSession, Window
from pyspark.sql import functions as F

from src import config

logger = logging.getLogger(__name__)


def build_fact_monthly_market_summary(
    spark: SparkSession,
    fact_sales: DataFrame,
    dim_date: DataFrame,
    dim_vehicle: DataFrame,
    persist: bool = True,
) -> DataFrame:
    """
    Build Fact_Monthly_Market_Summary from Fact_Sales, Dim_Date, and Dim_Vehicle.
    """
    logger.info("[GOLD][fact_monthly_market_summary] Building aggregate fact table...")

    joined = (
        fact_sales.alias("f")
        .join(
            dim_date.filter(F.col("date_key") != config.UNKNOWN_INT_KEY).alias("d"),
            F.col("f.date_key") == F.col("d.date_key"),
            how="inner",
        )
        .join(
            dim_vehicle.alias("v"),
            F.col("f.vehicle_key") == F.col("v.vehicle_key"),
            how="left",
        )
    )

    summary = (
        joined
        .withColumn("sale_month", F.date_format(F.col("d.sale_date"), "yyyy-MM"))
        .withColumn("make_clean", F.coalesce(F.col("v.make"), F.lit(config.UNKNOWN_SENTINEL)))
        .groupBy(
            F.col("d.year").alias("year"),
            F.col("d.month").alias("month"),
            F.col("sale_month"),
            F.col("make_clean").alias("make"),
        )
        .agg(
            F.sum("f.sales_count").alias("total_sales_count"),
            F.round(F.sum("f.selling_price"), 2).alias("total_transaction_value"),
            F.round(F.avg("f.selling_price"), 2).alias("avg_selling_price"),
            F.round(F.avg("f.mmr"), 2).alias("avg_mmr"),
            F.round(F.avg("f.price_difference"), 2).alias("avg_price_difference"),
            F.sum(F.when(F.col("f.selling_price") > F.col("f.mmr"), 1).otherwise(0)).alias("above_mmr_count"),
            F.sum(F.when(F.col("f.selling_price") < F.col("f.mmr"), 1).otherwise(0)).alias("below_mmr_count"),
            F.sum(F.when(F.col("f.selling_price") == F.col("f.mmr"), 1).otherwise(0)).alias("equal_mmr_count"),
        )
        .withColumn(
            "pct_above_mmr",
            F.round(F.col("above_mmr_count") * 100.0 / F.col("total_sales_count"), 2),
        )
        .withColumn("summary_key", F.monotonically_increasing_id())
        .select(
            "summary_key",
            "year",
            "month",
            "sale_month",
            "make",
            "total_sales_count",
            "total_transaction_value",
            "avg_selling_price",
            "avg_mmr",
            "avg_price_difference",
            "above_mmr_count",
            "below_mmr_count",
            "equal_mmr_count",
            "pct_above_mmr",
        )
        .orderBy("sale_month", F.desc("total_transaction_value"))
    )

    n_rows = summary.count()
    logger.info("[GOLD][fact_monthly_market_summary] Rows: %d", n_rows)
    print(f"[GOLD][fact_monthly_market_summary] Rows: {n_rows:,}")

    if persist:
        summary.write.mode("overwrite").parquet(config.GOLD_FACT_MONTHLY_SUMMARY)
        logger.info("[GOLD][fact_monthly_market_summary] Written → %s", config.GOLD_FACT_MONTHLY_SUMMARY)

    return summary


def build_fact_vehicle_reauction(
    spark: SparkSession,
    df_silver: DataFrame,
    persist: bool = True,
) -> DataFrame:
    """
    Build Fact_Vehicle_Reauction for VINs appearing >= 2 times in Silver Layer.
    """
    logger.info("[GOLD][fact_vehicle_reauction] Building re-auction snapshot fact table...")

    valid_vin = (
        df_silver
        .filter(
            F.col("vin").isNotNull()
            & (F.trim(F.col("vin")) != "")
            & F.col("sale_date").isNotNull()
        )
        .withColumn("sale_date_only", F.to_date(F.col("sale_date")))
    )

    w_asc = Window.partitionBy("vin").orderBy(F.col("sale_date_only").asc(), F.col("source_id").asc())
    w_desc = Window.partitionBy("vin").orderBy(F.col("sale_date_only").desc(), F.col("source_id").desc())
    w_all = Window.partitionBy("vin")

    ranked = (
        valid_vin
        .withColumn("auction_count", F.count("*").over(w_all))
        .filter(F.col("auction_count") >= 2)
        .withColumn("rn_first", F.row_number().over(w_asc))
        .withColumn("rn_last", F.row_number().over(w_desc))
    )

    reauction = (
        ranked
        .groupBy("vin")
        .agg(
            F.max("auction_count").alias("auction_count"),
            F.max(F.when(F.col("rn_first") == 1, F.coalesce(F.col("make"), F.lit(config.UNKNOWN_SENTINEL)))).alias("make"),
            F.max(F.when(F.col("rn_first") == 1, F.coalesce(F.col("model"), F.lit(config.UNKNOWN_SENTINEL)))).alias("model"),
            F.min("sale_date_only").alias("first_sale_date"),
            F.max("sale_date_only").alias("last_sale_date"),
            F.max(F.when(F.col("rn_first") == 1, F.col("selling_price"))).alias("first_selling_price"),
            F.max(F.when(F.col("rn_last") == 1, F.col("selling_price"))).alias("last_selling_price"),
            F.round(F.avg("mmr"), 2).alias("avg_mmr"),
            F.max(F.when(F.col("rn_first") == 1, F.col("odometer"))).alias("first_odometer"),
            F.max(F.when(F.col("rn_last") == 1, F.col("odometer"))).alias("last_odometer"),
        )
        .withColumn("days_between_auctions", F.datediff(F.col("last_sale_date"), F.col("first_sale_date")))
        .withColumn("price_delta", F.round(F.col("last_selling_price") - F.col("first_selling_price"), 2))
        .withColumn("odometer_delta", F.round(F.col("last_odometer") - F.col("first_odometer"), 2))
        .withColumn("reauction_key", F.monotonically_increasing_id())
        .select(
            "reauction_key",
            "vin",
            "make",
            "model",
            "auction_count",
            "first_sale_date",
            "last_sale_date",
            "days_between_auctions",
            "first_selling_price",
            "last_selling_price",
            "price_delta",
            "avg_mmr",
            "first_odometer",
            "last_odometer",
            "odometer_delta",
        )
        .orderBy(F.desc("auction_count"), F.desc("days_between_auctions"))
    )

    n_rows = reauction.count()
    logger.info("[GOLD][fact_vehicle_reauction] Re-auctioned VINs: %d", n_rows)
    print(f"[GOLD][fact_vehicle_reauction] Re-auctioned VINs: {n_rows:,}")

    if persist:
        reauction.write.mode("overwrite").parquet(config.GOLD_FACT_REAUCTION)
        logger.info("[GOLD][fact_vehicle_reauction] Written → %s", config.GOLD_FACT_REAUCTION)

    return reauction
