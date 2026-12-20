"""
analytics.py - Business Analytics Layer.

Runs 16 analytical queries on the Gold Star Schema (Fact_Sales + Dimensions).
Saves each result:
  - as a Parquet in reports/<query_id>/
  - prints a preview to stdout

Terminology note
----------------
'selling_price'   is the auction transaction price — NOT profit.
'mmr'             is the Manheim Market Report reference price.
'price_difference = selling_price - mmr' is the deviation from market reference —
    NOT profit; we have no data on acquisition cost or operating expenses.
"""

import logging
import os
from pathlib import Path

import matplotlib
matplotlib.use("Agg")           # non-interactive backend (no display required)
import matplotlib.pyplot as plt
import matplotlib.ticker as ticker

from pyspark.sql import DataFrame, SparkSession
from pyspark.sql import functions as F

from src import config

logger = logging.getLogger(__name__)

REPORTS = config.REPORTS_DIR


# ── Public API ────────────────────────────────────────────────────────────────

def run_all_analytics(
    spark:        SparkSession,
    fact_sales:   DataFrame,
    dim_date:     DataFrame,
    dim_vehicle:  DataFrame,
    dim_seller:   DataFrame,
    dim_location: DataFrame,
) -> None:
    """Execute all 16 analytical queries and save results."""
    logger.info("[ANALYTICS] Starting Business Analytics …")
    Path(REPORTS).mkdir(parents=True, exist_ok=True)

    # Pre-join enriched fact for convenience
    enriched = _enrich_fact(fact_sales, dim_date, dim_vehicle, dim_seller, dim_location)
    enriched.cache()
    logger.info("[ANALYTICS] Enriched fact cached.")

    # ── Business Performance ─────────────────────────────────────────────────
    q01_monthly_revenue(enriched)
    q02_monthly_unit_sales(enriched)
    q03_avg_price_by_make(enriched)
    q04_top10_make_revenue(enriched)
    q05_top10_seller(enriched)
    q06_price_trend_by_month(enriched)

    # ── Market Preference ────────────────────────────────────────────────────
    q07_top10_models(enriched)
    q08_body_style_preference(enriched)
    q09_popular_colors(enriched)
    q10_price_by_condition(enriched)
    q11_odometer_vs_price(enriched)

    # ── MMR Market Price Analysis ────────────────────────────────────────────
    q12_selling_vs_mmr(enriched)
    q13_make_highest_above_mmr(enriched)
    q14_model_below_mmr(enriched)
    q15_price_diff_by_condition(enriched)
    q16_pct_above_below_mmr(enriched)

    enriched.unpersist()
    logger.info("[ANALYTICS] All queries complete.")


# ── Enrichment ────────────────────────────────────────────────────────────────

def _enrich_fact(
    fact, dim_date, dim_vehicle, dim_seller, dim_location
) -> DataFrame:
    """Left-join dimensions back onto fact for easy column access."""
    return (
        fact
        .join(dim_date.select("date_key", "sale_date", "month", "month_name",
                               "quarter", "year").alias("dd"),
              "date_key", "left")
        .join(dim_vehicle.select("vehicle_key", "make", "model", "trim",
                                  "body", "transmission",
                                  "manufacture_year", "color", "interior").alias("dv"),
              "vehicle_key", "left")
        .join(dim_seller.select("seller_key", "seller_name").alias("ds"),
              "seller_key", "left")
        .join(dim_location.select("location_key", "state", "location",
                                   "country").alias("dl"),
              "location_key", "left")
    )


# ── Helpers ───────────────────────────────────────────────────────────────────

def _save(df: DataFrame, query_id: str) -> None:
    """Persist a summary DataFrame as Parquet under reports/<query_id>/."""
    out_path = str(Path(REPORTS) / query_id)
    df.write.mode("overwrite").parquet(out_path)
    logger.info("[ANALYTICS][%s] Saved → %s", query_id, out_path)


def _preview(df: DataFrame, query_id: str, title: str, n: int = 20) -> None:
    print(f"\n{'─'*70}")
    print(f"  {query_id.upper()} — {title}")
    print(f"{'─'*70}")
    df.show(n, truncate=False)


def _fig_path(name: str) -> str:
    return str(Path(REPORTS) / f"{name}.png")


def _save_bar(
    pdf, x_col: str, y_col: str, title: str, xlabel: str, ylabel: str,
    filename: str, color: str = "steelblue", figsize=(12, 6), rotate: int = 45,
) -> None:
    """Save a horizontal or vertical bar chart from a Pandas DataFrame."""
    fig, ax = plt.subplots(figsize=figsize)
    ax.bar(pdf[x_col].astype(str), pdf[y_col], color=color)
    ax.set_title(title, fontsize=14, fontweight="bold")
    ax.set_xlabel(xlabel)
    ax.set_ylabel(ylabel)
    ax.tick_params(axis="x", rotation=rotate)
    ax.yaxis.set_major_formatter(ticker.FuncFormatter(lambda x, _: f"{x:,.0f}"))
    plt.tight_layout()
    path = _fig_path(filename)
    fig.savefig(path, dpi=120)
    plt.close(fig)
    logger.info("[ANALYTICS] Chart saved → %s", path)


# ═══════════════════════════════════════════════════════════════════════════════
# Hiệu suất kinh doanh
# ═══════════════════════════════════════════════════════════════════════════════

def q01_monthly_revenue(df: DataFrame) -> None:
    """Q01: Tổng giá trị giao dịch theo tháng, quý, năm."""
    result = (
        df
        .filter(F.col("year").isNotNull() & F.col("month").isNotNull())
        .groupBy("year", "quarter", "month", "month_name")
        .agg(
            F.sum("selling_price").alias("total_transaction_value"),
            F.count("sales_key").alias("transaction_count"),
            F.avg("selling_price").alias("avg_selling_price"),
        )
        .orderBy("year", "month")
    )
    _preview(result, "Q01", "Tổng giá trị giao dịch theo tháng / quý / năm")
    _save(result, "Q01_monthly_revenue")

    # Chart — total transaction value by month
    pdf = result.toPandas()
    pdf["period"] = pdf["year"].astype(str) + "-" + pdf["month"].astype(str).str.zfill(2)
    _save_bar(
        pdf, x_col="period", y_col="total_transaction_value",
        title="Q01 — Tổng giá trị giao dịch theo tháng",
        xlabel="Tháng", ylabel="Tổng giá trị (USD)",
        filename="Q01_monthly_revenue",
    )


def q02_monthly_unit_sales(df: DataFrame) -> None:
    """Q02: Số lượng xe bán theo tháng."""
    result = (
        df
        .filter(F.col("year").isNotNull() & F.col("month").isNotNull())
        .groupBy("year", "month", "month_name")
        .agg(F.count("sales_key").alias("units_sold"))
        .orderBy("year", "month")
    )
    _preview(result, "Q02", "Số lượng xe bán theo tháng")
    _save(result, "Q02_monthly_unit_sales")


def q03_avg_price_by_make(df: DataFrame) -> None:
    """Q03: Giá bán trung bình theo hãng xe."""
    result = (
        df
        .filter(F.col("make").isNotNull() & (F.col("make") != "Unknown"))
        .groupBy("make")
        .agg(
            F.avg("selling_price").alias("avg_selling_price"),
            F.avg("mmr").alias("avg_mmr"),
            F.count("sales_key").alias("transaction_count"),
        )
        .orderBy(F.desc("avg_selling_price"))
    )
    _preview(result, "Q03", "Giá bán trung bình theo hãng xe")
    _save(result, "Q03_avg_price_by_make")


def q04_top10_make_revenue(df: DataFrame) -> None:
    """Q04: Top 10 hãng xe có tổng giá trị giao dịch cao nhất."""
    result = (
        df
        .filter(F.col("make").isNotNull() & (F.col("make") != "Unknown"))
        .groupBy("make")
        .agg(
            F.sum("selling_price").alias("total_transaction_value"),
            F.count("sales_key").alias("transaction_count"),
            F.avg("selling_price").alias("avg_selling_price"),
        )
        .orderBy(F.desc("total_transaction_value"))
        .limit(10)
    )
    _preview(result, "Q04", "Top 10 hãng xe — tổng giá trị giao dịch")
    _save(result, "Q04_top10_make_revenue")

    pdf = result.toPandas()
    _save_bar(
        pdf, x_col="make", y_col="total_transaction_value",
        title="Q04 — Top 10 Hãng Xe: Tổng Giá Trị Giao Dịch",
        xlabel="Hãng xe", ylabel="Tổng giá trị (USD)",
        filename="Q04_top10_make_revenue", color="darkorange",
    )


def q05_top10_seller(df: DataFrame) -> None:
    """Q05: Top 10 người bán theo doanh thu giao dịch và số lượng."""
    result = (
        df
        .filter(F.col("seller_name").isNotNull() & (F.col("seller_name") != "Unknown"))
        .groupBy("seller_name")
        .agg(
            F.sum("selling_price").alias("total_transaction_value"),
            F.count("sales_key").alias("transaction_count"),
            F.avg("selling_price").alias("avg_selling_price"),
        )
        .orderBy(F.desc("total_transaction_value"))
        .limit(10)
    )
    _preview(result, "Q05", "Top 10 người bán — tổng giá trị giao dịch")
    _save(result, "Q05_top10_seller")

    pdf = result.toPandas()
    _save_bar(
        pdf, x_col="seller_name", y_col="total_transaction_value",
        title="Q05 — Top 10 Người Bán: Tổng Giá Trị Giao Dịch",
        xlabel="Người bán", ylabel="Tổng giá trị (USD)",
        filename="Q05_top10_seller", color="seagreen", figsize=(14, 6), rotate=30,
    )


def q06_price_trend_by_month(df: DataFrame) -> None:
    """Q06: Xu hướng giá bán trung bình theo thời gian (theo tháng)."""
    result = (
        df
        .filter(F.col("year").isNotNull() & F.col("month").isNotNull())
        .groupBy("year", "month")
        .agg(
            F.avg("selling_price").alias("avg_selling_price"),
            F.avg("mmr").alias("avg_mmr"),
            F.count("sales_key").alias("transaction_count"),
        )
        .orderBy("year", "month")
    )
    _preview(result, "Q06", "Xu hướng giá bán trung bình theo tháng")
    _save(result, "Q06_price_trend_by_month")

    # Line chart
    pdf = result.toPandas()
    pdf["period"] = pdf["year"].astype(str) + "-" + pdf["month"].astype(str).str.zfill(2)
    fig, ax = plt.subplots(figsize=(12, 5))
    ax.plot(pdf["period"], pdf["avg_selling_price"], marker="o", label="Avg Selling Price", color="steelblue")
    ax.plot(pdf["period"], pdf["avg_mmr"],           marker="s", label="Avg MMR",           color="darkorange", linestyle="--")
    ax.set_title("Q06 — Xu Hướng Giá Bán & MMR Theo Tháng", fontsize=13, fontweight="bold")
    ax.set_xlabel("Tháng")
    ax.set_ylabel("Giá trung bình (USD)")
    ax.tick_params(axis="x", rotation=45)
    ax.yaxis.set_major_formatter(ticker.FuncFormatter(lambda x, _: f"{x:,.0f}"))
    ax.legend()
    plt.tight_layout()
    fig.savefig(_fig_path("Q06_price_trend"), dpi=120)
    plt.close(fig)


# ═══════════════════════════════════════════════════════════════════════════════
# Thị hiếu thị trường
# ═══════════════════════════════════════════════════════════════════════════════

def q07_top10_models(df: DataFrame) -> None:
    """Q07: Top 10 dòng xe được giao dịch nhiều nhất."""
    result = (
        df
        .filter(
            F.col("make").isNotNull() & (F.col("make") != "Unknown") &
            F.col("model").isNotNull() & (F.col("model") != "Unknown")
        )
        .groupBy("make", "model")
        .agg(
            F.count("sales_key").alias("transaction_count"),
            F.sum("selling_price").alias("total_transaction_value"),
            F.avg("selling_price").alias("avg_selling_price"),
        )
        .orderBy(F.desc("transaction_count"))
        .limit(10)
    )
    _preview(result, "Q07", "Top 10 dòng xe giao dịch nhiều nhất")
    _save(result, "Q07_top10_models")

    pdf = result.toPandas()
    pdf["label"] = pdf["make"] + " " + pdf["model"]
    _save_bar(
        pdf, x_col="label", y_col="transaction_count",
        title="Q07 — Top 10 Dòng Xe Giao Dịch Nhiều Nhất",
        xlabel="Dòng xe", ylabel="Số giao dịch",
        filename="Q07_top10_models", color="mediumpurple",
    )


def q08_body_style_preference(df: DataFrame) -> None:
    """Q08: Phân tích thị hiếu theo kiểu dáng xe (body style)."""
    result = (
        df
        .filter(F.col("body").isNotNull() & (F.col("body") != "Unknown"))
        .groupBy("body")
        .agg(
            F.count("sales_key").alias("transaction_count"),
            F.avg("selling_price").alias("avg_selling_price"),
            F.sum("selling_price").alias("total_transaction_value"),
        )
        .orderBy(F.desc("transaction_count"))
    )
    _preview(result, "Q08", "Thị hiếu theo kiểu dáng xe")
    _save(result, "Q08_body_style_preference")

    pdf = result.toPandas().head(15)
    _save_bar(
        pdf, x_col="body", y_col="transaction_count",
        title="Q08 — Thị Hiếu Theo Kiểu Dáng Xe",
        xlabel="Kiểu dáng", ylabel="Số giao dịch",
        filename="Q08_body_style_preference", color="teal", figsize=(14, 6), rotate=40,
    )


def q09_popular_colors(df: DataFrame) -> None:
    """Q09: Phân tích màu xe phổ biến (ngoại thất và nội thất)."""
    # Exterior color
    ext = (
        df
        .filter(F.col("color").isNotNull() & (F.col("color") != "Unknown"))
        .groupBy("color")
        .agg(F.count("sales_key").alias("transaction_count"))
        .withColumn("type", F.lit("Exterior"))
    )
    # Interior color
    intr = (
        df
        .filter(F.col("interior").isNotNull() & (F.col("interior") != "Unknown"))
        .groupBy("interior")
        .agg(F.count("sales_key").alias("transaction_count"))
        .withColumnRenamed("interior", "color")
        .withColumn("type", F.lit("Interior"))
    )
    result = ext.union(intr).orderBy("type", F.desc("transaction_count"))
    _preview(result, "Q09", "Màu xe phổ biến (ngoại / nội thất)")
    _save(result, "Q09_popular_colors")

    # Chart — exterior only
    pdf_ext = ext.orderBy(F.desc("transaction_count")).toPandas()
    _save_bar(
        pdf_ext, x_col="color", y_col="transaction_count",
        title="Q09 — Màu Ngoại Thất Phổ Biến",
        xlabel="Màu", ylabel="Số giao dịch",
        filename="Q09_exterior_colors", color="coral",
    )


def q10_price_by_condition(df: DataFrame) -> None:
    """Q10: So sánh giá bán theo tình trạng xe (condition).
    Note: Chỉ xét condition trong dải 1-49 (thang điểm chuẩn).
    """
    result = (
        df
        .filter(
            F.col("condition").isNotNull() &
            (F.col("condition") >= 1) & (F.col("condition") <= 49) &
            F.col("selling_price").isNotNull()
        )
        .withColumn("condition_int", F.col("condition").cast("int"))
        .groupBy("condition_int")
        .agg(
            F.count("sales_key").alias("transaction_count"),
            F.avg("selling_price").alias("avg_selling_price"),
            F.avg("mmr").alias("avg_mmr"),
            F.avg("odometer").alias("avg_odometer"),
        )
        .orderBy("condition_int")
    )
    _preview(result, "Q10", "Giá bán theo tình trạng xe (condition 1-49)")
    _save(result, "Q10_price_by_condition")


def q11_odometer_vs_price(df: DataFrame) -> None:
    """Q11: Phân tích mối quan hệ giữa odometer và selling_price.
    Dữ liệu được nhóm thành các khoảng odometer (bins) để tổng hợp.
    """
    result = (
        df
        .filter(
            F.col("odometer").isNotNull() & (F.col("odometer") >= 0) &
            F.col("selling_price").isNotNull()
        )
        .withColumn("odometer_bin",
                    (F.col("odometer") / 10000).cast("int") * 10000)
        .groupBy("odometer_bin")
        .agg(
            F.count("sales_key").alias("transaction_count"),
            F.avg("selling_price").alias("avg_selling_price"),
            F.avg("mmr").alias("avg_mmr"),
        )
        .orderBy("odometer_bin")
    )
    _preview(result, "Q11", "Odometer vs Selling Price (theo khoảng 10,000 km/miles)")
    _save(result, "Q11_odometer_vs_price")

    # Scatter-style line chart
    pdf = result.toPandas()
    fig, ax = plt.subplots(figsize=(12, 5))
    ax.plot(pdf["odometer_bin"], pdf["avg_selling_price"], marker="o",
            color="steelblue", label="Avg Selling Price")
    ax.set_title("Q11 — Odometer vs Giá Bán Trung Bình", fontsize=13, fontweight="bold")
    ax.set_xlabel("Odometer (bin, mỗi 10,000 đơn vị)")
    ax.set_ylabel("Giá bán trung bình (USD)")
    ax.xaxis.set_major_formatter(ticker.FuncFormatter(lambda x, _: f"{x:,.0f}"))
    ax.yaxis.set_major_formatter(ticker.FuncFormatter(lambda x, _: f"{x:,.0f}"))
    ax.legend()
    plt.tight_layout()
    fig.savefig(_fig_path("Q11_odometer_vs_price"), dpi=120)
    plt.close(fig)


# ═══════════════════════════════════════════════════════════════════════════════
# Phân tích giá thị trường MMR
# ═══════════════════════════════════════════════════════════════════════════════

def q12_selling_vs_mmr(df: DataFrame) -> None:
    """Q12: So sánh tổng hợp selling_price với mmr theo tháng."""
    result = (
        df
        .filter(
            F.col("year").isNotNull() & F.col("month").isNotNull() &
            F.col("selling_price").isNotNull() & F.col("mmr").isNotNull()
        )
        .groupBy("year", "month")
        .agg(
            F.avg("selling_price").alias("avg_selling_price"),
            F.avg("mmr").alias("avg_mmr"),
            F.avg("price_difference").alias("avg_price_difference"),
            F.avg("price_difference_pct").alias("avg_price_diff_pct"),
            F.count("sales_key").alias("transaction_count"),
        )
        .orderBy("year", "month")
    )
    _preview(result, "Q12", "So sánh Selling Price vs MMR theo tháng")
    _save(result, "Q12_selling_vs_mmr")


def q13_make_highest_above_mmr(df: DataFrame) -> None:
    """Q13: Hãng xe có giá bán thực tế cao hơn MMR nhiều nhất (trung bình)."""
    result = (
        df
        .filter(
            F.col("make").isNotNull() & (F.col("make") != "Unknown") &
            F.col("mmr").isNotNull() & (F.col("mmr") > 0) &
            F.col("selling_price").isNotNull()
        )
        .groupBy("make")
        .agg(
            F.avg("price_difference").alias("avg_price_difference"),
            F.avg("price_difference_pct").alias("avg_price_diff_pct"),
            F.count("sales_key").alias("transaction_count"),
            F.avg("selling_price").alias("avg_selling_price"),
            F.avg("mmr").alias("avg_mmr"),
        )
        .orderBy(F.desc("avg_price_difference"))
        .limit(10)
    )
    _preview(result, "Q13", "Top 10 hãng xe có giá bán cao hơn MMR nhiều nhất")
    _save(result, "Q13_make_highest_above_mmr")

    pdf = result.toPandas()
    _save_bar(
        pdf, x_col="make", y_col="avg_price_difference",
        title="Q13 — Top 10 Hãng Xe: Giá Bán Cao Hơn MMR (Trung Bình)",
        xlabel="Hãng xe", ylabel="Chênh lệch trung bình (USD)",
        filename="Q13_make_above_mmr", color="tomato",
    )


def q14_model_below_mmr(df: DataFrame) -> None:
    """Q14: Dòng xe thường bán thấp hơn MMR (avg price_difference âm nhất)."""
    result = (
        df
        .filter(
            F.col("make").isNotNull() & (F.col("make") != "Unknown") &
            F.col("model").isNotNull() & (F.col("model") != "Unknown") &
            F.col("mmr").isNotNull() & (F.col("mmr") > 0) &
            F.col("selling_price").isNotNull()
        )
        .groupBy("make", "model")
        .agg(
            F.avg("price_difference").alias("avg_price_difference"),
            F.avg("price_difference_pct").alias("avg_price_diff_pct"),
            F.count("sales_key").alias("transaction_count"),
        )
        .filter(F.col("transaction_count") >= 20)    # min sample size
        .orderBy("avg_price_difference")
        .limit(10)
    )
    _preview(result, "Q14", "Top 10 dòng xe thường bán thấp hơn MMR nhất")
    _save(result, "Q14_model_below_mmr")


def q15_price_diff_by_condition(df: DataFrame) -> None:
    """Q15: Phân tích chênh lệch giá bán/MMR theo tình trạng xe."""
    result = (
        df
        .filter(
            F.col("condition").isNotNull() &
            (F.col("condition") >= 1) & (F.col("condition") <= 49) &
            F.col("mmr").isNotNull() & (F.col("mmr") > 0) &
            F.col("selling_price").isNotNull()
        )
        .withColumn("condition_int", F.col("condition").cast("int"))
        .groupBy("condition_int")
        .agg(
            F.avg("price_difference").alias("avg_price_difference"),
            F.avg("price_difference_pct").alias("avg_price_diff_pct"),
            F.count("sales_key").alias("transaction_count"),
        )
        .orderBy("condition_int")
    )
    _preview(result, "Q15", "Chênh lệch Selling Price / MMR theo tình trạng xe")
    _save(result, "Q15_price_diff_by_condition")


def q16_pct_above_below_mmr(df: DataFrame) -> None:
    """Q16: Tỷ lệ giao dịch bán cao hơn / ngang / thấp hơn MMR."""
    result = (
        df
        .filter(
            F.col("mmr").isNotNull() & (F.col("mmr") > 0) &
            F.col("selling_price").isNotNull()
        )
        .withColumn("vs_mmr",
                    F.when(F.col("selling_price") > F.col("mmr"), "Cao hơn MMR")
                     .when(F.col("selling_price") == F.col("mmr"), "Bằng MMR")
                     .otherwise("Thấp hơn MMR"))
        .groupBy("vs_mmr")
        .agg(
            F.count("sales_key").alias("transaction_count"),
            F.avg("price_difference").alias("avg_price_difference"),
        )
        .orderBy(F.desc("transaction_count"))
    )
    _preview(result, "Q16", "Tỷ lệ giao dịch bán cao hơn / bằng / thấp hơn MMR")
    _save(result, "Q16_pct_above_below_mmr")

    pdf = result.toPandas()
    fig, ax = plt.subplots(figsize=(7, 7))
    ax.pie(
        pdf["transaction_count"],
        labels=pdf["vs_mmr"],
        autopct="%1.1f%%",
        startangle=140,
        colors=["#4CAF50", "#FFC107", "#F44336"],
    )
    ax.set_title("Q16 — Tỷ Lệ Giao Dịch vs MMR", fontsize=13, fontweight="bold")
    plt.tight_layout()
    fig.savefig(_fig_path("Q16_above_below_mmr"), dpi=120)
    plt.close(fig)
    logger.info("[ANALYTICS][Q16] Pie chart saved.")

