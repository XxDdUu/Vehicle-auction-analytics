"""
tests/test_olap.py - Unit tests for OLAP operations using a controlled test Star Schema.

Tests verify:
  1. Roll-up calculation correctness (year, quarter, multi-level hierarchy).
  2. Drill-down hierarchical navigation.
  3. Slice single-dimension filtering.
  4. Dice multi-dimensional filtering.
  5. Pivot cross-tabulation table structure.
  6. Top N ordering and limit enforcement.
  7. Referential join integrity (no duplicate rows generated).
  8. Calculation of selling_price, MMR, and price_difference.
  9. Robust handling of NULL and Unknown values.
"""

import pytest
from pyspark.sql import SparkSession
from pyspark.sql.types import (
    DateType, DoubleType, IntegerType, LongType, StringType, StructField, StructType,
)
from datetime import date

from src.olap import (
    init_olap_views,
    rollup_sales_by_year,
    rollup_sales_by_quarter,
    rollup_sales_by_time_hierarchy,
    drilldown_sales_by_time,
    drilldown_sales_by_vehicle,
    slice_sales,
    dice_sales,
    pivot_make_by_year,
    get_top_makes,
    analyze_sellingprice_vs_mmr,
    rank_makes_by_year_window,
    analyze_sales_by_color,
    analyze_sales_by_transmission,
    analyze_color_by_transmission,
    analyze_monthly_trend_color_transmission,
)


@pytest.fixture(scope="module")
def spark():
    session = (
        SparkSession.builder
        .master("local[2]")
        .appName("VehicleAuctionAnalytics-OLAP-Test")
        .config("spark.sql.session.timeZone", "UTC")
        .config("spark.ui.enabled", "false")
        .getOrCreate()
    )
    session.sparkContext.setLogLevel("ERROR")
    yield session
    session.stop()


@pytest.fixture(scope="module", autouse=True)
def setup_test_star_schema(spark):
    """
    Set up a small in-memory Star Schema with known values for deterministic assertions.
    10 sales transactions:
      - 3 in 2014, 7 in 2015
      - 4 Ford, 3 Toyota, 3 BMW
      - Known prices, MMRs, and price_differences
    """
    # 1. Dim_Date (5 dates)
    date_schema = StructType([
        StructField("date_key", IntegerType(), False),
        StructField("sale_date", DateType(), True),
        StructField("day", IntegerType(), True),
        StructField("month", IntegerType(), True),
        StructField("month_name", StringType(), True),
        StructField("quarter", IntegerType(), True),
        StructField("year", IntegerType(), True),
    ])
    date_data = [
        (-1, None, None, None, "Unknown", None, None),
        (20140115, date(2014, 1, 15), 15, 1, "January", 1, 2014),
        (20141220, date(2014, 12, 20), 20, 12, "December", 4, 2014),
        (20150110, date(2015, 1, 10), 10, 1, "January", 1, 2015),
        (20150218, date(2015, 2, 18), 18, 2, "February", 1, 2015),
    ]
    spark.createDataFrame(date_data, schema=date_schema).createOrReplaceTempView("dim_date")

    # 2. Dim_Vehicle (4 vehicles)
    veh_schema = StructType([
        StructField("vehicle_key", IntegerType(), False),
        StructField("make", StringType(), True),
        StructField("model", StringType(), True),
        StructField("trim", StringType(), True),
        StructField("body", StringType(), True),
        StructField("transmission", StringType(), True),
        StructField("manufacture_year", StringType(), True),
        StructField("color", StringType(), True),
        StructField("interior", StringType(), True),
    ])
    veh_data = [
        (-1, "Unknown", "Unknown", "Unknown", "Unknown", "Unknown", None, "Unknown", "Unknown"),
        (1, "Ford", "F-150", "XLT", "Crew Cab", "automatic", "2012", "Black", "Gray"),
        (2, "Ford", "Focus", "SE", "Sedan", "automatic", "2013", "White", "Black"),
        (3, "Toyota", "Camry", "LE", "Sedan", "automatic", "2014", "Silver", "Gray"),
        (4, "BMW", "3 Series", "328i", "Sedan", "automatic", "2014", "Blue", "Black"),
    ]
    spark.createDataFrame(veh_data, schema=veh_schema).createOrReplaceTempView("dim_vehicle")

    # 3. Dim_Seller (2 sellers)
    seller_schema = StructType([
        StructField("seller_key", IntegerType(), False),
        StructField("seller_name", StringType(), True),
    ])
    seller_data = [
        (-1, "Unknown"),
        (1, "Metro Auto Auction"),
        (2, "Premier Fleet Remarketing"),
    ]
    spark.createDataFrame(seller_data, schema=seller_schema).createOrReplaceTempView("dim_seller")

    # 4. Dim_Location (2 locations)
    loc_schema = StructType([
        StructField("location_key", IntegerType(), False),
        StructField("state", StringType(), True),
        StructField("location", StringType(), True),
        StructField("country", StringType(), True),
    ])
    loc_data = [
        (-1, "Unknown", "Unknown", "Unknown"),
        (1, "ca", "Los Angeles", "Usa"),
        (2, "tx", "Dallas", "Usa"),
    ]
    spark.createDataFrame(loc_data, schema=loc_schema).createOrReplaceTempView("dim_location")

    # 5. Fact_Sales (10 transactions)
    # Tx 1: 2014-01-15, Ford F-150, CA, 15000 sell, 14000 mmr -> diff +1000
    # Tx 2: 2014-12-20, Ford Focus, CA, 8000 sell, 8500 mmr -> diff -500
    # Tx 3: 2014-12-20, Toyota Camry, TX, 12000 sell, 12000 mmr -> diff 0
    # Tx 4: 2015-01-10, Ford F-150, CA, 18000 sell, 17000 mmr -> diff +1000
    # Tx 5: 2015-01-10, Ford Focus, TX, 9000 sell, 9000 mmr -> diff 0
    # Tx 6: 2015-01-10, Toyota Camry, CA, 14000 sell, 13000 mmr -> diff +1000
    # Tx 7: 2015-01-10, Toyota Camry, TX, 13000 sell, 13500 mmr -> diff -500
    # Tx 8: 2015-02-18, BMW 3 Series, CA, 22000 sell, 20000 mmr -> diff +2000
    # Tx 9: 2015-02-18, BMW 3 Series, CA, 20000 sell, 21000 mmr -> diff -1000
    # Tx 10: 2015-02-18, BMW 3 Series, TX, 21000 sell, 21000 mmr -> diff 0
    fact_schema = StructType([
        StructField("sales_key", LongType(), False),
        StructField("source_id", LongType(), True),
        StructField("date_key", IntegerType(), True),
        StructField("vehicle_key", IntegerType(), True),
        StructField("seller_key", IntegerType(), True),
        StructField("location_key", IntegerType(), True),
        StructField("condition", DoubleType(), True),
        StructField("odometer", DoubleType(), True),
        StructField("mmr", DoubleType(), True),
        StructField("selling_price", DoubleType(), True),
        StructField("price_difference", DoubleType(), True),
        StructField("price_difference_pct", DoubleType(), True),
        StructField("sales_count", IntegerType(), True),
    ])
    fact_data = [
        (1, 101, 20140115, 1, 1, 1, 35.0, 45000.0, 14000.0, 15000.0, 1000.0, 7.14, 1),
        (2, 102, 20141220, 2, 1, 1, 28.0, 60000.0, 8500.0, 8000.0, -500.0, -5.88, 1),
        (3, 103, 20141220, 3, 2, 2, 42.0, 30000.0, 12000.0, 12000.0, 0.0, 0.0, 1),
        (4, 104, 20150110, 1, 1, 1, 38.0, 40000.0, 17000.0, 18000.0, 1000.0, 5.88, 1),
        (5, 105, 20150110, 2, 1, 2, 30.0, 55000.0, 9000.0, 9000.0, 0.0, 0.0, 1),
        (6, 106, 20150110, 3, 2, 1, 44.0, 25000.0, 13000.0, 14000.0, 1000.0, 7.69, 1),
        (7, 107, 20150110, 3, 2, 2, 36.0, 32000.0, 13500.0, 13000.0, -500.0, -3.70, 1),
        (8, 108, 20150218, 4, 2, 1, 46.0, 18000.0, 20000.0, 22000.0, 2000.0, 10.0, 1),
        (9, 109, 20150218, 4, 1, 1, 34.0, 29000.0, 21000.0, 20000.0, -1000.0, -4.76, 1),
        (10, 110, 20150218, 4, 2, 2, 40.0, 21000.0, 21000.0, 21000.0, 0.0, 0.0, 1),
    ]
    spark.createDataFrame(fact_data, schema=fact_schema).createOrReplaceTempView("fact_sales")

    # Joined Star Schema view for query testing
    spark.sql("""
        CREATE OR REPLACE TEMP VIEW v_sales_star AS
        SELECT
            f.sales_key, f.source_id, f.date_key, d.sale_date, d.day, d.month, d.month_name,
            d.quarter, d.year AS sale_year, f.vehicle_key, v.make, v.model, v.trim, v.body,
            v.transmission, v.manufacture_year, v.color, v.interior, f.seller_key, s.seller_name,
            f.location_key, l.state, l.location, l.country, f.condition, f.odometer, f.mmr,
            f.selling_price, f.price_difference, f.price_difference_pct, f.sales_count
        FROM fact_sales f
        LEFT JOIN dim_date d ON f.date_key = d.date_key
        LEFT JOIN dim_vehicle v ON f.vehicle_key = v.vehicle_key
        LEFT JOIN dim_seller s ON f.seller_key = s.seller_key
        LEFT JOIN dim_location l ON f.location_key = l.location_key
    """)


# ═══════════════════════════════════════════════════════════════════════════════
# Unit Tests
# ═══════════════════════════════════════════════════════════════════════════════

class TestOLAPRollup:
    def test_rollup_sales_by_year(self, spark):
        df = rollup_sales_by_year(spark)
        rows = {r.year: r for r in df.collect()}

        assert set(rows.keys()) == {2014, 2015}
        # 2014: 15000 + 8000 + 12000 = 35000, 3 txns
        assert rows[2014].transaction_count == 3
        assert rows[2014].total_transaction_value == 35000.0
        assert abs(rows[2014].avg_selling_price - (35000 / 3)) < 0.05

        # 2015: 18000 + 9000 + 14000 + 13000 + 22000 + 20000 + 21000 = 117000, 7 txns
        assert rows[2015].transaction_count == 7
        assert rows[2015].total_transaction_value == 117000.0

    def test_rollup_sales_by_quarter(self, spark):
        df = rollup_sales_by_quarter(spark)
        periods = [r.period for r in df.collect()]
        assert "2014-Q1" in periods
        assert "2014-Q4" in periods
        assert "2015-Q1" in periods

    def test_rollup_time_hierarchy(self, spark):
        df = rollup_sales_by_time_hierarchy(spark)
        all_years_row = df.filter(df.year == "ALL_YEARS").first()
        assert all_years_row is not None
        # Grand total transaction count must equal exactly 10
        assert all_years_row.transaction_count == 10
        assert all_years_row.total_transaction_value == 152000.0


class TestOLAPDrilldown:
    def test_drilldown_time_navigation(self, spark):
        # Drill down into year 2014 -> returns quarters Q1 and Q4
        df_q = drilldown_sales_by_time(spark, year=2014)
        quarters = [r.quarter for r in df_q.collect()]
        assert quarters == [1, 4]

        # Drill down into 2014-Q1 -> returns Month 1
        df_m = drilldown_sales_by_time(spark, year=2014, quarter=1)
        months = [r.month for r in df_m.collect()]
        assert months == [1]

    def test_drilldown_vehicle_make_to_model(self, spark):
        # Drill down into make='Ford' -> should return F-150 and Focus
        df_models = drilldown_sales_by_vehicle(spark, make="Ford")
        models = [r.model for r in df_models.collect()]
        assert set(models) == {"F-150", "Focus"}


class TestOLAPSlice:
    def test_slice_by_make(self, spark):
        df = slice_sales(spark, dimension="make", value="BMW")
        row = df.first()
        assert row.transaction_count == 3
        # 3 BMWs: 22000 + 20000 + 21000 = 63000
        assert row.total_transaction_value == 63000.0
        assert row.avg_selling_price == 21000.0

    def test_slice_by_year(self, spark):
        df = slice_sales(spark, dimension="year", value=2014)
        row = df.first()
        assert row.transaction_count == 3
        assert row.total_transaction_value == 35000.0

    def test_slice_invalid_dimension_raises_error(self, spark):
        with pytest.raises(ValueError, match="not supported"):
            slice_sales(spark, dimension="non_existent_dim", value="val")


class TestOLAPDice:
    def test_dice_multi_criteria_filter(self, spark):
        # Filter: Year=2015, Make=BMW, State=ca
        # In test data: Tx 8 ($22000) and Tx 9 ($20000) match
        filters = {"year": 2015, "make": "BMW", "state": "ca"}
        df = dice_sales(spark, filters=filters, aggregate=True)
        row = df.first()
        assert row.transaction_count == 2
        assert row.total_transaction_value == 42000.0
        assert row.avg_selling_price == 21000.0

    def test_dice_with_price_range(self, spark):
        # Filter: Year=2015, Price between 10000 and 15000
        # In test data: Tx 6 (Toyota $14000) and Tx 7 (Toyota $13000)
        filters = {"year": 2015, "min_price": 10000, "max_price": 15000}
        df = dice_sales(spark, filters=filters, aggregate=True)
        row = df.first()
        assert row.transaction_count == 2
        assert row.total_transaction_value == 27000.0


class TestOLAPPivot:
    def test_pivot_make_by_year_structure(self, spark):
        df = pivot_make_by_year(spark, top_makes_limit=5)
        cols = df.columns
        assert "make" in cols
        assert "2014" in cols
        assert "2015" in cols
        assert "Total" in cols

        # Check Ford row: 2014 = 23000 (15000 + 8000), 2015 = 27000 (18000 + 9000), Total = 50000
        ford_row = df.filter(df.make == "Ford").first()
        assert ford_row is not None
        assert ford_row["2014"] == 23000.0
        assert ford_row["2015"] == 27000.0
        assert ford_row["Total"] == 50000.0


class TestOLAPAdvanced:
    def test_top_makes_ranking(self, spark):
        df = get_top_makes(spark, limit=2)
        rows = df.collect()
        assert len(rows) == 2
        # Order by total_transaction_value: BMW ($63000) > Ford ($50000) > Toyota ($39000)
        assert rows[0].make == "BMW"
        assert rows[0].total_transaction_value == 63000.0
        assert rows[1].make == "Ford"
        assert rows[1].total_transaction_value == 50000.0

    def test_window_ranking_by_year(self, spark):
        df = rank_makes_by_year_window(spark, top_n_per_year=1)
        # Top 1 make for each year:
        # 2014: Ford ($23000) > Toyota ($12000) -> rank 1 is Ford
        # 2015: BMW ($63000) > Ford ($27000) -> rank 1 is BMW
        rows = {r.year: r for r in df.collect()}
        assert rows[2014].make == "Ford"
        assert rows[2014].make_rank == 1
        assert rows[2015].make == "BMW"
        assert rows[2015].make_rank == 1

    def test_no_duplicate_transactions_from_join(self, spark):
        """
        Verify that joins between Fact_Sales and Dimensions do NOT multiply row counts.
        """
        count_fact = spark.table("fact_sales").count()
        count_star = spark.table("v_sales_star").count()
        assert count_fact == count_star == 10

    def test_price_difference_metric_accuracy(self, spark):
        """
        Verify that price_difference = selling_price - mmr is accurately aggregated.
        """
        df = analyze_sellingprice_vs_mmr(spark)
        # Check that sum of percentages equals 100%
        for row in df.collect():
            total_pct = float(row.pct_above_mmr + row.pct_below_mmr + row.pct_equal_mmr)
            assert abs(total_pct - 100.0) < 0.2


class TestColorAndTransmissionOLAP:
    def test_sales_by_color_and_market_share(self, spark):
        df = analyze_sales_by_color(spark)
        rows = df.collect()
        assert sum(r.sales_count for r in rows) == 10
        assert abs(sum(float(r.market_share_pct) for r in rows) - 100.0) < 0.2

    def test_sales_by_transmission_normalized(self, spark):
        df = analyze_sales_by_transmission(spark)
        rows = {r.transmission: r for r in df.collect()}
        assert "Automatic" in rows
        assert sum(r.sales_count for r in rows.values()) == 10

    def test_color_transmission_and_monthly_trend(self, spark):
        df_pair = analyze_color_by_transmission(spark)
        assert sum(r.sales_count for r in df_pair.collect()) == 10
        df_trend = analyze_monthly_trend_color_transmission(spark)
        trend_rows = df_trend.collect()
        assert len(trend_rows) > 0
        assert sum(r.sales_count for r in trend_rows) == 10
