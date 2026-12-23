"""
tests/test_additional_facts.py - Unit tests for Fact_Monthly_Market_Summary and Fact_Vehicle_Reauction.
"""

from datetime import date, datetime
import pytest
from pyspark.sql import SparkSession
from pyspark.sql.types import (
    DateType, DoubleType, IntegerType, LongType, StringType, StructField, StructType, TimestampType,
)

from src.fact_additional import (
    build_fact_monthly_market_summary,
    build_fact_vehicle_reauction,
)


@pytest.fixture(scope="module")
def spark():
    session = (
        SparkSession.builder
        .appName("TestAdditionalFacts")
        .master("local[2]")
        .config("spark.sql.shuffle.partitions", "2")
        .config("spark.ui.enabled", "false")
        .getOrCreate()
    )
    yield session
    session.stop()


def test_fact_monthly_market_summary(spark):
    dim_date = spark.createDataFrame(
        [(20150110, date(2015, 1, 10), 2015, 1), (20150215, date(2015, 2, 15), 2015, 2)],
        schema=StructType([
            StructField("date_key", IntegerType()),
            StructField("sale_date", DateType()),
            StructField("year", IntegerType()),
            StructField("month", IntegerType()),
        ]),
    )
    dim_vehicle = spark.createDataFrame(
        [(1, "Ford"), (2, "Toyota")],
        schema=StructType([StructField("vehicle_key", IntegerType()), StructField("make", StringType())]),
    )
    fact_sales = spark.createDataFrame(
        [
            (1, 20150110, 1, 10000.0, 9500.0, 500.0, 1),
            (2, 20150110, 1, 12000.0, 12500.0, -500.0, 1),
            (3, 20150215, 2, 15000.0, 15000.0, 0.0, 1),
        ],
        schema=StructType([
            StructField("sales_key", LongType()),
            StructField("date_key", IntegerType()),
            StructField("vehicle_key", IntegerType()),
            StructField("selling_price", DoubleType()),
            StructField("mmr", DoubleType()),
            StructField("price_difference", DoubleType()),
            StructField("sales_count", IntegerType()),
        ]),
    )

    df = build_fact_monthly_market_summary(spark, fact_sales, dim_date, dim_vehicle, persist=False)
    rows = {(r.sale_month, r.make): r for r in df.collect()}
    assert len(rows) == 2
    assert rows[("2015-01", "Ford")].total_sales_count == 2
    assert rows[("2015-01", "Ford")].total_transaction_value == 22000.0
    assert rows[("2015-01", "Ford")].above_mmr_count == 1
    assert rows[("2015-01", "Ford")].below_mmr_count == 1
    assert rows[("2015-01", "Ford")].pct_above_mmr == 50.0
    assert rows[("2015-02", "Toyota")].equal_mmr_count == 1


def test_fact_vehicle_reauction(spark):
    silver_schema = StructType([
        StructField("source_id", LongType()),
        StructField("vin", StringType()),
        StructField("make", StringType()),
        StructField("model", StringType()),
        StructField("sale_date", TimestampType()),
        StructField("selling_price", DoubleType()),
        StructField("mmr", DoubleType()),
        StructField("odometer", DoubleType()),
    ])
    df_silver = spark.createDataFrame(
        [
            (101, "VIN_DUP_001", "Ford", "F-150", datetime(2015, 1, 1), 18000.0, 17500.0, 40000.0),
            (102, "VIN_DUP_001", "Ford", "F-150", datetime(2015, 1, 31), 17200.0, 17400.0, 40500.0),
            (103, "VIN_SINGLE", "Toyota", "Camry", datetime(2015, 1, 15), 14000.0, 13800.0, 30000.0),
            (104, None, "Honda", "Civic", datetime(2015, 1, 20), 11000.0, 11200.0, 50000.0),
        ],
        schema=silver_schema,
    )

    df = build_fact_vehicle_reauction(spark, df_silver, persist=False)
    rows = df.collect()
    assert len(rows) == 1
    r = rows[0]
    assert r.vin == "VIN_DUP_001"
    assert r.auction_count == 2
    assert r.days_between_auctions == 30
    assert r.first_selling_price == 18000.0
    assert r.last_selling_price == 17200.0
    assert r.price_delta == -800.0
    assert r.odometer_delta == 500.0
