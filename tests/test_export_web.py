"""Tests for the web demo export encoding."""

import base64

import numpy as np
import pandas as pd
import pytest

from src.export_web import encode_payload

DTYPES = {"u1": "<u1", "u2": "<u2", "u4": "<u4", "f4": "<f4"}


def _frame() -> pd.DataFrame:
    return pd.DataFrame({
        "id": [1, 2, 70000], "year": [2012, 2013, 2014],
        "make": ["Bmw", "Ford", "Ford"], "model": ["X5", "Fusion", "Unknown"],
        "trim": ["Base", "SE", None], "body": ["Suv", "Sedan", "Sedan"],
        "transmission": ["automatic", "manual", "automatic"],
        "vin": ["v1", "v2", "v2"], "state": ["ca", "tx", "ca"],
        "condition": [45.0, 5.0, 12333.0], "odometer": [10.0, 999999.0, 42.0],
        "color": ["Black", "Red", "Red"], "interior": ["Tan", "Gray", "Gray"],
        "seller": ["a", "b", "b"], "mmr": [100.0, 200.0, 300.0],
        "sellingprice": [110.0, 190.0, 300.0],
        "saledate": ["2014-12-16", "2015-01-01", "2015-03-06"],
        "location": ["Miami"] * 3, "country": ["Usa"] * 3,
    })


def _decode(payload: dict, col: str) -> list:
    spec = payload["columns"][col]
    values = np.frombuffer(base64.b64decode(spec["data"]), DTYPES[spec["type"]]).tolist()
    labels = payload["dictionaries"].get(col)
    return [labels[v] for v in values] if labels else values


def test_round_trip_preserves_values_and_nulls():
    payload = encode_payload(_frame())
    assert _decode(payload, "id") == [1, 2, 70000]
    assert _decode(payload, "odometer") == [10, 999999, 42]
    assert _decode(payload, "condition") == [45.0, 5.0, 12333.0]
    assert _decode(payload, "make") == ["BMW", "Ford", "Ford"]
    assert _decode(payload, "state") == ["CA", "TX", "CA"]
    assert _decode(payload, "model") == ["X5", "Fusion", None]
    assert _decode(payload, "trim") == ["Base", "SE", None]
    assert payload["meta"] == {
        "rows": 3, "totalValue": 600.0,
        "firstDate": "2014-12-16", "lastDate": "2015-03-06",
    }


def test_null_price_is_rejected():
    frame = _frame()
    frame.loc[0, "sellingprice"] = None
    with pytest.raises(ValueError, match="sellingprice"):
        encode_payload(frame)
