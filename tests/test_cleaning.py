"""
tests/test_cleaning.py - Unit tests for the Silver Layer cleaning logic.

Run with:
    python3 -m pytest tests/test_cleaning.py -v
"""

import pytest
from pyspark.sql import SparkSession, Row
from pyspark.sql import functions as F
from pyspark.sql.types import (
    DoubleType, IntegerType, LongType, StringType, StructField, StructType,
)

from src.cleaning import (
    _rename_columns,
    _cast_types,
    _normalise_text,
    _add_quality_flags,
)
from src import config


# ── Fixtures ──────────────────────────────────────────────────────────────────

@pytest.fixture(scope="module")
def spark():
    session = (
        SparkSession.builder
        .master("local[2]")
        .appName("VehicleAuctionAnalytics-Test")
        .config("spark.sql.session.timeZone", "UTC")
        .config("spark.ui.enabled", "false")
        .getOrCreate()
    )
    session.sparkContext.setLogLevel("ERROR")
    yield session
    session.stop()


def _make_raw_df(spark, rows):
    """Create a minimal raw-string DataFrame matching Bronze schema."""
    schema = StructType([
        StructField("ID",           StringType(), True),
        StructField("year",         StringType(), True),
        StructField("make",         StringType(), True),
        StructField("model",        StringType(), True),
        StructField("trim",         StringType(), True),
        StructField("body",         StringType(), True),
        StructField("transmission", StringType(), True),
        StructField("vin",          StringType(), True),
        StructField("state",        StringType(), True),
        StructField("condition",    StringType(), True),
        StructField("odometer",     StringType(), True),
        StructField("color",        StringType(), True),
        StructField("interior",     StringType(), True),
        StructField("seller",       StringType(), True),
        StructField("mmr",          StringType(), True),
        StructField("sellingprice", StringType(), True),
        StructField("saledate",     StringType(), True),
        StructField("location",     StringType(), True),
        StructField("country",      StringType(), True),
    ])
    return spark.createDataFrame(rows, schema=schema)


# ── Test _rename_columns ──────────────────────────────────────────────────────

class TestRenameColumns:
    def test_id_renamed_to_source_id(self, spark):
        df = _make_raw_df(spark, [
            ("1", "2015", "Ford", "Focus", "SE", "Sedan", "automatic",
             "abc123", "ca", "35", "5000", "white", "black",
             "dealer", "15000", "16000", "2015-01-10", "Miami", "USA"),
        ])
        result = _rename_columns(df)
        assert "source_id" in result.columns
        assert "ID" not in result.columns

    def test_sellingprice_renamed(self, spark):
        df = _make_raw_df(spark, [
            ("1", "2015", "Ford", "Focus", "SE", "Sedan", "automatic",
             "abc123", "ca", "35", "5000", "white", "black",
             "dealer", "15000", "16000", "2015-01-10", "Miami", "USA"),
        ])
        result = _rename_columns(df)
        assert "selling_price" in result.columns
        assert "sellingprice" not in result.columns

    def test_saledate_renamed(self, spark):
        df = _make_raw_df(spark, [
            ("1", "2015", "Ford", "Focus", "SE", "Sedan", "automatic",
             "abc123", "ca", "35", "5000", "white", "black",
             "dealer", "15000", "16000", "2015-01-10", "Miami", "USA"),
        ])
        result = _rename_columns(df)
        assert "sale_date" in result.columns
        assert "saledate" not in result.columns


# ── Test _cast_types ──────────────────────────────────────────────────────────

class TestCastTypes:
    def _prepare(self, spark, rows):
        raw = _make_raw_df(spark, rows)
        renamed = _rename_columns(raw)
        return _cast_types(renamed)

    def test_year_cast_to_integer(self, spark):
        df = self._prepare(spark, [
            ("1", "2015", "Ford", "Focus", "SE", "Sedan", "automatic",
             "abc123", "ca", "35", "5000", "white", "black",
             "dealer", "15000", "16000", "2015-01-10", "Miami", "USA"),
        ])
        assert df.schema["year"].dataType == IntegerType()
        row = df.first()
        assert row.year == 2015

    def test_selling_price_cast_to_double(self, spark):
        df = self._prepare(spark, [
            ("1", "2015", "Ford", "Focus", "SE", "Sedan", "automatic",
             "abc123", "ca", "35", "5000", "white", "black",
             "dealer", "15000", "16000.50", "2015-01-10", "Miami", "USA"),
        ])
        assert df.schema["selling_price"].dataType == DoubleType()
        assert abs(df.first().selling_price - 16000.50) < 0.01

    def test_invalid_numeric_becomes_null(self, spark):
        df = self._prepare(spark, [
            ("1", "NOT_A_YEAR", "Ford", "Focus", "SE", "Sedan", "automatic",
             "abc123", "ca", "BAD", "5000", "white", "black",
             "dealer", "15000", "16000", "2015-01-10", "Miami", "USA"),
        ])
        row = df.first()
        assert row.year is None
        assert row.condition is None

    def test_saledate_parsed_as_timestamp(self, spark):
        from pyspark.sql.types import TimestampType
        df = self._prepare(spark, [
            ("1", "2015", "Ford", "Focus", "SE", "Sedan", "automatic",
             "abc123", "ca", "35", "5000", "white", "black",
             "dealer", "15000", "16000", "2015-01-10", "Miami", "USA"),
        ])
        assert df.schema["sale_date"].dataType == TimestampType()
        assert df.first().sale_date is not None


# ── Test _normalise_text ──────────────────────────────────────────────────────

class TestNormaliseText:
    def _prepare(self, spark, rows):
        raw = _make_raw_df(spark, rows)
        renamed = _rename_columns(raw)
        casted  = _cast_types(renamed)
        return _normalise_text(casted)

    def test_make_title_cased(self, spark):
        df = self._prepare(spark, [
            ("1", "2015", "ford", "focus", "SE", "sedan", "automatic",
             "abc123", "CA", "35", "5000", "WHITE", "black",
             "dealer", "15000", "16000", "2015-01-10", "miami", "usa"),
        ])
        row = df.first()
        assert row.make == "Ford"
        assert row.body == "Sedan"
        assert row.color == "White"

    def test_state_lowercased(self, spark):
        df = self._prepare(spark, [
            ("1", "2015", "Ford", "Focus", "SE", "Sedan", "AUTOMATIC",
             "ABC123", "CA", "35", "5000", "white", "black",
             "dealer", "15000", "16000", "2015-01-10", "Miami", "USA"),
        ])
        row = df.first()
        assert row.state == "ca"
        assert row.vin   == "abc123"
        assert row.transmission == "automatic"

    def test_empty_string_becomes_null(self, spark):
        df = self._prepare(spark, [
            ("1", "2015", "Ford", "Focus", "", "Sedan", "automatic",
             "abc123", "ca", "35", "5000", "white", "black",
             "dealer", "15000", "16000", "2015-01-10", "Miami", "USA"),
        ])
        row = df.first()
        assert row.trim is None

    def test_multiple_spaces_collapsed(self, spark):
        df = self._prepare(spark, [
            ("1", "2015", "kia  motors", "sorento", "LX", "SUV", "automatic",
             "abc123", "ca", "35", "5000", "white", "black",
             "kia  motors  america  inc", "15000", "16000", "2015-01-10", "Miami", "USA"),
        ])
        row = df.first()
        assert "  " not in (row.make or "")
        assert "  " not in (row.seller or "")


# ── Test _add_quality_flags ───────────────────────────────────────────────────

class TestQualityFlags:
    def _prepare(self, spark, rows):
        raw = _make_raw_df(spark, rows)
        renamed = _rename_columns(raw)
        casted  = _cast_types(renamed)
        normed  = _normalise_text(casted)
        return _add_quality_flags(normed)

    def test_condition_outlier_flagged(self, spark):
        df = self._prepare(spark, [
            ("6", "2015", "Nissan", "Altima", "2.5 S", "Sedan", "automatic",
             "vin1", "ca", "1234.0", "68717", "gray", "black",
             "dealer", "15350", "10900", "2014-12-30", "Miami", "USA"),
        ])
        row = df.first()
        assert row.dq_condition_outlier is True

    def test_normal_condition_not_flagged(self, spark):
        df = self._prepare(spark, [
            ("1", "2015", "Ford", "Focus", "SE", "Sedan", "automatic",
             "abc123", "ca", "35", "5000", "white", "black",
             "dealer", "15000", "16000", "2015-01-10", "Miami", "USA"),
        ])
        row = df.first()
        assert row.dq_condition_outlier is False

    def test_no_rows_dropped_on_flag(self, spark):
        """Quality flags must NEVER reduce row count."""
        rows = [
            ("1", "2015", "Ford", "Focus", "SE", "Sedan", "automatic",
             "abc1", "ca", "35", "5000", "white", "black",
             "dealer", "15000", "16000", "2015-01-10", "Miami", "USA"),
            ("2", "2014", "BMW", "3 Series", "328i", "Sedan", "automatic",
             "abc2", "ca", "1234.0", "1000", "gray", "black",
             "dealer", "30000", "29000", "2015-01-15", "LA", "USA"),
            ("3", "2015", "Kia", "Sorento", "LX", "SUV", "automatic",
             "abc3", "ca", "5", "9000", "white", "beige",
             "dealer", "20000", "21000", "2014-12-16", "Miami", "Germany"),
        ]
        df = self._prepare(spark, rows)
        assert df.count() == 3

    def test_null_selling_price_flagged_when_bad_cast(self, spark):
        df = self._prepare(spark, [
            ("1", "2015", "Ford", "Focus", "SE", "Sedan", "automatic",
             "abc1", "ca", "35", "5000", "white", "black",
             "dealer", "15000", "INVALID", "2015-01-10", "Miami", "USA"),
        ])
        row = df.first()
        assert row.dq_null_selling_price is True


# ── Test FK integrity concept (dimension uniqueness) ──────────────────────────

class TestDimensionUniqueness:
    def test_dim_date_no_duplicate_keys(self, spark):
        """
        Simulate a tiny dim_date and verify date_key is unique.
        Uses STRING schema to avoid PySpark DateType/str incompatibility in local mode.
        """
        rows = [
            (20150110,),
            (20150115,),
            (20141216,),
        ]
        schema = "date_key INT"
        df = spark.createDataFrame(rows, schema=schema)
        dup_count = (
            df.groupBy("date_key")
            .count()
            .filter(F.col("count") > 1)
            .count()
        )
        assert dup_count == 0, "dim_date has duplicate date_key values"

    def test_dim_vehicle_key_unique(self, spark):
        """vehicle_key must be unique per combination."""
        from pyspark.sql import Window
        rows = [
            ("Ford", "Focus", "SE", "Sedan", "automatic", 2015, "white", "black"),
            ("BMW",  "3 Series", "328i", "Sedan", "automatic", 2014, "gray", "black"),
            ("Ford", "Focus", "SE", "Sedan", "automatic", 2015, "white", "black"),   # duplicate
        ]
        schema = "make STRING, model STRING, trim STRING, body STRING, " \
                 "transmission STRING, manufacture_year INT, color STRING, interior STRING"
        df = spark.createDataFrame(rows, schema=schema).distinct()
        w = Window.orderBy("make", "model")
        df = df.withColumn("vehicle_key", F.row_number().over(w))
        dup = df.groupBy("vehicle_key").count().filter(F.col("count") > 1).count()
        assert dup == 0, "vehicle_key is not unique"
