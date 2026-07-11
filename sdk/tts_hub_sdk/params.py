"""Lenient coercion of loosely-typed request params.

Some TTS clients serialize every extra field as a JSON *string*
(e.g. "seed": "42", "cfg_value": "2.0", "normalize": "true"), so we coerce
here rather than relying on pydantic's native typing. Native JSON
numbers/bools work too.

Coercion is driven by the engine's ``capabilities["params"]`` schema:
each entry declares ``name``/``type`` (int|float|bool|str|enum) and optional
``min``/``max``/``default``/``choices``.
"""
from __future__ import annotations

from typing import Any, Optional


def as_int(v, default: Optional[int] = None) -> Optional[int]:
    if v is None or v == "":
        return default
    try:
        return int(float(str(v)))
    except (TypeError, ValueError):
        return default


def as_float(v, default: Optional[float] = None) -> Optional[float]:
    if v is None or v == "":
        return default
    try:
        return float(str(v))
    except (TypeError, ValueError):
        return default


def as_bool(v, default: Optional[bool] = False) -> Optional[bool]:
    if v is None or v == "":
        return default
    if isinstance(v, bool):
        return v
    return str(v).strip().lower() in {"1", "true", "yes", "on"}


def coerce_params(raw: dict, schema: list[dict]) -> dict[str, Any]:
    """Coerce ``raw`` request fields against a capabilities param schema.

    Returns a dict containing only schema-declared params. Missing or
    uncoercible values fall back to the schema default (omitted if the
    default itself is None, so engines can distinguish "not given").
    """
    out: dict[str, Any] = {}
    for spec in schema:
        name = spec["name"]
        typ = spec.get("type", "str")
        default = spec.get("default")
        v = raw.get(name, default)
        if typ == "int":
            v = as_int(v, default)
        elif typ == "float":
            v = as_float(v, default)
        elif typ == "bool":
            v = as_bool(v, default)
        elif typ == "enum":
            v = str(v) if v not in (None, "") else default
            choices = spec.get("choices") or []
            if choices and v not in choices:
                v = default
        else:  # str
            v = str(v) if v not in (None, "") else default
        if v is None:
            continue
        lo, hi = spec.get("min"), spec.get("max")
        if lo is not None and isinstance(v, (int, float)) and v < lo:
            v = lo
        if hi is not None and isinstance(v, (int, float)) and v > hi:
            v = hi
        out[name] = v
    return out
