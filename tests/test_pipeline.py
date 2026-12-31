import importlib
import json
import math
import sys
from pathlib import Path

import numpy as np
import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from scoring import WEIGHTS, priority_score, priority_tier  # noqa: E402

gt = importlib.import_module("08_validate_ground_truth")
F, I = gt.FORMAL, gt.INFORMAL


def published_patches():
    data = json.loads((ROOT / "outputs" / "informal_neighbourhoods_v3.geojson").read_text(encoding="utf-8"))
    return [f["properties"] for f in data["features"]]


def test_weights_sum_to_one():
    assert sum(WEIGHTS.values()) == pytest.approx(1.0)


def test_published_scores_match_the_formula():
    patches = published_patches()
    span = lambda vals: (min(vals), max(vals))
    ranges = (
        span([p["mean_isli"] for p in patches]),
        span([math.log1p(p["area_ha"]) for p in patches]),
        span([p["mean_ndvi"] for p in patches]),
    )
    assert len(patches) == 35
    for p in patches:
        score = priority_score(p, *ranges)
        assert score == p["priority_score"], p["patch_id"]
        assert priority_tier(score) == p["priority_tier"], p["patch_id"]


@pytest.mark.parametrize("score,tier", [(70, "Critical"), (69.9, "High"), (52, "High"), (51.9, "Moderate")])
def test_tier_limits(score, tier):
    assert priority_tier(score) == tier


def test_closer_to_water_scores_higher():
    base = {"mean_isli": 0.7, "area_ha": 5, "mean_ndvi": 0.1}
    r = ((0.6, 0.9), (0.4, 4.4), (0.05, 0.2))
    near, mid, far, farther = (priority_score({**base, "min_dist_water_m": d}, *r) for d in (0, 150, 300, 900))
    assert near > mid > far == farther


def test_compare_masks():
    pred = np.array([1, 1, 1, 0, 0, 0, 0, 0], bool)
    truth = np.array([1, 1, 0, 1, 0, 0, 0, 0], bool)
    r = gt.compare_masks(pred, truth, np.ones(8, bool))
    assert (r["precision"], r["recall"], r["iou"]) == (0.6667, 0.6667, 0.5)
    assert r["random_guess_precision"] == 0.375


def test_point_scores_weight_recall_by_area():
    rows = [(I, "informal")] * 3 + [(I, "not_informal")] + [(F, "informal")] + [(F, "not_informal")] * 3 + [(F, "unsure")]
    r = gt.score_points(rows, informal_px=100, formal_px=300)
    assert r["precision"] == 0.75
    assert r["labelled_points"] == 8 and r["unsure_points"] == 1
    assert r["recall_area_weighted"] == 0.5  # 75 found, 75 missed
    assert r["precision_ci95"][0] < 0.75 < r["precision_ci95"][1]


def test_points_need_both_groups():
    assert gt.score_points([(I, "informal")], 1, 1) is None


def test_reads_kml_with_holes(tmp_path):
    sq = lambda a, b: " ".join(f"{x},{y},0" for x, y in [(a, a), (b, a), (b, b), (a, b), (a, a)])
    ring = lambda tag, c: f"<{tag}><LinearRing><coordinates>{c}</coordinates></LinearRing></{tag}>"
    kml = tmp_path / "s.kml"
    kml.write_text(
        '<kml xmlns="http://www.opengis.net/kml/2.2"><Document><Placemark><Polygon>'
        + ring("outerBoundaryIs", sq(0, 4)) + ring("innerBoundaryIs", sq(1, 2))
        + "</Polygon></Placemark></Document></kml>"
    )
    (poly,) = gt.read_kml_polygons(kml)
    assert poly.area == 15


def test_service_facts_use_a_500_m_limit():
    step = 1 / 111195  # about one metre of latitude
    amenities = [("school", 80.0, 13.0 + 400 * step), ("toilet", 80.0, 13.0 + 600 * step)]
    nearest, missing = gt.service_facts(13.0, 80.0, amenities)
    assert nearest["school"] == pytest.approx(400, abs=1) and nearest["hospital"] is None
    assert missing == ["hospital", "transit", "toilet"]


def test_published_official_slums_are_consistent():
    data = json.loads((ROOT / "outputs" / gt.SLUMS_NAME).read_text(encoding="utf-8"))
    slums = [f["properties"] for f in data["features"]]
    assert len(slums) == 30
    for s in slums:
        if s["nearest_service_m"]:
            far = [c for c in gt.SERVICES if s["nearest_service_m"][c] is None or s["nearest_service_m"][c] > 500]
            assert s["missing_services_500m"] == far, s["name"]


def test_end_to_end_against_the_maps_own_patches(tmp_path, monkeypatch):
    """Feeding the published patches back in as 'truth' must score almost perfectly."""
    src = ROOT / "outputs" / "informal_neighbourhoods_v3.geojson"
    gt_dir = tmp_path / "gt"
    gt_dir.mkdir()
    (gt_dir / "patches.geojson").write_text(src.read_text(encoding="utf-8"), encoding="utf-8")
    for d in ("outputs", "web/public/outputs"):
        (tmp_path / d).mkdir(parents=True)
    monkeypatch.setattr(gt, "GT_DIR", gt_dir)
    monkeypatch.setattr(gt, "SHEET", gt_dir / "none.csv")
    monkeypatch.setattr(gt, "BASE", tmp_path)
    gt.validate()
    result = json.loads((tmp_path / "outputs" / gt.RESULT_NAME).read_text())
    assert len(result["patch_match_pct"]) == 35 and min(result["patch_match_pct"].values()) > 99
    b = result["boundaries"]
    assert b["recall"] > 0.99
    assert b["precision"] == pytest.approx(2.464 / 2.605, abs=0.01)  # patches under 0.5 ha were dropped
    assert b["area_in_study_km2"] == pytest.approx(2.464, abs=0.01)
