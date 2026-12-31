"""Million-Neighborhoods-inspired Street-Block Connectivity & Last-Mile Access Analysis.

Computes projected (EPSG:32644, UTM Zone 44N) building-to-road last-mile access
and topological street-graph connectivity metrics for all 35 detected informal
neighbourhood patches in Central Chennai.

Inputs:
  - data/osm_buildings.geojson (OSM building footprints; 8,545 polygons)
  - data/osm_context.geojson (baseline OSM motorable road network; 2,934 ways, 11 classes)
    + Overpass API padded motorable road network (350 m pad outside AOI bbox so all
      10 boundary-adjacent patches have unclipped 250 m intersection/dead-end buffers;
      cached to data/osm_roads_padded.geojson; falls back cleanly to osm_context.geojson
      if Overpass is unavailable)
  - outputs/informal_neighbourhoods_v3.geojson (35 patches)

Outputs (exact copies):
  - outputs/street_connectivity.json
  - web/public/outputs/street_connectivity.json
"""

from __future__ import annotations

import json
import math
import shutil
import time
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np
import requests
from pyproj import Transformer
from shapely import STRtree
from shapely.geometry import LineString, Point, box, shape
from shapely.ops import transform

from config import AOI_BBOX_WGS84, DATA_DIR, OUTPUT_DIR, TARGET_CRS

BASE_DIR = Path(__file__).resolve().parent
WEB_OUT_DIR = BASE_DIR / "web" / "public" / "outputs"

BLDG_PATH = DATA_DIR / "osm_buildings.geojson"
CTX_PATH = DATA_DIR / "osm_context.geojson"
PADDED_ROADS_CACHE = DATA_DIR / "osm_roads_padded.geojson"
PATCHES_PATH = OUTPUT_DIR / "informal_neighbourhoods_v3.geojson"
OUT_PATH = OUTPUT_DIR / "street_connectivity.json"
WEB_OUT_PATH = WEB_OUT_DIR / "street_connectivity.json"

BUFFER_RADIUS_M = 250.0
FULL_BUFFER_AREA_KM2 = math.pi * (BUFFER_RADIUS_M ** 2) / 1e6
PAD_DEG = 0.0035  # ~380 m buffer around AOI bbox so 250 m circles are fully covered

OVERPASS_ENDPOINTS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
]

HEADERS = {
    "User-Agent": "VIT-Mapathon-PS2-Chennai-Connectivity/1.0",
    "Accept": "application/json",
}

MOTORABLE_HIGHWAY_REGEX = (
    "^(motorway|motorway_link|trunk|trunk_link|primary|primary_link|"
    "secondary|secondary_link|tertiary|tertiary_link|residential|"
    "living_street|unclassified|service)$"
)
NON_VEHICULAR_REGEX = "^(pedestrian|footway|path|steps|track)$"

OSM_CAVEAT = (
    "OSM building footprints are incomplete and skewed toward larger, mapped structures "
    "in dense informal blocks (median footprint in this AOI is ~187 m2, whereas many "
    "informal dwellings are 15-50 m2). Distance-to-road metrics are therefore lower-bound "
    "screening proxies for emergency-vehicle, piped-water, and waste-collection last-mile "
    "access, NOT exhaustive household surveys. Unmapped narrow lanes/alleys (and "
    "pedestrian-only footpaths excluded from the primary motorable graph) can shift "
    "true walkability; verify locally via community survey before intervention."
)

TIER_RULES = {
    "Constrained / Deep Block": (
        "p90_bldg_to_road_m >= 30.0 OR pct_bldgs_gt_40m_from_road >= 5.0 "
        "OR pct_bldgs_gt_20m_from_road >= 35.0 "
        "OR (dead_end_ratio >= 0.30 AND intersection_density_per_km2 < 200.0)"
    ),
    "Well-Connected": (
        "p90_bldg_to_road_m < 23.0 AND pct_bldgs_gt_40m_from_road < 1.5 "
        "AND pct_bldgs_gt_20m_from_road < 15.0 AND dead_end_ratio < 0.22 "
        "AND intersection_density_per_km2 >= 200.0"
    ),
    "Moderate Access": "All other patches between Constrained / Deep Block and Well-Connected.",
}

CONSTRAINT_SCORE_WEIGHTS = {
    "p90_bldg_to_road_m": 0.30,
    "pct_bldgs_gt_20m_from_road": 0.25,
    "pct_bldgs_gt_40m_from_road": 0.20,
    "dead_end_ratio": 0.15,
    "inv_intersection_density_per_km2": 0.10,
}

# Fixed interpretable anchors for 0-100 last-mile constraint score (clipped to [0, 1])
CONSTRAINT_SCORE_ANCHORS = {
    "p90_bldg_to_road_m": (15.0, 50.0),
    "pct_bldgs_gt_20m_from_road": (0.0, 50.0),
    "pct_bldgs_gt_40m_from_road": (0.0, 15.0),
    "dead_end_ratio": (0.05, 0.45),
    "intersection_density_per_km2": (100.0, 350.0),  # inverted: lower density => higher score
}


def overpass_query(ql: str, label: str, timeout_s: int = 60) -> dict[str, Any]:
    last_err: Exception | None = None
    for endpoint in OVERPASS_ENDPOINTS:
        for attempt in range(2):
            try:
                print(f"Querying Overpass ({label}) at {endpoint} (attempt {attempt + 1}) ...")
                resp = requests.post(
                    endpoint,
                    data={"data": ql},
                    headers=HEADERS,
                    timeout=timeout_s,
                )
                resp.raise_for_status()
                data = resp.json()
                print(f"  Received {len(data.get('elements', []))} elements for {label}.")
                return data
            except Exception as exc:  # pragma: no cover - network fallback
                last_err = exc
                print(f"  Warning: {label} failed on {endpoint}: {exc}")
                time.sleep(2)
    raise RuntimeError(f"All Overpass endpoints failed for {label}: {last_err}")


def load_osm_context_roads() -> list[dict[str, Any]]:
    data = json.loads(CTX_PATH.read_text(encoding="utf-8"))
    return [
        ft
        for ft in data["features"]
        if ft.get("properties", {}).get("highway")
        and ft.get("geometry", {}).get("type") == "LineString"
    ]


def elements_to_geojson_features(elements: list[dict[str, Any]]) -> list[dict[str, Any]]:
    feats: list[dict[str, Any]] = []
    seen: set[int] = set()
    for el in elements:
        el_id = el.get("id")
        if el_id in seen:
            continue
        geom = el.get("geometry") or []
        if len(geom) < 2:
            continue
        tags = el.get("tags", {})
        hw = tags.get("highway", "")
        if not hw:
            continue
        seen.add(el_id)
        coords = [[pt["lon"], pt["lat"]] for pt in geom]
        feats.append(
            {
                "type": "Feature",
                "properties": {
                    "osm_id": el_id,
                    "name": tags.get("name", ""),
                    "highway": hw,
                    "service": tags.get("service", ""),
                },
                "geometry": {"type": "LineString", "coordinates": coords},
            }
        )
    return feats


def load_or_fetch_padded_roads(
    pad_bbox: tuple[float, float, float, float],
    ctx_roads: list[dict[str, Any]],
) -> tuple[list[dict[str, Any]], str, str, list[dict[str, Any]]]:
    """Return (primary_roads, source_label, query_bbox_str, non_vehicular_paths)."""
    south, west, north, east = pad_bbox
    bbox_str = f"{south:.4f},{west:.4f},{north:.4f},{east:.4f}"

    padded_roads: list[dict[str, Any]] | None = None
    non_vehicular: list[dict[str, Any]] = []
    source_label = ""

    if PADDED_ROADS_CACHE.exists():
        cached = json.loads(PADDED_ROADS_CACHE.read_text(encoding="utf-8"))
        meta = cached.get("metadata", {})
        if meta.get("query_bbox_overpass") == bbox_str:
            padded_roads = cached.get("features", [])
            non_vehicular = cached.get("non_vehicular_features", [])
            source_label = (
                "OpenStreetMap Overpass API padded motorable road graph "
                "(cached at data/osm_roads_padded.geojson)"
            )
            print(
                f"Loaded cached padded roads: {len(padded_roads)} motorable, "
                f"{len(non_vehicular)} non-vehicular paths."
            )

    if padded_roads is None:
        try:
            motor_ql = f"""
            [out:json][timeout:60];
            way["highway"~"{MOTORABLE_HIGHWAY_REGEX}"]({bbox_str});
            out geom;
            """
            motor_data = overpass_query(motor_ql, "padded motorable roads")
            padded_roads = elements_to_geojson_features(motor_data.get("elements", []))

            walk_ql = f"""
            [out:json][timeout:45];
            way["highway"~"{NON_VEHICULAR_REGEX}"]({bbox_str});
            out geom;
            """
            try:
                walk_data = overpass_query(walk_ql, "padded non-vehicular paths", timeout_s=45)
                non_vehicular = elements_to_geojson_features(walk_data.get("elements", []))
            except Exception as exc:
                print(f"  Warning: non-vehicular sensitivity query skipped: {exc}")
                non_vehicular = []

            cache_payload = {
                "type": "FeatureCollection",
                "metadata": {
                    "source": "OpenStreetMap Overpass API",
                    "fetched_at_utc": datetime.now(timezone.utc).isoformat(),
                    "query_bbox_overpass": bbox_str,
                    "motorable_highway_regex": MOTORABLE_HIGHWAY_REGEX,
                    "non_vehicular_regex": NON_VEHICULAR_REGEX,
                    "motorable_way_count": len(padded_roads),
                    "non_vehicular_way_count": len(non_vehicular),
                },
                "features": padded_roads,
                "non_vehicular_features": non_vehicular,
            }
            PADDED_ROADS_CACHE.write_text(json.dumps(cache_payload), encoding="utf-8")
            print(f"Saved padded road cache: {PADDED_ROADS_CACHE}")
            source_label = (
                "OpenStreetMap Overpass API padded motorable road graph "
                "(350-380 m pad outside AOI bbox; cached at data/osm_roads_padded.geojson)"
            )
        except Exception as exc:
            print(f"Warning: Overpass padded fetch failed ({exc}); falling back to data/osm_context.geojson.")
            padded_roads = ctx_roads
            source_label = "data/osm_context.geojson (offline fallback; boundary 250 m buffers clipped)"

    return padded_roads, source_label, bbox_str, non_vehicular


def build_road_index(
    roads: list[dict[str, Any]],
    tr: Transformer,
) -> dict[str, Any]:
    """Build projected LineString STRtree and undirected topological node graph."""
    lines: list[LineString] = []
    node_neighbors: dict[tuple[float, float], set[tuple[float, float]]] = defaultdict(set)
    node_xy: dict[tuple[float, float], tuple[float, float]] = {}
    unique_edges: set[tuple[tuple[float, float], tuple[float, float]]] = set()
    hw_counts: Counter[str] = Counter()
    total_length_m = 0.0

    for ft in roads:
        coords = ft["geometry"]["coordinates"]
        if len(coords) < 2:
            continue
        hw_counts[ft["properties"].get("highway", "")] += 1
        pts_xy = [tr.transform(c[0], c[1]) for c in coords]
        ln = LineString(pts_xy)
        if ln.length <= 0:
            continue
        lines.append(ln)
        total_length_m += ln.length

        # Exact 7-decimal-place WGS84 coordinate keys (~1.1 cm) match shared OSM nodes
        # while avoiding false intersections at grade-separated bridges/flyovers.
        keys = [(round(c[0], 7), round(c[1], 7)) for c in coords]
        for k, xy in zip(keys, pts_xy):
            if k not in node_xy:
                node_xy[k] = xy
        for i in range(len(keys) - 1):
            u, v = keys[i], keys[i + 1]
            if u == v:
                continue
            node_neighbors[u].add(v)
            node_neighbors[v].add(u)
            edge = (u, v) if u < v else (v, u)
            unique_edges.add(edge)

    node_keys = list(node_neighbors.keys())
    node_pts = [Point(node_xy[k]) for k in node_keys]
    node_degs = np.array([len(node_neighbors[k]) for k in node_keys], dtype=np.int32)

    return {
        "way_count": len(lines),
        "lines": lines,
        "line_tree": STRtree(lines),
        "hw_counts": dict(hw_counts.most_common()),
        "total_length_km": total_length_m / 1000.0,
        "edge_count": len(unique_edges),
        "node_pts": node_pts,
        "node_degs": node_degs,
        "node_tree": STRtree(node_pts),
        "degree_histogram": {
            str(deg): int(cnt) for deg, cnt in sorted(Counter(node_degs.tolist()).items())
        },
    }


def classify_access_tier(
    p90_m: float,
    pct_gt_20: float,
    pct_gt_40: float,
    dead_end_ratio: float | None,
    inter_density: float,
) -> str:
    dr = dead_end_ratio if dead_end_ratio is not None else 0.0
    if (
        p90_m >= 30.0
        or pct_gt_40 >= 5.0
        or pct_gt_20 >= 35.0
        or (dr >= 0.30 and inter_density < 200.0)
    ):
        return "Constrained / Deep Block"
    if (
        p90_m < 23.0
        and pct_gt_40 < 1.5
        and pct_gt_20 < 15.0
        and dr < 0.22
        and inter_density >= 200.0
    ):
        return "Well-Connected"
    return "Moderate Access"


def compute_constraint_score(
    p90_m: float,
    pct_gt_20: float,
    pct_gt_40: float,
    dead_end_ratio: float | None,
    inter_density: float,
) -> float:
    def norm(val: float, lo: float, hi: float) -> float:
        return max(0.0, min(1.0, (val - lo) / (hi - lo)))

    dr = dead_end_ratio if dead_end_ratio is not None else 0.0
    s_p90 = norm(p90_m, *CONSTRAINT_SCORE_ANCHORS["p90_bldg_to_road_m"])
    s_gt20 = norm(pct_gt_20, *CONSTRAINT_SCORE_ANCHORS["pct_bldgs_gt_20m_from_road"])
    s_gt40 = norm(pct_gt_40, *CONSTRAINT_SCORE_ANCHORS["pct_bldgs_gt_40m_from_road"])
    s_dr = norm(dr, *CONSTRAINT_SCORE_ANCHORS["dead_end_ratio"])
    s_id = 1.0 - norm(inter_density, *CONSTRAINT_SCORE_ANCHORS["intersection_density_per_km2"])

    score = 100.0 * (
        CONSTRAINT_SCORE_WEIGHTS["p90_bldg_to_road_m"] * s_p90
        + CONSTRAINT_SCORE_WEIGHTS["pct_bldgs_gt_20m_from_road"] * s_gt20
        + CONSTRAINT_SCORE_WEIGHTS["pct_bldgs_gt_40m_from_road"] * s_gt40
        + CONSTRAINT_SCORE_WEIGHTS["dead_end_ratio"] * s_dr
        + CONSTRAINT_SCORE_WEIGHTS["inv_intersection_density_per_km2"] * s_id
    )
    return round(score, 1)


def count_non_shared_crossings(roads: list[dict[str, Any]], tr: Transformer) -> int:
    lines = [
        transform(tr.transform, shape(ft["geometry"]))
        for ft in roads
        if len(ft["geometry"]["coordinates"]) >= 2
    ]
    csets = [
        {(round(c[0], 7), round(c[1], 7)) for c in ft["geometry"]["coordinates"]}
        for ft in roads
        if len(ft["geometry"]["coordinates"]) >= 2
    ]
    tree = STRtree(lines)
    crossings = 0
    for i, ln in enumerate(lines):
        for j in tree.query(ln, predicate="intersects"):
            if j <= i or (csets[i] & csets[j]):
                continue
            if ln.intersection(lines[j]).geom_type in ("Point", "MultiPoint"):
                crossings += 1
    return crossings


def main() -> None:
    tr = Transformer.from_crs("EPSG:4326", TARGET_CRS, always_xy=True)

    west, south, east, north = AOI_BBOX_WGS84
    aoi_poly_m = transform(tr.transform, box(west, south, east, north))
    pad_bbox = (south - PAD_DEG, west - PAD_DEG, north + PAD_DEG, east + PAD_DEG)

    print("Loading inputs ...")
    ctx_roads = load_osm_context_roads()
    bldg_gj = json.loads(BLDG_PATH.read_text(encoding="utf-8"))
    bldg_feats = bldg_gj["features"]
    patches_gj = json.loads(PATCHES_PATH.read_text(encoding="utf-8"))
    patch_feats = patches_gj["features"]

    ctx_idx = build_road_index(ctx_roads, tr)
    primary_roads, source_label, query_bbox_str, non_vehicular = load_or_fetch_padded_roads(
        pad_bbox, ctx_roads
    )
    using_padded = primary_roads is not ctx_roads
    road_idx = build_road_index(primary_roads, tr) if using_padded else ctx_idx
    non_shared_ctx = count_non_shared_crossings(ctx_roads, tr)

    all_paths_idx = None
    if non_vehicular:
        all_paths_idx = build_road_index(primary_roads + non_vehicular, tr)

    print(
        f"Buildings: {len(bldg_feats)} | osm_context ways: {ctx_idx['way_count']} | "
        f"primary ways: {road_idx['way_count']} | non-vehicular paths: {len(non_vehicular)} | "
        f"patches: {len(patch_feats)}"
    )

    # Project building polygons & centroids into EPSG:32644
    bldg_polys_m = [transform(tr.transform, shape(ft["geometry"])) for ft in bldg_feats]
    bldg_cents_m = [g.centroid for g in bldg_polys_m]
    bldg_areas_m2 = np.array([g.area for g in bldg_polys_m], dtype=np.float64)
    bldg_tags = [ft["properties"].get("building", "yes") or "yes" for ft in bldg_feats]
    bldg_names = [ft["properties"].get("name", "") or "" for ft in bldg_feats]
    bldg_osm_ids = [ft["properties"].get("osm_id") for ft in bldg_feats]
    bldg_tree = STRtree(bldg_cents_m)

    # Compute distance from every building centroid to nearest primary motorable road
    line_tree = road_idx["line_tree"]
    road_lines = road_idx["lines"]
    bldg_dists_m = np.array(
        [c.distance(road_lines[int(line_tree.nearest(c))]) for c in bldg_cents_m],
        dtype=np.float64,
    )

    # Sensitivity: baseline osm_context roads
    ctx_tree = ctx_idx["line_tree"]
    ctx_lines = ctx_idx["lines"]
    bldg_dists_ctx_m = np.array(
        [c.distance(ctx_lines[int(ctx_tree.nearest(c))]) for c in bldg_cents_m],
        dtype=np.float64,
    )

    # Sensitivity: motorable + non-vehicular walkable paths (pedestrian/footway/path/steps/track)
    bldg_dists_allpaths_m = None
    if all_paths_idx is not None:
        ap_tree = all_paths_idx["line_tree"]
        ap_lines = all_paths_idx["lines"]
        bldg_dists_allpaths_m = np.array(
            [c.distance(ap_lines[int(ap_tree.nearest(c))]) for c in bldg_cents_m],
            dtype=np.float64,
        )

    # Count AOI-wide road nodes inside the unpadded AOI bbox
    aoi_node_idx = road_idx["node_tree"].query(aoi_poly_m, predicate="intersects")
    aoi_node_degs = road_idx["node_degs"][aoi_node_idx]
    aoi_inter_total = int((aoi_node_degs >= 3).sum())
    aoi_dead_total = int((aoi_node_degs == 1).sum())
    aoi_dead_ratio = (
        round(aoi_dead_total / (aoi_dead_total + aoi_inter_total), 4)
        if (aoi_dead_total + aoi_inter_total) > 0
        else None
    )

    patch_records: list[dict[str, Any]] = []
    max_dr_delta_vs_ctx = 0.0
    max_p90_delta_vs_ctx = 0.0
    edge_patch_ids: list[str] = []

    for pf in patch_feats:
        pr = pf["properties"]
        pid = pr["patch_id"]
        pg_m = transform(tr.transform, shape(pf["geometry"]))
        cx, cy = tr.transform(pr["centroid_lon"], pr["centroid_lat"])
        pc_m = Point(cx, cy)
        buf_m = pc_m.buffer(BUFFER_RADIUS_M)

        # Check AOI-edge proximity of centroid
        inter_aoi = buf_m.intersection(aoi_poly_m)
        eff_area_km2 = inter_aoi.area / 1e6
        aoi_edge_truncated_for_ctx = eff_area_km2 < (FULL_BUFFER_AREA_KM2 * 0.995)
        if aoi_edge_truncated_for_ctx:
            edge_patch_ids.append(pid)

        # Building association: inside patch polygon OR within 250 m of patch centroid
        idx_in_poly = set(bldg_tree.query(pg_m, predicate="intersects").tolist())
        idx_c250 = set(bldg_tree.query(buf_m, predicate="intersects").tolist())
        idx_union = sorted(idx_in_poly | idx_c250)
        idx_in_sorted = sorted(idx_in_poly)
        idx_p250 = bldg_tree.query(pg_m.buffer(BUFFER_RADIUS_M), predicate="intersects")

        d = bldg_dists_m[idx_union]
        d_ctx = bldg_dists_ctx_m[idx_union]
        d_in = bldg_dists_m[idx_in_sorted] if idx_in_sorted else np.array([], dtype=np.float64)
        a_u = bldg_areas_m2[idx_union]
        a_in = bldg_areas_m2[idx_in_sorted] if idx_in_sorted else np.array([], dtype=np.float64)

        mean_d = float(d.mean())
        med_d = float(np.median(d))
        p90_d = float(np.percentile(d, 90))
        max_pos = int(np.argmax(d))
        max_bldg_idx = idx_union[max_pos]
        max_d = float(d[max_pos])
        n_gt20 = int((d > 20.0).sum())
        n_gt40 = int((d > 40.0).sum())
        pct_gt20 = 100.0 * n_gt20 / len(d)
        pct_gt40 = 100.0 * n_gt40 / len(d)

        # Graph node metrics in 250 m buffer around patch centroid (using global graph degrees)
        n_idx = road_idx["node_tree"].query(buf_m, predicate="intersects")
        degs = road_idx["node_degs"][n_idx]
        inter_cnt = int((degs >= 3).sum())
        dead_cnt = int((degs == 1).sum())
        deg2_cnt = int((degs == 2).sum())
        denom_area_km2 = FULL_BUFFER_AREA_KM2 if using_padded else eff_area_km2
        inter_dens = inter_cnt / denom_area_km2 if denom_area_km2 > 0 else 0.0
        dead_ratio = (
            dead_cnt / (dead_cnt + inter_cnt) if (dead_cnt + inter_cnt) > 0 else None
        )

        # Road length inside 250 m buffer (clipped)
        cand_road_idx = line_tree.query(buf_m, predicate="intersects")
        road_len_m = sum(road_lines[int(i)].intersection(buf_m).length for i in cand_road_idx)
        road_dens_km_km2 = (road_len_m / 1000.0) / denom_area_km2 if denom_area_km2 > 0 else 0.0

        # Baseline unpadded osm_context comparison (to quantify boundary clipping correction)
        ctx_n_idx = ctx_idx["node_tree"].query(buf_m, predicate="intersects")
        ctx_degs = ctx_idx["node_degs"][ctx_n_idx]
        ctx_inter = int((ctx_degs >= 3).sum())
        ctx_dead = int((ctx_degs == 1).sum())
        ctx_dr = (
            ctx_dead / (ctx_dead + ctx_inter) if (ctx_dead + ctx_inter) > 0 else None
        )
        ctx_p90 = float(np.percentile(d_ctx, 90))
        if dead_ratio is not None and ctx_dr is not None:
            max_dr_delta_vs_ctx = max(max_dr_delta_vs_ctx, abs(dead_ratio - ctx_dr))
        max_p90_delta_vs_ctx = max(max_p90_delta_vs_ctx, abs(p90_d - ctx_p90))

        # Walkable-path sensitivity check
        ap_sensitivity = None
        if bldg_dists_allpaths_m is not None:
            d_ap = bldg_dists_allpaths_m[idx_union]
            ap_sensitivity = {
                "mean_bldg_to_any_path_m": round(float(d_ap.mean()), 1),
                "p90_bldg_to_any_path_m": round(float(np.percentile(d_ap, 90)), 1),
                "pct_bldgs_gt_20m_any_path": round(100.0 * float((d_ap > 20.0).mean()), 1),
                "pct_bldgs_gt_40m_any_path": round(100.0 * float((d_ap > 40.0).mean()), 1),
            }

        tier = classify_access_tier(p90_d, pct_gt20, pct_gt40, dead_ratio, inter_dens)
        constraint_score = compute_constraint_score(
            p90_d, pct_gt20, pct_gt40, dead_ratio, inter_dens
        )

        # Building density inside patch & footprint size context
        area_ha = float(pr["area_ha"])
        bldg_density_inside = len(idx_in_sorted) / area_ha if area_ha > 0 else 0.0
        bldg_cov_pct_inside = 100.0 * float(a_in.sum()) / (area_ha * 10000.0) if area_ha > 0 else 0.0

        # Non-generic building tag flag on farthest building (campus/depot context)
        max_tag = bldg_tags[max_bldg_idx]
        max_name = bldg_names[max_bldg_idx]
        max_area = float(bldg_areas_m2[max_bldg_idx])

        patch_records.append(
            {
                "patch_id": pid,
                "nearest_locality": pr["nearest_locality"],
                "area_ha": area_ha,
                "centroid_lat": pr["centroid_lat"],
                "centroid_lon": pr["centroid_lon"],
                "priority_score": pr["priority_score"],
                "priority_tier": pr["priority_tier"],
                "mean_isli": pr["mean_isli"],
                # Core required metrics
                "buildings_inside_or_250m": len(idx_union),
                "mean_bldg_to_road_m": round(mean_d, 1),
                "p90_bldg_to_road_m": round(p90_d, 1),
                "max_bldg_to_road_m": round(max_d, 1),
                "pct_bldgs_gt_20m_from_road": round(pct_gt20, 1),
                "pct_bldgs_gt_40m_from_road": round(pct_gt40, 1),
                "intersection_count_250m": inter_cnt,
                "intersection_density_per_km2": round(inter_dens, 1),
                "dead_end_ratio": round(dead_ratio, 3) if dead_ratio is not None else None,
                "last_mile_access_tier": tier,
                # Additional transparent diagnostics
                "last_mile_constraint_score": constraint_score,
                "median_bldg_to_road_m": round(med_d, 1),
                "count_bldgs_gt_20m_from_road": n_gt20,
                "count_bldgs_gt_40m_from_road": n_gt40,
                "dead_end_count_250m": dead_cnt,
                "degree_2_count_250m": deg2_cnt,
                "road_length_m_250m": round(road_len_m, 1),
                "road_density_km_per_km2_250m": round(road_dens_km_km2, 2),
                "buildings_inside_polygon": len(idx_in_sorted),
                "buildings_centroid_250m": len(idx_c250),
                "buildings_poly_buffer_250m": int(len(idx_p250)),
                "bldg_density_per_ha_inside": round(bldg_density_inside, 1),
                "bldg_footprint_coverage_pct_inside": round(bldg_cov_pct_inside, 1),
                "median_bldg_footprint_m2_250m": round(float(np.median(a_u)), 1),
                "inside_polygon_metrics": {
                    "count": len(idx_in_sorted),
                    "mean_bldg_to_road_m": round(float(d_in.mean()), 1) if len(d_in) else None,
                    "p90_bldg_to_road_m": round(float(np.percentile(d_in, 90)), 1) if len(d_in) else None,
                    "pct_bldgs_gt_20m_from_road": round(100.0 * float((d_in > 20.0).mean()), 1) if len(d_in) else None,
                    "pct_bldgs_gt_40m_from_road": round(100.0 * float((d_in > 40.0).mean()), 1) if len(d_in) else None,
                    "low_sample_warning": len(idx_in_sorted) < 10,
                },
                "max_dist_building_info": {
                    "osm_id": bldg_osm_ids[max_bldg_idx],
                    "name": max_name or None,
                    "building_tag": max_tag,
                    "footprint_area_m2": round(max_area, 1),
                    "note": (
                        "Large footprint (>1,000 m2); distance reflects centroid offset inside a "
                        "large campus/complex rather than small-dwelling setback."
                        if max_area > 1000.0
                        else None
                    ),
                },
                "aoi_edge_250m_buffer_in_bbox_pct": round(100.0 * eff_area_km2 / FULL_BUFFER_AREA_KM2, 1),
                "aoi_edge_padded_overpass_used": bool(using_padded and aoi_edge_truncated_for_ctx),
                "osm_context_unpadded_comparison": {
                    "intersection_count_250m": ctx_inter,
                    "dead_end_count_250m": ctx_dead,
                    "dead_end_ratio": round(ctx_dr, 3) if ctx_dr is not None else None,
                    "p90_bldg_to_road_m": round(ctx_p90, 1),
                },
                "incl_non_vehicular_paths_sensitivity": ap_sensitivity,
                "osm_completeness_caveat": True,
            }
        )

    # Assign constraint_rank (1 = most constrained)
    ranked_order = sorted(
        patch_records,
        key=lambda r: (
            -r["last_mile_constraint_score"],
            -r["p90_bldg_to_road_m"],
            -r["pct_bldgs_gt_20m_from_road"],
        ),
    )
    for rank, rec in enumerate(ranked_order, start=1):
        rec["constraint_rank"] = rank

    # AOI-wide summary stats
    tier_counts = dict(Counter(r["last_mile_access_tier"] for r in patch_records))
    all_p90 = np.array([r["p90_bldg_to_road_m"] for r in patch_records])
    all_mean = np.array([r["mean_bldg_to_road_m"] for r in patch_records])
    all_gt20 = np.array([r["pct_bldgs_gt_20m_from_road"] for r in patch_records])
    all_gt40 = np.array([r["pct_bldgs_gt_40m_from_road"] for r in patch_records])
    all_id = np.array([r["intersection_density_per_km2"] for r in patch_records])
    all_dr = np.array([r["dead_end_ratio"] for r in patch_records if r["dead_end_ratio"] is not None])

    # Distinct buildings associated with at least one patch (polygon or 250 m)
    associated_union: set[int] = set()
    inside_any_union: set[int] = set()
    for pf in patch_feats:
        pg_m = transform(tr.transform, shape(pf["geometry"]))
        pc_m = Point(tr.transform(pf["properties"]["centroid_lon"], pf["properties"]["centroid_lat"]))
        inside_any_union.update(bldg_tree.query(pg_m, predicate="intersects").tolist())
        associated_union.update(bldg_tree.query(pg_m, predicate="intersects").tolist())
        associated_union.update(bldg_tree.query(pc_m.buffer(BUFFER_RADIUS_M), predicate="intersects").tolist())

    top5_constrained = [
        {
            "constraint_rank": r["constraint_rank"],
            "patch_id": r["patch_id"],
            "nearest_locality": r["nearest_locality"],
            "area_ha": r["area_ha"],
            "last_mile_access_tier": r["last_mile_access_tier"],
            "last_mile_constraint_score": r["last_mile_constraint_score"],
            "buildings_inside_or_250m": r["buildings_inside_or_250m"],
            "buildings_inside_polygon": r["buildings_inside_polygon"],
            "mean_bldg_to_road_m": r["mean_bldg_to_road_m"],
            "p90_bldg_to_road_m": r["p90_bldg_to_road_m"],
            "max_bldg_to_road_m": r["max_bldg_to_road_m"],
            "pct_bldgs_gt_20m_from_road": r["pct_bldgs_gt_20m_from_road"],
            "pct_bldgs_gt_40m_from_road": r["pct_bldgs_gt_40m_from_road"],
            "intersection_density_per_km2": r["intersection_density_per_km2"],
            "dead_end_ratio": r["dead_end_ratio"],
        }
        for r in ranked_order[:5]
    ]

    output: dict[str, Any] = {
        "metadata": {
            "framework": "Million-Neighborhoods-inspired last-mile street-block connectivity",
            "generated_at_utc": datetime.now(timezone.utc).isoformat(),
            "script": "12_street_connectivity.py",
            "crs": TARGET_CRS,
            "aoi_bbox_wgs84": AOI_BBOX_WGS84,
            "buffer_radius_m": BUFFER_RADIUS_M,
            "buffer_area_km2": round(FULL_BUFFER_AREA_KM2, 5),
            "patch_count": len(patch_records),
            "building_association_rule": (
                "Unique OSM building footprints whose polygon centroid lies inside/on "
                "the patch polygon OR within 250 m of the patch centroid "
                "(inside_polygon_metrics also provided separately)."
            ),
            "road_sources": {
                "primary_source": source_label,
                "primary_query_bbox_overpass": query_bbox_str if using_padded else None,
                "primary_way_count": road_idx["way_count"],
                "primary_unique_edges": road_idx["edge_count"],
                "primary_total_length_km": round(road_idx["total_length_km"], 2),
                "primary_highway_class_counts": road_idx["hw_counts"],
                "osm_context_baseline_way_count": ctx_idx["way_count"],
                "osm_context_highway_class_counts": ctx_idx["hw_counts"],
                "osm_context_non_shared_line_crossings": non_shared_ctx,
                "osm_context_assessment": (
                    "data/osm_context.geojson already contains 2,934 motorable highway ways "
                    "across 11 classes (trunk, primary, secondary, tertiary, residential, "
                    "living_street, unclassified, service, *_link) — sufficient for interior "
                    "patches. However, 10 of 35 patches lie <250 m from the AOI bbox edge, "
                    "leaving up to 42% of the 250 m buffer outside osm_context.geojson "
                    "(e.g., INF-28 had 0.509 dead_end_ratio when unclipped vs 0.254 with the "
                    "padded Overpass graph). Non-vehicular paths (pedestrian/footway/path/"
                    "steps/track) are excluded from primary motorable emergency-access metrics "
                    "and reported separately as a sensitivity check."
                ),
                "non_vehicular_sensitivity_way_count": len(non_vehicular),
                "non_vehicular_highway_class_counts": (
                    dict(Counter(ft["properties"]["highway"] for ft in non_vehicular).most_common())
                    if non_vehicular
                    else {}
                ),
            },
            "graph_method": {
                "node_matching": "Shared exact WGS84 coordinates rounded to 7 decimal places (~1.1 cm)",
                "rationale": (
                    "Preserves true OSM topological junctions and avoids creating false "
                    "intersections at grade-separated bridges/flyovers (27 non-shared crossings "
                    "in osm_context.geojson)."
                ),
                "intersection_definition": "Undirected simple-graph node with degree >= 3 (global degree)",
                "dead_end_definition": "Undirected simple-graph node with degree == 1 (global degree)",
                "dead_end_ratio_formula": "deg1_nodes / (deg1_nodes + deg3plus_nodes) inside 250 m buffer",
                "distance_metric": "Euclidean meters in EPSG:32644 from building polygon centroid to nearest motorable road LineString",
            },
            "tier_rules": TIER_RULES,
            "constraint_score_method": {
                "range": "0-100 (higher = more constrained last-mile access)",
                "weights": CONSTRAINT_SCORE_WEIGHTS,
                "anchors_min_max": CONSTRAINT_SCORE_ANCHORS,
            },
            "caveat": OSM_CAVEAT,
        },
        "aoi_summary": {
            "total_osm_buildings": len(bldg_feats),
            "unique_buildings_inside_any_patch": len(inside_any_union),
            "unique_buildings_associated_any_patch": len(associated_union),
            "osm_building_area_m2": {
                "min": round(float(bldg_areas_m2.min()), 1),
                "median": round(float(np.median(bldg_areas_m2)), 1),
                "mean": round(float(bldg_areas_m2.mean()), 1),
                "p90": round(float(np.percentile(bldg_areas_m2, 90)), 1),
                "max": round(float(bldg_areas_m2.max()), 1),
                "total_km2": round(float(bldg_areas_m2.sum() / 1e6), 3),
            },
            "all_osm_buildings_to_road_m": {
                "min": round(float(bldg_dists_m.min()), 1),
                "median": round(float(np.median(bldg_dists_m)), 1),
                "mean": round(float(bldg_dists_m.mean()), 1),
                "p90": round(float(np.percentile(bldg_dists_m, 90)), 1),
                "max": round(float(bldg_dists_m.max()), 1),
                "count_gt_20m": int((bldg_dists_m > 20.0).sum()),
                "pct_gt_20m": round(100.0 * float((bldg_dists_m > 20.0).mean()), 1),
                "count_gt_40m": int((bldg_dists_m > 40.0).sum()),
                "pct_gt_40m": round(100.0 * float((bldg_dists_m > 40.0).mean()), 1),
            },
            "all_osm_buildings_incl_non_vehicular_sensitivity": (
                {
                    "mean_m": round(float(bldg_dists_allpaths_m.mean()), 1),
                    "p90_m": round(float(np.percentile(bldg_dists_allpaths_m, 90)), 1),
                    "pct_gt_20m": round(100.0 * float((bldg_dists_allpaths_m > 20.0).mean()), 1),
                    "pct_gt_40m": round(100.0 * float((bldg_dists_allpaths_m > 40.0).mean()), 1),
                }
                if bldg_dists_allpaths_m is not None
                else None
            ),
            "aoi_road_graph_nodes": {
                "intersections_deg3plus_in_aoi": aoi_inter_total,
                "dead_ends_deg1_in_aoi": aoi_dead_total,
                "dead_end_ratio_in_aoi": aoi_dead_ratio,
                "global_graph_degree_histogram": road_idx["degree_histogram"],
            },
            "patch_tier_counts": {
                "Constrained / Deep Block": tier_counts.get("Constrained / Deep Block", 0),
                "Moderate Access": tier_counts.get("Moderate Access", 0),
                "Well-Connected": tier_counts.get("Well-Connected", 0),
            },
            "patch_metric_summary": {
                "mean_of_patch_mean_bldg_to_road_m": round(float(all_mean.mean()), 1),
                "median_of_patch_p90_bldg_to_road_m": round(float(np.median(all_p90)), 1),
                "max_patch_p90_bldg_to_road_m": round(float(all_p90.max()), 1),
                "mean_patch_pct_gt_20m": round(float(all_gt20.mean()), 1),
                "mean_patch_pct_gt_40m": round(float(all_gt40.mean()), 1),
                "median_intersection_density_per_km2": round(float(np.median(all_id)), 1),
                "median_dead_end_ratio": round(float(np.median(all_dr)), 3),
                "patches_with_lt_10_buildings_inside_polygon": sum(
                    1 for r in patch_records if r["buildings_inside_polygon"] < 10
                ),
            },
            "boundary_padding_audit": {
                "patches_within_250m_of_aoi_edge": len(edge_patch_ids),
                "edge_patch_ids": edge_patch_ids,
                "max_abs_delta_dead_end_ratio_vs_osm_context": round(max_dr_delta_vs_ctx, 3),
                "max_abs_delta_p90_m_vs_osm_context": round(max_p90_delta_vs_ctx, 1),
            },
            "top_5_most_constrained": top5_constrained,
        },
        "patches": patch_records,
    }

    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    WEB_OUT_DIR.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(json.dumps(output, indent=2), encoding="utf-8")
    shutil.copyfile(OUT_PATH, WEB_OUT_PATH)

    print(f"\nSaved: {OUT_PATH} ({OUT_PATH.stat().st_size:,} bytes)")
    print(f"Copied: {WEB_OUT_PATH} ({WEB_OUT_PATH.stat().st_size:,} bytes)")
    print(f"Tiers: {output['aoi_summary']['patch_tier_counts']}")
    print("Top 5 most constrained patches:")
    for t in top5_constrained:
        print(
            f"  #{t['constraint_rank']} {t['patch_id']} ({t['nearest_locality']}): "
            f"score={t['last_mile_constraint_score']}, tier={t['last_mile_access_tier']}, "
            f"p90={t['p90_bldg_to_road_m']}m, >20m={t['pct_bldgs_gt_20m_from_road']}%, "
            f">40m={t['pct_bldgs_gt_40m_from_road']}%, dens={t['intersection_density_per_km2']}/km2, "
            f"dead_end={t['dead_end_ratio']}"
        )


if __name__ == "__main__":
    main()
