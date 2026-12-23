"""
main.py - Pipeline entry point.

Usage:
    python3 -m src.main

Environment variables (optional):
    VAA_DATA_DIR   Override data directory root
    VAA_RAW_CSV    Override raw CSV filename (default: sell_car1.csv)
    SPARK_MASTER   Spark master URL (default: local[*])
    SPARK_LOG_LEVEL WARN | INFO | DEBUG (default: WARN)
"""

import argparse
import logging
import sys
import time
from pathlib import Path

# ── Logging setup (before any imports that use loggers) ───────────────────────
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s — %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S",
    handlers=[logging.StreamHandler(sys.stdout)],
)
logger = logging.getLogger(__name__)

# ── Project imports ───────────────────────────────────────────────────────────
from src import config
from src.spark_session  import get_spark, stop_spark
from src.ingestion      import run_bronze_layer
from src.cleaning       import run_silver_layer
from src.data_warehouse import build_gold_layer
from src.analytics      import run_all_analytics
from src.olap           import run_all_olap_queries
from src.export_web     import run_web_export


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Vehicle Auction Analytics — ETL, Star Schema, Analytics & OLAP Pipeline"
    )
    parser.add_argument(
        "--stage",
        choices=["all", "etl", "analytics", "olap", "web"],
        default="all",
        help="Pipeline stage to execute: 'all' (default), 'etl', 'analytics', 'olap', or 'web'"
    )
    args = parser.parse_args()

    t_start = time.time()
    print("=" * 70)
    print("  Vehicle Auction Analytics — ETL & Business Analytics Pipeline")
    print(f"  Execution Stage : {args.stage.upper()}")
    print("=" * 70)
    print(f"  Raw CSV   : {config.RAW_CSV_PATH}")
    print(f"  Bronze    : {config.BRONZE_PARQUET}")
    print(f"  Silver    : {config.SILVER_PARQUET}")
    print(f"  Gold      : {config.GOLD_DIR}")
    print(f"  Reports   : {config.REPORTS_DIR}")
    print(f"  OLAP      : {config.REPORTS_OLAP_DIR}")
    print("=" * 70 + "\n")

    # Ensure output directories exist
    for d in [config.BRONZE_DIR, config.SILVER_DIR, config.GOLD_DIR, config.REPORTS_DIR, config.REPORTS_OLAP_DIR]:
        Path(d).mkdir(parents=True, exist_ok=True)

    # ── Spark Session ─────────────────────────────────────────────────────────
    spark = get_spark()
    logger.info("Spark version: %s", spark.version)

    try:
        df_silver = None
        fact_sales = None
        dim_date = dim_vehicle = dim_seller = dim_location = None

        if args.stage in ["all", "etl"]:
            # ── Bronze Layer ──────────────────────────────────────────────────
            t0 = time.time()
            print("\n[1/6] BRONZE LAYER — Raw ingestion")
            df_bronze = run_bronze_layer(spark)
            print(f"      Done in {time.time()-t0:.1f}s")

            # ── Silver Layer ──────────────────────────────────────────────────
            t0 = time.time()
            print("\n[2/6] SILVER LAYER — Cleaning & validation")
            df_silver = run_silver_layer(spark, df_bronze)
            df_silver.cache()
            print(f"      Done in {time.time()-t0:.1f}s")

            # ── Gold Layer ────────────────────────────────────────────────────
            t0 = time.time()
            print("\n[3/6] GOLD LAYER — Star Schema")
            dim_date, dim_vehicle, dim_seller, dim_location, fact_sales = \
                build_gold_layer(spark, df_silver)
            dim_date.cache()
            dim_vehicle.cache()
            dim_seller.cache()
            dim_location.cache()
            fact_sales.cache()
            print(f"      Done in {time.time()-t0:.1f}s")

        if args.stage in ["all", "analytics"]:
            # ── Analytics ─────────────────────────────────────────────────────
            t0 = time.time()
            print("\n[4/6] ANALYTICS — 16 Business Queries")
            if fact_sales is None:
                dim_date = spark.read.parquet(config.GOLD_DIM_DATE)
                dim_vehicle = spark.read.parquet(config.GOLD_DIM_VEHICLE)
                dim_seller = spark.read.parquet(config.GOLD_DIM_SELLER)
                dim_location = spark.read.parquet(config.GOLD_DIM_LOCATION)
                fact_sales = spark.read.parquet(config.GOLD_FACT_SALES)

            run_all_analytics(
                spark, fact_sales,
                dim_date, dim_vehicle, dim_seller, dim_location,
            )
            print(f"      Done in {time.time()-t0:.1f}s")

        if args.stage in ["all", "olap"]:
            # ── OLAP Processing ───────────────────────────────────────────────
            t0 = time.time()
            print("\n[5/6] OLAP ENGINE — Multi-Dimensional Analysis (Spark SQL)")
            run_all_olap_queries(spark, export_csv=True)
            print(f"      Done in {time.time()-t0:.1f}s")

        if args.stage in ["all", "web"]:
            # ── Web Demo Export ───────────────────────────────────────────────
            t0 = time.time()
            print("\n[6/6] WEB EXPORT — Gold Layer → web-demo/data")
            run_web_export(spark)
            print(f"      Done in {time.time()-t0:.1f}s")

    finally:
        stop_spark()

    elapsed = time.time() - t_start
    print("\n" + "=" * 70)
    print(f"  Pipeline stage '{args.stage}' complete in {elapsed:.1f}s")
    print("  Output:")
    print(f"    Bronze  → {config.BRONZE_PARQUET}")
    print(f"    Silver  → {config.SILVER_PARQUET}")
    print(f"    Gold    → {config.GOLD_DIR}")
    print(f"    Reports → {config.REPORTS_DIR}")
    print(f"    OLAP    → {config.REPORTS_OLAP_DIR}")
    print("=" * 70)


if __name__ == "__main__":
    main()

