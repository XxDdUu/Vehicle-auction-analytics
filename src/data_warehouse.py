"""
data_warehouse.py - Gold Layer orchestrator: builds all dimensions + fact.
"""

import logging
from typing import Tuple

from pyspark.sql import DataFrame, SparkSession

from src.dimensions import build_all_dimensions
from src.fact_sales  import build_fact_sales

logger = logging.getLogger(__name__)


def build_gold_layer(
    spark: SparkSession, df_silver: DataFrame
) -> Tuple[DataFrame, DataFrame, DataFrame, DataFrame, DataFrame]:
    """
    Build and persist the full Star Schema Gold Layer.

    Returns
    -------
    (dim_date, dim_vehicle, dim_seller, dim_location, fact_sales)
    """
    logger.info("[GOLD] ── Gold Layer start ──")

    dim_date, dim_vehicle, dim_seller, dim_location = build_all_dimensions(
        spark, df_silver
    )

    fact_sales = build_fact_sales(
        spark, df_silver, dim_date, dim_vehicle, dim_seller, dim_location
    )

    logger.info("[GOLD] ── Gold Layer complete ──")
    return dim_date, dim_vehicle, dim_seller, dim_location, fact_sales

