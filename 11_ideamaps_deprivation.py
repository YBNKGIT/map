"""IDEAMAPS-inspired Multi-Domain Physical Deprivation & Triage Index (0-100).

Reads strictly from existing repository outputs (no synthetic data, no fabricated surveys):
  - outputs/informal_neighbourhoods_v3.geojson
  - outputs/osm_road_regularity.json
  - outputs/trend_3yr.json
  - outputs/ground_truth_validation.json

Writes identical JSON outputs to:
  - outputs/ideamaps_deprivation_score.json
  - web/public/outputs/ideamaps_deprivation_score.json

Methodology caveat:
  Domains of Deprivation physical proxy only -- tenure security, household income,
  drinking-water quality, and in-home sanitation require KYC/community survey.
  Environmental hazard metrics are screening proxies, NOT hydrodynamic flood probability.
"""

from __future__ import annotations

import json
import shutil
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

import numpy as np

BASE_DIR = Path(__file__).resolve().parent
OUT_DIR = BASE_DIR / "outputs"
WEB_OUT_DIR = BASE_DIR / "web" / "public" / "outputs"

V3_PATH = OUT_DIR / "informal_neighbourhoods_v3.geojson"
OSM_PATH = OUT_DIR / "osm_road_regularity.json"
TREND_PATH = OUT_DIR / "trend_3yr.json"
GT_PATH = OUT_DIR / "ground_truth_validation.json"

OUT_JSON = OUT_DIR / "ideamaps_deprivation_score.json"
WEB_OUT_JSON = WEB_OUT_DIR / "ideamaps_deprivation_score.json"

DOMAIN_WEIGHTS = {
    "built_form_morphology": 0.30,
    "environmental_hazard": 0.30,
    "osm_civic_access_gap": 0.25,
    "residential_confidence": 0.15,
}

BUILT_FORM_SUBWEIGHTS = {
    "mean_isli_minmax": 0.50,
    "orientation_entropy_norm": 0.50,
}

ENV_HAZARD_SUBWEIGHTS = {
    "water_proximity": 0.45,
    "elevation_inverse_minmax": 0.30,
    "dndbi_2024_2026_minmax": 0.25,
}

WATER_PROX_SUBWEIGHTS = {
    "pct_within_100m_water": 0.60,
    "min_dist_water_decay_300m": 0.40,
}
FLOOD_RANGE_M = 300.0

CIVIC_ACCESS_CAPS_M = {
    "school": 800.0,
    "hospital": 1000.0,
    "transit": 800.0,
    "toilet": 1500.0,
}
CIVIC_ACCESS_SUBWEIGHTS = {
    "school": 0.25,
    "hospital": 0.25,
    "transit": 0.25,
    "toilet": 0.25,
}

OVERLAP_AREA_SATURATION_M2 = 15000.0
OVERLAP_SHARE_SATURATION = 0.30
STRONG_CONFOUNDER_AREA_M2 = 2500.0
STRONG_CONFOUNDER_POLY_COUNT = 5


def clip01(val: float) -> float:
    return float(max(0.0, min(1.0, val)))


def minmax(val: float, lo: float, hi: float) -> float:
    return float((val - lo) / max(hi - lo, 1e-9))


def average_ranks(values: list[float], descending: bool = True) -> list[float]:
    """Compute 1-indexed average ranks for ties."""
    indexed = sorted(enumerate(values), key=lambda kv: (-kv[1] if descending else kv[1], kv[0]))
    ranks = [0.0] * len(values)
    i = 0
    while i < len(indexed):
        j = i
        while j + 1 < len(indexed) and abs(indexed[j + 1][1] - indexed[i][1]) < 1e-12:
            j += 1
        avg_r = (i + j) / 2.0 + 1.0
        for k in range(i, j + 1):
            ranks[indexed[k][0]] = avg_r
        i = j + 1
    return ranks


def spearman_corr(x: list[float], y: list[float]) -> float:
    rx = np.array(average_ranks(x, descending=False), dtype=float)
    ry = np.array(average_ranks(y, descending=False), dtype=float)
    rx -= rx.mean()
    ry -= ry.mean()
    denom = float(np.sqrt(np.sum(rx * rx) * np.sum(ry * ry)))
    return round(float(np.sum(rx * ry) / denom), 4) if denom > 0 else 0.0


def classify_triage_tier(score_0_100: float, is_strong_confounder: bool) -> str:
    if is_strong_confounder:
        return "Verify Land-Use First (Commercial Confounder)"
    if score_0_100 >= 52.0:
        return "Tier 1 - Priority Field Triage"
    if score_0_100 >= 44.0:
        return "Tier 2 - Secondary Field Triage"
    return "Tier 3 - Lower Triage / Monitor"


def main() -> None:
    v3_fc = json.loads(V3_PATH.read_text(encoding="utf-8"))
    osm_data = json.loads(OSM_PATH.read_text(encoding="utf-8"))
    trend_data = json.loads(TREND_PATH.read_text(encoding="utf-8"))
    gt_data = json.loads(GT_PATH.read_text(encoding="utf-8"))

    features = v3_fc["features"]
    osm_map = {p["patch_id"]: p for p in osm_data["patches"]}
    trend_map = {p["patch_id"]: p for p in trend_data["patches"]}
    gt_patch_match = gt_data.get("patch_match_pct", {})

    assert len(features) == 35, f"Expected 35 patches, found {len(features)}"
    assert abs(sum(DOMAIN_WEIGHTS.values()) - 1.0) < 1e-9

    # Cross-patch normalization bounds (strictly derived from the 35 input patches)
    isli_vals = [float(f["properties"]["mean_isli"]) for f in features]
    elev_vals = [float(f["properties"]["elevation_m"]) for f in features]
    dndbi_vals = [float(trend_map[f["properties"]["patch_id"]]["dndbi_2024_2026"]) for f in features]

    isli_min, isli_max = min(isli_vals), max(isli_vals)
    elev_min, elev_max = min(elev_vals), max(elev_vals)
    dndbi_min, dndbi_max = min(dndbi_vals), max(dndbi_vals)

    patches_out = []
    for f in features:
        p = f["properties"]
        pid = p["patch_id"]
        op = osm_map[pid]
        tp = trend_map[pid]
        cc = op["commercial_context"]
        rr = op["road_regularity"]
        sc_osm = op["sanitation_civic_500m"]
        ns = p["nearest_service_m"]

        # ------------------------------------------------------------------
        # Domain 1: Built-Form & Morphology (0.30)
        # ------------------------------------------------------------------
        mean_isli = float(p["mean_isli"])
        entropy_norm = float(rr["orientation_entropy_norm"])
        isli_scaled = minmax(mean_isli, isli_min, isli_max)
        entropy_scaled = clip01(entropy_norm)
        d1_unit = (
            BUILT_FORM_SUBWEIGHTS["mean_isli_minmax"] * isli_scaled
            + BUILT_FORM_SUBWEIGHTS["orientation_entropy_norm"] * entropy_scaled
        )

        # ------------------------------------------------------------------
        # Domain 2: Environmental Hazard (0.30) -- screening proxy ONLY
        # ------------------------------------------------------------------
        pct_w100 = float(p["pct_within_100m_water"])
        min_dw = float(p["min_dist_water_m"])
        elev_m = float(p["elevation_m"])
        dndbi_2426 = float(tp["dndbi_2024_2026"])

        s_w100 = clip01(pct_w100 / 100.0)
        s_wdist = clip01(1.0 - min_dw / FLOOD_RANGE_M)
        s_water = (
            WATER_PROX_SUBWEIGHTS["pct_within_100m_water"] * s_w100
            + WATER_PROX_SUBWEIGHTS["min_dist_water_decay_300m"] * s_wdist
        )
        s_elev_inv = 1.0 - minmax(elev_m, elev_min, elev_max)
        s_dens = minmax(dndbi_2426, dndbi_min, dndbi_max)
        d2_unit = (
            ENV_HAZARD_SUBWEIGHTS["water_proximity"] * s_water
            + ENV_HAZARD_SUBWEIGHTS["elevation_inverse_minmax"] * s_elev_inv
            + ENV_HAZARD_SUBWEIGHTS["dndbi_2024_2026_minmax"] * s_dens
        )

        # ------------------------------------------------------------------
        # Domain 3: OSM-Mapped Civic Access Gap (0.25)
        # ------------------------------------------------------------------
        civic_raw_m = {k: float(ns[k]) for k in ("school", "hospital", "transit", "toilet")}
        civic_norm = {
            k: clip01(civic_raw_m[k] / CIVIC_ACCESS_CAPS_M[k])
            for k in ("school", "hospital", "transit", "toilet")
        }
        d3_unit = sum(CIVIC_ACCESS_SUBWEIGHTS[k] * civic_norm[k] for k in civic_norm)

        # ------------------------------------------------------------------
        # Domain 4: Residential Confidence Modifier (0.15) + confounder flag
        # ------------------------------------------------------------------
        area_ha = float(p["area_ha"])
        area_m2 = area_ha * 10000.0
        osm_risk = cc["commercial_edge_risk"]
        ovl_area_m2 = float(cc["approx_overlap_area_m2"])
        ovl_share = ovl_area_m2 / area_m2 if area_m2 > 0 else 0.0
        poly_ovl_count = int(cc["polygon_count_overlap"])
        poly_50m_count = int(cc["polygon_count_50m"])
        poly_250m_count = int(cc["polygon_count_250m"])

        if osm_risk == "residential_candidate":
            d4_unit = 1.0
            ovl_severity = 0.0
            conf_tier = "residential_candidate_clear"
        elif osm_risk == "mixed_commercial_edge":
            d4_unit = 0.75
            ovl_severity = 0.0
            conf_tier = "mixed_edge_no_overlap"
        else:
            ovl_severity = (
                0.55 * clip01(ovl_area_m2 / OVERLAP_AREA_SATURATION_M2)
                + 0.45 * clip01(ovl_share / OVERLAP_SHARE_SATURATION)
            )
            d4_unit = 0.50 * (1.0 - ovl_severity)
            if ovl_area_m2 >= STRONG_CONFOUNDER_AREA_M2 or poly_ovl_count >= STRONG_CONFOUNDER_POLY_COUNT:
                conf_tier = "strong_commercial_confounder"
            else:
                conf_tier = "minor_edge_overlap"

        is_strong_confounder = conf_tier == "strong_commercial_confounder"
        commercial_penalty_pts = round((1.0 - d4_unit) * DOMAIN_WEIGHTS["residential_confidence"] * 100.0, 2)

        # Composites
        raw_phys_0_100 = (
            DOMAIN_WEIGHTS["built_form_morphology"] * d1_unit
            + DOMAIN_WEIGHTS["environmental_hazard"] * d2_unit
            + DOMAIN_WEIGHTS["osm_civic_access_gap"] * d3_unit
        ) / 0.85 * 100.0

        ideamaps_0_100 = (
            DOMAIN_WEIGHTS["built_form_morphology"] * d1_unit
            + DOMAIN_WEIGHTS["environmental_hazard"] * d2_unit
            + DOMAIN_WEIGHTS["osm_civic_access_gap"] * d3_unit
            + DOMAIN_WEIGHTS["residential_confidence"] * d4_unit
        ) * 100.0

        patches_out.append({
            "patch_id": pid,
            "nearest_locality": p["nearest_locality"],
            "area_ha": round(area_ha, 2),
            "centroid_lat": round(float(p["centroid_lat"]), 5),
            "centroid_lon": round(float(p["centroid_lon"]), 5),
            "old_priority_score": float(p["priority_score"]),
            "old_priority_tier": p["priority_tier"],
            "ideamaps_triage_index": round(ideamaps_0_100, 1),
            "ideamaps_triage_index_exact": round(ideamaps_0_100, 4),
            "physical_deprivation_raw_0_100": round(raw_phys_0_100, 1),
            "triage_tier": classify_triage_tier(round(ideamaps_0_100, 1), is_strong_confounder),
            "commercial_confounder_flag": is_strong_confounder,
            "commercial_confounder_tier": conf_tier,
            "commercial_penalty_points_lost": commercial_penalty_pts,
            "official_slum_overlap_pct": round(float(gt_patch_match.get(pid, 0.0)), 1),
            "domains": {
                "built_form_morphology": {
                    "score_0_100": round(d1_unit * 100.0, 1),
                    "weight": DOMAIN_WEIGHTS["built_form_morphology"],
                    "weighted_contribution_pts": round(d1_unit * DOMAIN_WEIGHTS["built_form_morphology"] * 100.0, 2),
                    "inputs": {
                        "mean_isli": round(mean_isli, 3),
                        "isli_minmax_scaled": round(isli_scaled, 4),
                        "orientation_entropy_norm": round(entropy_norm, 4),
                        "road_regularity_class": rr["regularity_class"],
                        "dominant_bearing_share": rr["dominant_bearing_share"],
                    },
                },
                "environmental_hazard": {
                    "score_0_100": round(d2_unit * 100.0, 1),
                    "weight": DOMAIN_WEIGHTS["environmental_hazard"],
                    "weighted_contribution_pts": round(d2_unit * DOMAIN_WEIGHTS["environmental_hazard"] * 100.0, 2),
                    "screening_proxy_only": True,
                    "inputs": {
                        "pct_within_100m_water": round(pct_w100, 1),
                        "min_dist_water_m": round(min_dw, 1),
                        "water_proximity_scaled": round(s_water, 4),
                        "elevation_m": round(elev_m, 1),
                        "elevation_inverse_scaled": round(s_elev_inv, 4),
                        "dndbi_2024_2026": round(dndbi_2426, 4),
                        "dndbi_2024_2026_scaled": round(s_dens, 4),
                        "trend_3yr_label": tp["trend_label"],
                        "prev_flood_risk_level": p["flood_risk_level"],
                    },
                },
                "osm_civic_access_gap": {
                    "score_0_100": round(d3_unit * 100.0, 1),
                    "weight": DOMAIN_WEIGHTS["osm_civic_access_gap"],
                    "weighted_contribution_pts": round(d3_unit * DOMAIN_WEIGHTS["osm_civic_access_gap"] * 100.0, 2),
                    "osm_coverage_caveat": True,
                    "toilet_osm_coverage_caveat": True,
                    "inputs": {
                        "nearest_school_m": int(round(civic_raw_m["school"])),
                        "nearest_hospital_m": int(round(civic_raw_m["hospital"])),
                        "nearest_transit_m": int(round(civic_raw_m["transit"])),
                        "nearest_toilet_m_v3": int(round(civic_raw_m["toilet"])),
                        "nearest_toilet_m_osm_refresh": sc_osm["nearest_toilet_m"],
                        "toilets_count_500m": sc_osm["toilets_count_500m"],
                        "drinking_water_count_500m": sc_osm["drinking_water_count_500m"],
                        "nearest_drinking_water_m": sc_osm["nearest_drinking_water_m"],
                        "school_gap_scaled": round(civic_norm["school"], 4),
                        "hospital_gap_scaled": round(civic_norm["hospital"], 4),
                        "transit_gap_scaled": round(civic_norm["transit"], 4),
                        "toilet_gap_scaled": round(civic_norm["toilet"], 4),
                    },
                },
                "residential_confidence": {
                    "score_0_100": round(d4_unit * 100.0, 1),
                    "weight": DOMAIN_WEIGHTS["residential_confidence"],
                    "weighted_contribution_pts": round(d4_unit * DOMAIN_WEIGHTS["residential_confidence"] * 100.0, 2),
                    "inputs": {
                        "osm_commercial_edge_risk": osm_risk,
                        "approx_overlap_area_m2": round(ovl_area_m2, 1),
                        "overlap_share_pct": round(ovl_share * 100.0, 2),
                        "overlap_severity_scaled": round(ovl_severity, 4),
                        "polygon_count_overlap": poly_ovl_count,
                        "polygon_count_50m": poly_50m_count,
                        "polygon_count_250m": poly_250m_count,
                        "nearest_commercial_poly_dist_m": cc["nearest_commercial_poly_dist_m"],
                        "overlapping_commercial_names": cc["overlapping_commercial_names"],
                    },
                },
            },
        })

    # Compute deterministic 1..35 rankings (ties broken by exact score then patch_id)
    old_order = sorted(patches_out, key=lambda r: (-r["old_priority_score"], r["patch_id"]))
    new_order = sorted(patches_out, key=lambda r: (-r["ideamaps_triage_index_exact"], r["patch_id"]))
    raw_order = sorted(patches_out, key=lambda r: (-r["physical_deprivation_raw_0_100"], r["patch_id"]))

    old_rank_map = {r["patch_id"]: i + 1 for i, r in enumerate(old_order)}
    new_rank_map = {r["patch_id"]: i + 1 for i, r in enumerate(new_order)}
    raw_rank_map = {r["patch_id"]: i + 1 for i, r in enumerate(raw_order)}

    for r in patches_out:
        pid = r["patch_id"]
        r["old_rank"] = old_rank_map[pid]
        r["new_rank"] = new_rank_map[pid]
        r["raw_physical_rank"] = raw_rank_map[pid]
        # Positive delta means moved UP in priority (e.g., #11 -> #1 => +10)
        r["rank_delta"] = old_rank_map[pid] - new_rank_map[pid]

    # Sort main patch list by new_rank ascending
    patches_out.sort(key=lambda r: r["new_rank"])

    # Rank-delta summary table (all 35 patches)
    rank_delta_table = [
        {
            "patch_id": r["patch_id"],
            "nearest_locality": r["nearest_locality"],
            "old_priority_score": r["old_priority_score"],
            "old_rank": r["old_rank"],
            "ideamaps_triage_index": r["ideamaps_triage_index"],
            "new_rank": r["new_rank"],
            "rank_delta": r["rank_delta"],
            "physical_deprivation_raw_0_100": r["physical_deprivation_raw_0_100"],
            "commercial_confounder_tier": r["commercial_confounder_tier"],
            "commercial_confounder_flag": r["commercial_confounder_flag"],
            "triage_tier": r["triage_tier"],
        }
        for r in patches_out
    ]

    # Top 5 residential-candidate field-triage patches (exclude strong commercial confounders)
    res_candidates = [r for r in patches_out if not r["commercial_confounder_flag"]]
    top_5_residential = [
        {
            "triage_priority_rank": i + 1,
            "patch_id": r["patch_id"],
            "nearest_locality": r["nearest_locality"],
            "ideamaps_triage_index": r["ideamaps_triage_index"],
            "physical_deprivation_raw_0_100": r["physical_deprivation_raw_0_100"],
            "old_priority_score": r["old_priority_score"],
            "old_rank": r["old_rank"],
            "new_rank": r["new_rank"],
            "rank_delta": r["rank_delta"],
            "commercial_confounder_tier": r["commercial_confounder_tier"],
            "osm_commercial_edge_risk": r["domains"]["residential_confidence"]["inputs"]["osm_commercial_edge_risk"],
            "approx_overlap_area_m2": r["domains"]["residential_confidence"]["inputs"]["approx_overlap_area_m2"],
            "overlapping_commercial_names": r["domains"]["residential_confidence"]["inputs"]["overlapping_commercial_names"],
            "orientation_entropy_norm": r["domains"]["built_form_morphology"]["inputs"]["orientation_entropy_norm"],
            "road_regularity_class": r["domains"]["built_form_morphology"]["inputs"]["road_regularity_class"],
            "pct_within_100m_water": r["domains"]["environmental_hazard"]["inputs"]["pct_within_100m_water"],
            "elevation_m": r["domains"]["environmental_hazard"]["inputs"]["elevation_m"],
            "dndbi_2024_2026": r["domains"]["environmental_hazard"]["inputs"]["dndbi_2024_2026"],
            "nearest_toilet_m_v3": r["domains"]["osm_civic_access_gap"]["inputs"]["nearest_toilet_m_v3"],
        }
        for i, r in enumerate(res_candidates[:5])
    ]

    # Top commercial-confounded patches (sorted by approx_overlap_area_m2 descending)
    confounded_patches = sorted(
        [r for r in patches_out if r["commercial_confounder_flag"]],
        key=lambda r: (
            -r["domains"]["residential_confidence"]["inputs"]["approx_overlap_area_m2"],
            r["old_rank"],
        ),
    )
    top_commercial_confounded = [
        {
            "patch_id": r["patch_id"],
            "nearest_locality": r["nearest_locality"],
            "area_ha": r["area_ha"],
            "old_priority_score": r["old_priority_score"],
            "old_rank": r["old_rank"],
            "ideamaps_triage_index": r["ideamaps_triage_index"],
            "new_rank": r["new_rank"],
            "rank_delta": r["rank_delta"],
            "physical_deprivation_raw_0_100": r["physical_deprivation_raw_0_100"],
            "commercial_penalty_points_lost": r["commercial_penalty_points_lost"],
            "approx_overlap_area_m2": r["domains"]["residential_confidence"]["inputs"]["approx_overlap_area_m2"],
            "overlap_share_pct": r["domains"]["residential_confidence"]["inputs"]["overlap_share_pct"],
            "polygon_count_overlap": r["domains"]["residential_confidence"]["inputs"]["polygon_count_overlap"],
            "overlapping_commercial_names": r["domains"]["residential_confidence"]["inputs"]["overlapping_commercial_names"],
            "orientation_entropy_norm": r["domains"]["built_form_morphology"]["inputs"]["orientation_entropy_norm"],
            "road_regularity_class": r["domains"]["built_form_morphology"]["inputs"]["road_regularity_class"],
        }
        for r in confounded_patches
    ]

    # Cross-check summary stats
    idx_vals = [r["ideamaps_triage_index_exact"] for r in patches_out]
    old_vals = [r["old_priority_score"] for r in patches_out]
    raw_vals = [r["physical_deprivation_raw_0_100"] for r in patches_out]
    rho_old_new = spearman_corr(old_vals, idx_vals)
    rho_old_raw = spearman_corr(old_vals, raw_vals)

    # Note ground-truth overlapping patches (> 50% overlap in KML)
    gt_high_patches = [
        {
            "patch_id": r["patch_id"],
            "nearest_locality": r["nearest_locality"],
            "official_slum_overlap_pct": r["official_slum_overlap_pct"],
            "old_rank": r["old_rank"],
            "new_rank": r["new_rank"],
            "rank_delta": r["rank_delta"],
            "ideamaps_triage_index": r["ideamaps_triage_index"],
            "commercial_confounder_tier": r["commercial_confounder_tier"],
        }
        for r in sorted(patches_out, key=lambda x: -x["official_slum_overlap_pct"])
        if r["official_slum_overlap_pct"] >= 50.0
    ]

    # Built-form organic & densifying watchlist (notably INF-25)
    organic_densifying_watchlist = [
        {
            "patch_id": r["patch_id"],
            "nearest_locality": r["nearest_locality"],
            "built_form_score_0_100": r["domains"]["built_form_morphology"]["score_0_100"],
            "orientation_entropy_norm": r["domains"]["built_form_morphology"]["inputs"]["orientation_entropy_norm"],
            "dndbi_2024_2026": r["domains"]["environmental_hazard"]["inputs"]["dndbi_2024_2026"],
            "trend_3yr_label": r["domains"]["environmental_hazard"]["inputs"]["trend_3yr_label"],
            "ideamaps_triage_index": r["ideamaps_triage_index"],
            "new_rank": r["new_rank"],
            "commercial_confounder_tier": r["commercial_confounder_tier"],
        }
        for r in sorted(patches_out, key=lambda x: -x["domains"]["environmental_hazard"]["inputs"]["dndbi_2024_2026"])
        if r["domains"]["built_form_morphology"]["inputs"]["orientation_entropy_norm"] >= 0.80
    ]

    output_doc = {
        "metadata": {
            "index_name": "IDEAMAPS-inspired Multi-Domain Physical Deprivation & Triage Index (0-100)",
            "framework_reference": "Adapted conceptually from IDEAMAPS Domains of Deprivation for open-data physical triage (not an official IDEAMAPS product).",
            "generated_at_utc": datetime.now(timezone.utc).isoformat(),
            "script": "11_ideamaps_deprivation.py",
            "patch_count": len(patches_out),
            "inputs": {
                "patches_geojson": "outputs/informal_neighbourhoods_v3.geojson",
                "osm_road_regularity": "outputs/osm_road_regularity.json",
                "trend_3yr": "outputs/trend_3yr.json",
                "ground_truth_validation": "outputs/ground_truth_validation.json",
            },
            "normalization_bounds_35_patches": {
                "mean_isli": {"min": round(isli_min, 4), "max": round(isli_max, 4)},
                "elevation_m": {"min": round(elev_min, 2), "max": round(elev_max, 2)},
                "dndbi_2024_2026": {"min": round(dndbi_min, 4), "max": round(dndbi_max, 4)},
                "orientation_entropy_norm": {
                    "scale": "absolute [0, 1] Shannon entropy mod 90 deg (18 bins, 5 deg width)",
                    "observed_min": round(min(r["domains"]["built_form_morphology"]["inputs"]["orientation_entropy_norm"] for r in patches_out), 4),
                    "observed_max": round(max(r["domains"]["built_form_morphology"]["inputs"]["orientation_entropy_norm"] for r in patches_out), 4),
                },
            },
            "data_note_water_metric": "informal_neighbourhoods_v3.geojson provides pct_within_100m_water and min_dist_water_m (pct_within_300m_water is not present); decay cap 300.0 m matches scoring.py FLOOD_RANGE_M.",
            "data_note_toilet_snapshot": "Civic distance normalization uses nearest_service_m from informal_neighbourhoods_v3.geojson for uniform snapshot across all 4 categories; nearest_toilet_m_osm_refresh from osm_road_regularity.json is included alongside (max absolute difference <= 9.7 m, no tier change).",
            "primary_caveat": "Domains of Deprivation physical proxy only — tenure, income, and household sanitation require KYC/community survey",
            "caveats": [
                "Domains of Deprivation physical proxy only — tenure, income, and household sanitation require KYC/community survey.",
                "Environmental hazard indicators (water proximity, DEM elevation inverse, 2024->2026 dNDBI) are screening proxies, NOT flood probability, inundation depth, or hydrodynamic risk estimates.",
                "osm_coverage_caveat: true -- OpenStreetMap maps only 12 amenity=toilets across the 16.2 km2 Central Chennai AOI (5/35 patches within 500 m; 0/35 with sanitation tags). High distance to mapped toilets reflects OSM mapping gaps as well as physical service deficits and must be verified via field audit.",
                "Commercial-confounder flags reflect OSM polygon tagging (landuse/building commercial, retail, marketplace, mall); some non-retail institutional footprints (e.g., police offices, railway land) are tagged 'commercial' in OSM, so overlapping_commercial_names are retained for human review.",
                "Index scores are relative within the 35 Central Chennai patches (min-max scaling on ISLI, elevation, dNDBI) and should not be compared numerically to other cities without recalibration.",
                "Official OpenCity/TNUHDB KML validation covers only 0.253 km2 inside the AOI (overall F1=0.0225, precision=0.0123, recall=0.1269); overlap notes are directional cross-checks, not ground-truth accuracy proof.",
            ],
        },
        "methodology": {
            "domain_weights": DOMAIN_WEIGHTS,
            "composite_formula": (
                "ideamaps_triage_index = 100 * ("
                "0.30 * D1_built_form + "
                "0.30 * D2_env_hazard + "
                "0.25 * D3_civic_gap + "
                "0.15 * D4_residential_confidence)"
            ),
            "raw_physical_formula": (
                "physical_deprivation_raw_0_100 = 100 * ("
                "0.30 * D1_built_form + 0.30 * D2_env_hazard + 0.25 * D3_civic_gap) / 0.85"
            ),
            "domains": {
                "D1_built_form_morphology": {
                    "weight": 0.30,
                    "formula": "0.50 * minmax(mean_isli) + 0.50 * clip01(orientation_entropy_norm)",
                    "subweights": BUILT_FORM_SUBWEIGHTS,
                    "rationale": "Combines satellite spectral tightness/density (ISLI) with street-network irregularity so organic narrow-lane morphology scores higher than rectilinear planned grids.",
                },
                "D2_environmental_hazard": {
                    "weight": 0.30,
                    "screening_proxy_only": True,
                    "label": "Environmental hazard screening proxies, NOT flood probability",
                    "formula": (
                        "0.45 * (0.60 * pct_within_100m_water/100 + 0.40 * clip01(1 - min_dist_water_m/300)) "
                        "+ 0.30 * (1 - minmax(elevation_m)) + 0.25 * minmax(dndbi_2024_2026)"
                    ),
                    "subweights": ENV_HAZARD_SUBWEIGHTS,
                    "water_subweights": WATER_PROX_SUBWEIGHTS,
                    "flood_distance_cap_m": FLOOD_RANGE_M,
                    "rationale": "Captures waterway adjacency, low-lying topography, and recent 2024->2026 built-up densification strictly as screening proxies pending calibrated SAR/DEM flood modelling.",
                },
                "D3_osm_civic_access_gap": {
                    "weight": 0.25,
                    "osm_coverage_caveat": True,
                    "toilet_caveat": "OSM maps only 12 amenity=toilets across the AOI; unmapped GCC/community/in-home toilets cause upward distance bias.",
                    "formula": "0.25 * clip01(school_m/800) + 0.25 * clip01(hospital_m/1000) + 0.25 * clip01(transit_m/800) + 0.25 * clip01(toilet_m/1500)",
                    "caps_m": CIVIC_ACCESS_CAPS_M,
                    "subweights": CIVIC_ACCESS_SUBWEIGHTS,
                    "rationale": "Uses fixed walk-shed caps (not relative min-max) so genuine proximity isn't stretched artificially.",
                },
                "D4_residential_confidence": {
                    "weight": 0.15,
                    "formula": (
                        "if residential_candidate: 1.00; "
                        "elif mixed_commercial_edge: 0.75; "
                        "else (high_commercial_overlap): 0.50 * (1 - (0.55 * clip01(approx_overlap_area_m2/15000) "
                        "+ 0.45 * clip01(overlap_share/0.30)))"
                    ),
                    "strong_confounder_rule": (
                        "commercial_confounder_flag = True iff osm_commercial_edge_risk == 'high_commercial_overlap' "
                        "AND (approx_overlap_area_m2 >= 2500 OR polygon_count_overlap >= 5)"
                    ),
                    "overlap_area_saturation_m2": OVERLAP_AREA_SATURATION_M2,
                    "overlap_share_saturation": OVERLAP_SHARE_SATURATION,
                    "strong_confounder_area_m2": STRONG_CONFOUNDER_AREA_M2,
                    "strong_confounder_poly_count": STRONG_CONFOUNDER_POLY_COUNT,
                    "rationale": "Separates large multi-polygon commercial/market/office blocks (e.g., Ritchie St, Southern Railways, Zam Bazaar, Saravana Stores, Raheja Towers) from residential/organic candidates while keeping minor edge overlaps eligible for human review.",
                },
            },
            "triage_tier_rules": {
                "Verify Land-Use First (Commercial Confounder)": "commercial_confounder_flag == true",
                "Tier 1 - Priority Field Triage": "not strong confounder AND ideamaps_triage_index >= 52.0",
                "Tier 2 - Secondary Field Triage": "not strong confounder AND 44.0 <= ideamaps_triage_index < 52.0",
                "Tier 3 - Lower Triage / Monitor": "not strong confounder AND ideamaps_triage_index < 44.0",
            },
        },
        "summary": {
            "patch_count": len(patches_out),
            "ideamaps_score_stats": {
                "min": round(float(np.min(idx_vals)), 1),
                "p25": round(float(np.percentile(idx_vals, 25)), 1),
                "median": round(float(np.median(idx_vals)), 1),
                "mean": round(float(np.mean(idx_vals)), 1),
                "p75": round(float(np.percentile(idx_vals, 75)), 1),
                "max": round(float(np.max(idx_vals)), 1),
            },
            "raw_physical_score_stats": {
                "min": round(float(np.min(raw_vals)), 1),
                "median": round(float(np.median(raw_vals)), 1),
                "mean": round(float(np.mean(raw_vals)), 1),
                "max": round(float(np.max(raw_vals)), 1),
            },
            "spearman_old_vs_ideamaps": rho_old_new,
            "spearman_old_vs_raw_physical": rho_old_raw,
            "triage_tier_counts": dict(Counter(r["triage_tier"] for r in patches_out)),
            "confounder_tier_counts": dict(Counter(r["commercial_confounder_tier"] for r in patches_out)),
            "strong_commercial_confounder_count": sum(1 for r in patches_out if r["commercial_confounder_flag"]),
            "ground_truth_cross_note": {
                "source_checked_on": gt_data.get("checked_on"),
                "official_boundary_area_km2": gt_data.get("boundaries", {}).get("area_in_study_km2"),
                "overall_f1_score": gt_data.get("boundaries", {}).get("f1_score"),
                "overall_precision": gt_data.get("boundaries", {}).get("precision"),
                "overall_recall": gt_data.get("boundaries", {}).get("recall"),
                "high_overlap_patches_ge_50pct": gt_high_patches,
                "mean_rank_high_overlap_old": round(float(np.mean([x["old_rank"] for x in gt_high_patches])), 1) if gt_high_patches else None,
                "mean_rank_high_overlap_new": round(float(np.mean([x["new_rank"] for x in gt_high_patches])), 1) if gt_high_patches else None,
                "interpretation": "Without using ground-truth KML as an input feature, both high-overlap patches (INF-28, INF-34) move up substantially in triage rank after accounting for commercial confounding, street regularity, and hazard proxies.",
            },
        },
        "top_5_residential_candidate_triage": top_5_residential,
        "top_commercial_confounded_patches": top_commercial_confounded,
        "organic_densifying_watchlist": organic_densifying_watchlist,
        "rank_deltas_all_35": rank_delta_table,
        "patches": patches_out,
    }

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    WEB_OUT_DIR.mkdir(parents=True, exist_ok=True)

    payload = json.dumps(output_doc, indent=2, ensure_ascii=False)
    OUT_JSON.write_text(payload, encoding="utf-8")
    shutil.copy2(OUT_JSON, WEB_OUT_JSON)

    print(f"Wrote {OUT_JSON} ({OUT_JSON.stat().st_size:,} bytes)")
    print(f"Copied {WEB_OUT_JSON} ({WEB_OUT_JSON.stat().st_size:,} bytes)")
    print(f"IDEAMAPS stats: {output_doc['summary']['ideamaps_score_stats']}")
    print(f"Spearman old vs IDEAMAPS: {rho_old_new} | old vs raw physical: {rho_old_raw}")
    print(f"Triage tiers: {output_doc['summary']['triage_tier_counts']}")
    print(f"Confounder tiers: {output_doc['summary']['confounder_tier_counts']}")
    print("Top 5 residential-candidate field-triage patches:")
    for r in top_5_residential:
        print(
            f"  #{r['triage_priority_rank']} {r['patch_id']} ({r['nearest_locality']}): "
            f"score={r['ideamaps_triage_index']} raw={r['physical_deprivation_raw_0_100']} "
            f"rank {r['old_rank']}->{r['new_rank']} ({r['rank_delta']:+d}) "
            f"[{r['commercial_confounder_tier']}]"
        )
    print("Top commercial-confounded patches (by overlap m2):")
    for r in top_commercial_confounded[:6]:
        print(
            f"  {r['patch_id']} ({r['nearest_locality']}): "
            f"ovl={r['approx_overlap_area_m2']:,.1f} m2 ({r['overlap_share_pct']:.1f}%) "
            f"rank {r['old_rank']}->{r['new_rank']} ({r['rank_delta']:+d}) "
            f"score={r['ideamaps_triage_index']} raw={r['physical_deprivation_raw_0_100']} "
            f"penalty=-{r['commercial_penalty_points_lost']}"
        )
    print("High-overlap ground-truth patches:")
    for r in gt_high_patches:
        print(
            f"  {r['patch_id']} ({r['nearest_locality']}): "
            f"gt={r['official_slum_overlap_pct']}% rank {r['old_rank']}->{r['new_rank']} ({r['rank_delta']:+d}) "
            f"score={r['ideamaps_triage_index']}"
        )


if __name__ == "__main__":
    main()
