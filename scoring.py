"""Civic priority score used to rank patches (0-100). Kept free of file access so it can be tested."""

import math

WEIGHTS = {"isli": 0.35, "area": 0.25, "flood": 0.25, "heat": 0.15}
FLOOD_RANGE_M = 300.0


def _norm(value, lo, hi):
    return (value - lo) / max(hi - lo, 1e-6)


def priority_score(props, isli_range, log_area_range, ndvi_range):
    """Score one patch. Ranges are (min, max) across all patches, so scores are relative to them."""
    s_isli = _norm(props["mean_isli"], *isli_range)
    s_area = _norm(math.log1p(props["area_ha"]), *log_area_range)
    s_flood = min(max(1.0 - props["min_dist_water_m"] / FLOOD_RANGE_M, 0.0), 1.0)
    s_heat = 1.0 - _norm(props["mean_ndvi"], *ndvi_range)
    total = (
        WEIGHTS["isli"] * s_isli
        + WEIGHTS["area"] * s_area
        + WEIGHTS["flood"] * s_flood
        + WEIGHTS["heat"] * s_heat
    )
    return round(total * 100, 1)


def priority_tier(score):
    if score >= 70:
        return "Critical"
    return "High" if score >= 52 else "Moderate"
