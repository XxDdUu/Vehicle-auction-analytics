"""
spark_session.py - Singleton SparkSession factory.
"""

import logging
from pyspark.sql import SparkSession
from src import config

logger = logging.getLogger(__name__)


def get_spark(app_name: str | None = None, master: str | None = None) -> SparkSession:
    """
    Return (or create) the SparkSession.
    Subsequent calls return the existing session.
    """
    app_name = app_name or config.SPARK_APP_NAME
    master   = master   or config.SPARK_MASTER

    spark = (
        SparkSession.builder
        .appName(app_name)
        .master(master)
        # Avoids timezone issues when reading timestamps
        .config("spark.sql.session.timeZone", "UTC")
        # Enable adaptive query execution
        .config("spark.sql.adaptive.enabled", "true")
        .getOrCreate()
    )

    spark.sparkContext.setLogLevel(config.SPARK_LOG_LEVEL)
    logger.info("SparkSession ready — master=%s  app=%s", master, app_name)
    return spark


def stop_spark() -> None:
    """Stop the active SparkSession if one exists."""
    active = SparkSession.getActiveSession()
    if active:
        logger.info("Stopping SparkSession.")
        active.stop()

