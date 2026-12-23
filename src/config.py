"""
config.py - Configuration settings for the Vehicle Auction Analytics pipeline.
All paths are relative to the project root; no hardcoded absolute paths.
"""

import os
from pathlib import Path

# ── Project Root ─────────────────────────────────────────────────────────────
# Resolved from this file's location: src/ -> project root
PROJECT_ROOT = Path(__file__).resolve().parent.parent

# ── Data Directories ─────────────────────────────────────────────────────────
DATA_DIR       = PROJECT_ROOT / "data"
RAW_DIR        = DATA_DIR / "raw"
BRONZE_DIR     = DATA_DIR / "bronze"
SILVER_DIR     = DATA_DIR / "silver"
GOLD_DIR       = DATA_DIR / "gold"
REPORTS_DIR    = PROJECT_ROOT / "reports"
REPORTS_OLAP_DIR = REPORTS_DIR / "olap"

# Allow environment variable overrides
if os.environ.get("VAA_DATA_DIR"):
    DATA_DIR    = Path(os.environ["VAA_DATA_DIR"])
    RAW_DIR     = DATA_DIR / "raw"
    BRONZE_DIR  = DATA_DIR / "bronze"
    SILVER_DIR  = DATA_DIR / "silver"
    GOLD_DIR    = DATA_DIR / "gold"

# ── Input File ────────────────────────────────────────────────────────────────
RAW_CSV_FILENAME = os.environ.get("VAA_RAW_CSV", "sell_car1.csv")
# First look next to the CSV at the project root; fallback to data/raw/
_root_csv = PROJECT_ROOT / RAW_CSV_FILENAME
_raw_csv  = RAW_DIR / RAW_CSV_FILENAME
RAW_CSV_PATH = str(_root_csv) if _root_csv.exists() else str(_raw_csv)

# ── Layer Parquet Paths ───────────────────────────────────────────────────────
BRONZE_PARQUET = str(BRONZE_DIR / "vehicle_sales_bronze")
SILVER_PARQUET = str(SILVER_DIR / "vehicle_sales_silver")

GOLD_DIM_DATE     = str(GOLD_DIR / "dim_date")
GOLD_DIM_VEHICLE  = str(GOLD_DIR / "dim_vehicle")
GOLD_DIM_SELLER   = str(GOLD_DIR / "dim_seller")
GOLD_DIM_LOCATION = str(GOLD_DIR / "dim_location")
GOLD_FACT_SALES   = str(GOLD_DIR / "fact_sales")
GOLD_FACT_MONTHLY_SUMMARY = str(GOLD_DIR / "fact_monthly_market_summary")
GOLD_FACT_REAUCTION       = str(GOLD_DIR / "fact_vehicle_reauction")

# ── Web Demo ─────────────────────────────────────────────────────────────────
WEB_DATA_JS = str(PROJECT_ROOT / "web-demo" / "data" / "warehouse-data.js")

# ── Spark Settings ────────────────────────────────────────────────────────────
SPARK_APP_NAME  = "VehicleAuctionAnalytics"
SPARK_MASTER    = os.environ.get("SPARK_MASTER", "local[*]")
SPARK_LOG_LEVEL = os.environ.get("SPARK_LOG_LEVEL", "WARN")

# ── Expected CSV Columns (schema validation) ───────────────────────────────────
EXPECTED_CSV_COLUMNS = {
    "ID", "year", "make", "model", "trim", "body", "transmission",
    "vin", "state", "condition", "odometer", "color", "interior",
    "seller", "mmr", "sellingprice", "saledate", "location", "country",
}

# ── Data Quality Thresholds ────────────────────────────────────────────────────
# condition values considered outliers (flag only, NOT removed)
CONDITION_OUTLIER_THRESHOLD = 50   # scale appears to be 1-49 integer
YEAR_MIN = 1980
YEAR_MAX = 2030

# ── Sentinel for Unknown Dimension Members ─────────────────────────────────────
UNKNOWN_SENTINEL = "Unknown"
UNKNOWN_INT_KEY  = -1

