"""
ingestion.py - Bronze Layer: read raw CSV → validate schema → write Parquet.

Rules
-----
* Do NOT drop any rows at this stage.
* Do NOT modify values.
* Validate column presence against config.EXPECTED_CSV_COLUMNS.
* Log row count before writing.
"""

import logging
import os
from pathlib import Path

from pyspark.sql import DataFrame, SparkSession

from src import config

logger = logging.getLogger(__name__)


# ── Public API ────────────────────────────────────────────────────────────────

def run_bronze_layer(spark: SparkSession) -> DataFrame:
    """
    Read raw CSV, validate schema, persist as Parquet in Bronze layer.

    Returns
    -------
    DataFrame
        The raw Bronze DataFrame (all columns, all rows).
    """
    _check_csv_exists(config.RAW_CSV_PATH)

    logger.info("[BRONZE] Reading CSV: %s", config.RAW_CSV_PATH)

    df_raw = (
        spark.read
        .option("header", "true")
        .option("inferSchema", "false")      # keep everything as string at bronze
        .option("multiLine", "false")
        .option("encoding", "UTF-8")
        .option("quote", '"')
        .option("escape", '"')
        .csv(config.RAW_CSV_PATH)
    )

    _validate_schema(df_raw)

    row_count = df_raw.count()
    logger.info("[BRONZE] Input row count: %d", row_count)
    print(f"[BRONZE] Input row count: {row_count:,}")

    # Persist as Parquet — overwrite to allow re-runs
    logger.info("[BRONZE] Writing Parquet → %s", config.BRONZE_PARQUET)
    (
        df_raw.write
        .mode("overwrite")
        .parquet(config.BRONZE_PARQUET)
    )
    logger.info("[BRONZE] Done.")
    return df_raw


# ── Helpers ───────────────────────────────────────────────────────────────────

def _check_csv_exists(path: str) -> None:
    if not Path(path).exists():
        raise FileNotFoundError(
            f"[BRONZE] Raw CSV not found at: {path}\n"
            f"Set the VAA_RAW_CSV environment variable or place the file at {config.RAW_DIR}/"
        )
    logger.info("[BRONZE] CSV found: %s  (size %.1f MB)", path, os.path.getsize(path) / 1_048_576)


def _validate_schema(df: DataFrame) -> None:
    actual_cols  = set(df.columns)
    expected     = config.EXPECTED_CSV_COLUMNS
    missing      = expected - actual_cols
    extra        = actual_cols - expected

    if missing:
        raise ValueError(
            f"[BRONZE] Schema validation FAILED.\n"
            f"  Missing columns : {sorted(missing)}\n"
            f"  Actual columns  : {sorted(actual_cols)}"
        )
    if extra:
        logger.warning("[BRONZE] Unexpected extra columns: %s (will be kept)", sorted(extra))

    logger.info("[BRONZE] Schema validation passed. Columns: %s", sorted(actual_cols))

