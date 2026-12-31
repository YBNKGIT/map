"""OSM Context Enrichment for Central Chennai Informal Neighbourhoods (Task 3).

Uses pure Python standard library + requests + numpy (no rasterio/shapely required).
1. Queries Overpass API (with fallback mirrors, generous timeout, and retries) over
   the Central Chennai AOI bbox (13.0500,80.2495,13.0862,80.2865) to fetch:
   - Commercial/retail/market polygons and nodes:
     landuse=commercial, landuse=retail, amenity=marketplace, shop=mall,
     shop=department_store, building=commercial, building=retail
   - Road network ways:
     highway~"^(primary|secondary|tertiary|residential|living_street|service|unclassified|pedestrian)$"
   - Sanitation/civic check:
     amenity=toilets, sanitation=*, amenity=drinking_water
2. Computes for each of the 35 patches in outputs/informal_neighbourhoods_v3.geojson:
   - Count & nearest edge-to-edge distance to commercial/retail/market polygons
     (plus overlap detection and approximate overlap area)
   - Road-network regularity metrics within 250 m of each patch centroid:
     segment count, total road length (m), mean segment length (m),
     orientation entropy (Shannon entropy of length-weighted bearings mod 90°)
   - Sanitation/civic proximity metrics (toilets, sanitation tag, drinking water)
   - Revised commercial-edge risk flag:
     high_commercial_overlap | mixed_commercial_edge | residential_candidate
3. Saves:
   - outputs/osm_commercial_polygons.geojson
   - outputs/osm_road_regularity.json
   And copies both to web/public/outputs/.
"""

from __future__ import annotations

import json
import math
import shutil
import time
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import requests

from config import AOI_BBOX_WGS84, DATA_DIR, OUTPUT_DIR

BASE_DIR = Path(__file__).resolve().parent
WEB_OUT_DIR = BASE_DIR / "web" / "public" / "outputs"

WEST, SOUTH, EAST, NORTH = AOI_BBOX_WGS84
BBOX_STR = f"{SOUTH},{WEST},{NORTH},{EAST}"

# Local equirectangular projection origin (center of AOI)
LAT0 = 0.5 * (SOUTH + NORTH)
LON0 = 0.5 * (WEST + EAST)
M_PER_DEG_LAT = 111132.92 - 559.82 * math.cos(2 * math.radians(LAT0)) + 1.175 * math.cos(4 * math.radians(LAT0))
M_PER_DEG_LON = 111412.84 * math.cos(math.radians(LAT0)) - 93.5 * math.cos(3 * math.radians(LAT0))

OVERPASS_ENDPOINTS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
]

HEADERS = {
    "User-Agent": "VIT-Mapathon-PS2-Chennai-OSMEnrich/1.0",
    "Accept": "application/json",
}

ROAD_HIGHWAY_REGEX = "^(primary|secondary|tertiary|residential|living_street|service|unclassified|pedestrian)$"
ALLOWED_HIGHWAYS = {
    "primary",
    "secondary",
    "tertiary",
    "residential",
    "living_street",
    "service",
    "unclassified",
    "pedestrian",
}

BUFFER_RADIUS_M = 250.0
ENTROPY_BINS = 18  # 18 bins across [0, 90) deg -> 5 deg bin width
OVERLAP_GRID_STEP_M = 10.0  # grid spacing for approximate overlap area estimate


# ---------------------------------------------------------------------------
# Coordinate & geometry helpers (pure Python + numpy)
# ---------------------------------------------------------------------------

def to_xy(lon: float, lat: float) -> tuple[float, float]:
    """Convert WGS84 lon/lat to local planar meters (x=East, y=North)."""
    return ((lon - LON0) * M_PER_DEG_LON, (lat - LAT0) * M_PER_DEG_LAT)


def haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    R = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2.0 * R * math.asin(min(1.0, math.sqrt(a)))


def ring_area_m2(ring_xy: list[tuple[float, float]]) -> float:
    if len(ring_xy) < 3:
        return 0.0
    s = 0.0
    n = len(ring_xy)
    for i in range(n - 1):
        x1, y1 = ring_xy[i]
        x2, y2 = ring_xy[i + 1]
        s += x1 * y2 - x2 * y1
    return abs(s) * 0.5


def bbox_of_xy(pts: list[tuple[float, float]]) -> tuple[float, float, float, float]:
    xs = [p[0] for p in pts]
    ys = [p[1] for p in pts]
    return (min(xs), min(ys), max(xs), max(ys))


def bbox_intersects(a: tuple[float, float, float, float], b: tuple[float, float, float, float], pad: float = 0.0) -> bool:
    return not (a[2] + pad < b[0] or b[2] + pad < a[0] or a[3] + pad < b[1] or b[3] + pad < a[1])


def bbox_min_dist(a: tuple[float, float, float, float], b: tuple[float, float, float, float]) -> float:
    dx = max(0.0, a[0] - b[2], b[0] - a[2])
    dy = max(0.0, a[1] - b[3], b[1] - a[3])
    return math.hypot(dx, dy)


def point_in_ring(px: float, py: float, ring: list[tuple[float, float]]) -> bool:
    """Ray-casting point-in-polygon test."""
    inside = False
    n = len(ring)
    j = n - 1
    for i in range(n):
        xi, yi = ring[i]
        xj, yj = ring[j]
        if (yi > py) != (yj > py):
            x_int = (xj - xi) * (py - yi) / (yj - yi) + xi
            if px < x_int:
                inside = not inside
        j = i
    return inside


def points_in_ring_np(xs: np.ndarray, ys: np.ndarray, ring: list[tuple[float, float]]) -> np.ndarray:
    """Vectorized ray-casting point-in-polygon test for 1D arrays xs, ys."""
    inside = np.zeros(xs.shape, dtype=bool)
    n = len(ring)
    j = n - 1
    for i in range(n):
        xi, yi = ring[i]
        xj, yj = ring[j]
        cond = (yi > ys) != (yj > ys)
        if np.any(cond):
            denom = yj - yi
            x_int = (xj - xi) * (ys[cond] - yi) / denom + xi
            inside_cond = xs[cond] < x_int
            inside[cond] ^= inside_cond
        j = i
    return inside


def point_in_poly_rings(px: float, py: float, rings: list[list[tuple[float, float]]]) -> bool:
    """Point-in-polygon with optional holes (first ring outer, rest holes)."""
    if not rings or not point_in_ring(px, py, rings[0]):
        return False
    for hole in rings[1:]:
        if point_in_ring(px, py, hole):
            return False
    return True


def points_in_poly_rings_np(xs: np.ndarray, ys: np.ndarray, rings: list[list[tuple[float, float]]]) -> np.ndarray:
    if not rings:
        return np.zeros(xs.shape, dtype=bool)
    inside = points_in_ring_np(xs, ys, rings[0])
    for hole in rings[1:]:
        if np.any(inside):
            inside[inside] &= ~points_in_ring_np(xs[inside], ys[inside], hole)
    return inside


def point_to_segment_dist(px: float, py: float, ax: float, ay: float, bx: float, by: float) -> float:
    dx, dy = bx - ax, by - ay
    len2 = dx * dx + dy * dy
    if len2 <= 1e-12:
        return math.hypot(px - ax, py - ay)
    t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / len2))
    return math.hypot(px - (ax + t * dx), py - (ay + t * dy))


def _orient(ax: float, ay: float, bx: float, by: float, cx: float, cy: float) -> float:
    return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)


def _on_segment(ax: float, ay: float, bx: float, by: float, cx: float, cy: float) -> bool:
    return (
        min(ax, bx) - 1e-9 <= cx <= max(ax, bx) + 1e-9
        and min(ay, by) - 1e-9 <= cy <= max(ay, by) + 1e-9
    )


def segments_intersect(
    a: tuple[float, float],
    b: tuple[float, float],
    c: tuple[float, float],
    d: tuple[float, float],
) -> bool:
    o1 = _orient(a[0], a[1], b[0], b[1], c[0], c[1])
    o2 = _orient(a[0], a[1], b[0], b[1], d[0], d[1])
    o3 = _orient(c[0], c[1], d[0], d[1], a[0], a[1])
    o4 = _orient(c[0], c[1], d[0], d[1], b[0], b[1])
    if (o1 > 0) != (o2 > 0) and (o3 > 0) != (o4 > 0):
        return True
    if abs(o1) <= 1e-9 and _on_segment(a[0], a[1], b[0], b[1], c[0], c[1]):
        return True
    if abs(o2) <= 1e-9 and _on_segment(a[0], a[1], b[0], b[1], d[0], d[1]):
        return True
    if abs(o3) <= 1e-9 and _on_segment(c[0], c[1], d[0], d[1], a[0], a[1]):
        return True
    if abs(o4) <= 1e-9 and _on_segment(c[0], c[1], d[0], d[1], b[0], b[1]):
        return True
    return False


def segment_to_segment_dist(
    a: tuple[float, float],
    b: tuple[float, float],
    c: tuple[float, float],
    d: tuple[float, float],
) -> float:
    if segments_intersect(a, b, c, d):
        return 0.0
    return min(
        point_to_segment_dist(a[0], a[1], c[0], c[1], d[0], d[1]),
        point_to_segment_dist(b[0], b[1], c[0], c[1], d[0], d[1]),
        point_to_segment_dist(c[0], c[1], a[0], a[1], b[0], b[1]),
        point_to_segment_dist(d[0], d[1], a[0], a[1], b[0], b[1]),
    )


def ring_to_ring_dist(r1: list[tuple[float, float]], r2: list[tuple[float, float]]) -> float:
    """Minimum distance between two closed rings (0 if edges intersect or one contains the other)."""
    if not r1 or not r2:
        return float("inf")
    if point_in_ring(r1[0][0], r1[0][1], r2) or point_in_ring(r2[0][0], r2[0][1], r1):
        return 0.0
    best = float("inf")
    n1 = len(r1) - 1
    n2 = len(r2) - 1
    for i in range(n1):
        a, b = r1[i], r1[i + 1]
        for j in range(n2):
            c, d = r2[j], r2[j + 1]
            dist = segment_to_segment_dist(a, b, c, d)
            if dist < best:
                best = dist
                if best == 0.0:
                    return 0.0
    return best


def geom_to_polys_xy(geometry: dict) -> list[list[list[tuple[float, float]]]]:
    """Return list of polygons, each a list of closed rings in local XY meters."""
    gtype = geometry.get("type")
    coords = geometry.get("coordinates", [])
    polys = []
    if gtype == "Polygon":
        rings = [[to_xy(pt[0], pt[1]) for pt in r] for r in coords if len(r) >= 4]
        if rings:
            polys.append(rings)
    elif gtype == "MultiPolygon":
        for poly in coords:
            rings = [[to_xy(pt[0], pt[1]) for pt in r] for r in poly if len(r) >= 4]
            if rings:
                polys.append(rings)
    return polys


def poly_distance_to_multipoly(
    p_polys: list[dict],
    c_poly: dict,
) -> float:
    """Exact minimum edge-to-edge distance between a patch (Multi)Polygon and a single Polygon."""
    best = float("inf")
    cb = c_poly["bbox"]
    c_rings = c_poly["rings"]
    for pp in p_polys:
        lb = bbox_min_dist(pp["bbox"], cb)
        if lb >= best:
            continue
        p_rings = pp["rings"]
        # Check containment carefully (outer ring minus holes)
        if point_in_poly_rings(c_rings[0][0][0], c_rings[0][0][1], p_rings):
            return 0.0
        if point_in_poly_rings(p_rings[0][0][0], p_rings[0][0][1], c_rings):
            return 0.0
        # Edge-to-edge across outer rings (and patch holes if any)
        d = ring_to_ring_dist(p_rings[0], c_rings[0])
        if d == 0.0:
            return 0.0
        if d < best:
            best = d
    return best


def estimate_overlap_area_m2(p_polys: list[dict], c_poly: dict, step_m: float = OVERLAP_GRID_STEP_M) -> float:
    """Approximate intersection area (m^2) via regular grid sampling inside bbox overlap."""
    total = 0.0
    cb = c_poly["bbox"]
    c_rings = c_poly["rings"]
    for pp in p_polys:
        pb = pp["bbox"]
        if not bbox_intersects(pb, cb):
            continue
        x0 = max(pb[0], cb[0])
        y0 = max(pb[1], cb[1])
        x1 = min(pb[2], cb[2])
        y1 = min(pb[3], cb[3])
        if x1 <= x0 or y1 <= y0:
            continue
        # Adaptive step for very tiny polygons so we don't miss them
        span = min(x1 - x0, y1 - y0)
        eff_step = min(step_m, max(1.0, span / 8.0))
        xs = np.arange(x0 + eff_step * 0.5, x1, eff_step)
        ys = np.arange(y0 + eff_step * 0.5, y1, eff_step)
        if xs.size == 0 or ys.size == 0:
            continue
        gx, gy = np.meshgrid(xs, ys)
        fx = gx.ravel()
        fy = gy.ravel()
        in_c = points_in_poly_rings_np(fx, fy, c_rings)
        if not np.any(in_c):
            continue
        in_p = points_in_poly_rings_np(fx[in_c], fy[in_c], pp["rings"])
        total += float(np.sum(in_p)) * (eff_step * eff_step)
    return total


def clip_segment_to_circle(
    x1: float, y1: float, x2: float, y2: float, cx: float, cy: float, r: float
) -> tuple[float, float, float, float] | None:
    """Clip segment (x1,y1)-(x2,y2) to circle centered at (cx,cy) with radius r."""
    dx, dy = x2 - x1, y2 - y1
    fx, fy = x1 - cx, y1 - cy
    a = dx * dx + dy * dy
    if a <= 1e-12:
        return None
    b = 2.0 * (fx * dx + fy * dy)
    c = fx * fx + fy * fy - r * r
    disc = b * b - 4.0 * a * c
    if disc < 0.0:
        return None
    sqrt_disc = math.sqrt(disc)
    t1 = (-b - sqrt_disc) / (2.0 * a)
    t2 = (-b + sqrt_disc) / (2.0 * a)
    t_lo = max(0.0, t1)
    t_hi = min(1.0, t2)
    if t_hi <= t_lo + 1e-9:
        return None
    return (x1 + t_lo * dx, y1 + t_lo * dy, x1 + t_hi * dx, y1 + t_hi * dy)


# ---------------------------------------------------------------------------
# Overpass API querying with fallback mirrors, generous timeout & retry
# ---------------------------------------------------------------------------

def overpass_query(ql: str, label: str, max_retries: int = 2, timeout_s: int = 120) -> tuple[dict, dict]:
    """Query Overpass API across fallback mirrors. Returns (json_data, status_meta)."""
    errors = []
    for endpoint in OVERPASS_ENDPOINTS:
        for attempt in range(1, max_retries + 1):
            t0 = time.time()
            try:
                print(f"[{label}] POST {endpoint} (attempt {attempt}/{max_retries}, timeout={timeout_s}s) ...")
                resp = requests.post(endpoint, data={"data": ql}, headers=HEADERS, timeout=timeout_s)
                elapsed = round(time.time() - t0, 2)
                if resp.status_code == 200:
                    data = resp.json()
                    n = len(data.get("elements", []))
                    print(f"[{label}] OK {n} elements in {elapsed}s from {endpoint}")
                    return data, {
                        "status": "ok",
                        "endpoint": endpoint,
                        "attempts": attempt,
                        "elapsed_s": elapsed,
                        "element_count": n,
                        "errors_before_success": errors,
                    }
                msg = f"{endpoint} attempt {attempt}: HTTP {resp.status_code} ({elapsed}s)"
                print(f"[{label}] Warning: {msg}")
                errors.append(msg)
            except Exception as exc:
                elapsed = round(time.time() - t0, 2)
                msg = f"{endpoint} attempt {attempt}: {type(exc).__name__}: {exc} ({elapsed}s)"
                print(f"[{label}] Warning: {msg}")
                errors.append(msg)
            time.sleep(2.5)
    raise RuntimeError(f"Overpass query '{label}' failed on all mirrors: {errors}")


def fetch_all_osm_layers() -> tuple[list[dict], list[dict], list[dict], dict]:
    status = {}

    # 1. Commercial / retail / market polygons & nodes
    commercial_ql = f"""
    [out:json][timeout:90];
    (
      way["landuse"="commercial"]({BBOX_STR});
      way["landuse"="retail"]({BBOX_STR});
      way["amenity"="marketplace"]({BBOX_STR});
      way["shop"="mall"]({BBOX_STR});
      way["shop"="department_store"]({BBOX_STR});
      way["building"="commercial"]({BBOX_STR});
      way["building"="retail"]({BBOX_STR});
      relation["landuse"="commercial"]({BBOX_STR});
      relation["landuse"="retail"]({BBOX_STR});
      relation["amenity"="marketplace"]({BBOX_STR});
      relation["shop"="mall"]({BBOX_STR});
      relation["shop"="department_store"]({BBOX_STR});
      relation["building"="commercial"]({BBOX_STR});
      relation["building"="retail"]({BBOX_STR});
      node["landuse"="commercial"]({BBOX_STR});
      node["landuse"="retail"]({BBOX_STR});
      node["amenity"="marketplace"]({BBOX_STR});
      node["shop"="mall"]({BBOX_STR});
      node["shop"="department_store"]({BBOX_STR});
      node["building"="commercial"]({BBOX_STR});
      node["building"="retail"]({BBOX_STR});
    );
    out geom;
    """
    comm_data, status["commercial"] = overpass_query(commercial_ql, "commercial", max_retries=2, timeout_s=120)

    # 2. Road network ways
    roads_ql = f"""
    [out:json][timeout:90];
    (
      way["highway"~"{ROAD_HIGHWAY_REGEX}"]({BBOX_STR});
    );
    out geom;
    """
    roads_data, status["roads"] = overpass_query(roads_ql, "roads", max_retries=2, timeout_s=120)

    # 3. Sanitation / civic check
    civic_ql = f"""
    [out:json][timeout:60];
    (
      node["amenity"="toilets"]({BBOX_STR});
      way["amenity"="toilets"]({BBOX_STR});
      node["sanitation"]({BBOX_STR});
      way["sanitation"]({BBOX_STR});
      node["amenity"="drinking_water"]({BBOX_STR});
      way["amenity"="drinking_water"]({BBOX_STR});
    );
    out center tags;
    """
    civic_data, status["sanitation_civic"] = overpass_query(civic_ql, "sanitation_civic", max_retries=2, timeout_s=90)

    return (
        comm_data.get("elements", []),
        roads_data.get("elements", []),
        civic_data.get("elements", []),
        status,
    )


# ---------------------------------------------------------------------------
# Feature extraction
# ---------------------------------------------------------------------------

def classify_commercial_tag(tags: dict) -> tuple[str, str]:
    for key, val in [
        ("landuse", "commercial"),
        ("landuse", "retail"),
        ("amenity", "marketplace"),
        ("shop", "mall"),
        ("shop", "department_store"),
        ("building", "commercial"),
        ("building", "retail"),
    ]:
        if tags.get(key) == val:
            return key, val
    return "unknown", "unknown"


def _close_ring(coords: list[list[float]]) -> list[list[float]]:
    if len(coords) >= 3 and coords[0] != coords[-1]:
        return coords + [coords[0]]
    return coords


def build_commercial_features(elements: list[dict]) -> tuple[list[dict], list[dict], list[dict]]:
    """Convert Overpass elements to GeoJSON features + planar polygon/node lists."""
    features = []
    polys = []
    nodes = []

    for el in elements:
        el_type = el.get("type")
        tags = el.get("tags", {})
        if not tags:
            continue
        tag_key, tag_val = classify_commercial_tag(tags)
        name = tags.get("name") or tags.get("name:en") or ""
        osm_id = el.get("id")

        if el_type == "way":
            geom_pts = el.get("geometry", [])
            if len(geom_pts) < 3:
                continue
            coords = [[pt["lon"], pt["lat"]] for pt in geom_pts]
            is_closed = len(coords) >= 4 and coords[0] == coords[-1]
            if not is_closed:
                # Some landuse/marketplace ways are unclosed in OSM; close only if close enough or record as point
                x0, y0 = to_xy(coords[0][0], coords[0][1])
                x1, y1 = to_xy(coords[-1][0], coords[-1][1])
                if math.hypot(x1 - x0, y1 - y0) <= 50.0:
                    coords = _close_ring(coords)
                    is_closed = True
            if is_closed:
                ring_xy = [to_xy(c[0], c[1]) for c in coords]
                area = ring_area_m2(ring_xy)
                if area < 1.0:
                    continue
                bbox = bbox_of_xy(ring_xy)
                cx = sum(p[0] for p in ring_xy[:-1]) / (len(ring_xy) - 1)
                cy = sum(p[1] for p in ring_xy[:-1]) / (len(ring_xy) - 1)
                props = {
                    "osm_type": "way",
                    "osm_id": osm_id,
                    "name": name,
                    "category_key": tag_key,
                    "category": tag_val,
                    "landuse": tags.get("landuse", ""),
                    "amenity": tags.get("amenity", ""),
                    "shop": tags.get("shop", ""),
                    "building": tags.get("building", ""),
                    "geom_kind": "polygon",
                    "area_m2": round(area, 1),
                }
                features.append({
                    "type": "Feature",
                    "properties": props,
                    "geometry": {"type": "Polygon", "coordinates": [coords]},
                })
                polys.append({
                    "osm_id": osm_id,
                    "osm_type": "way",
                    "name": name or tag_val,
                    "category": tag_val,
                    "category_key": tag_key,
                    "area_m2": area,
                    "rings": [ring_xy],
                    "bbox": bbox,
                    "centroid_xy": (cx, cy),
                })
            else:
                # Fallback to line centroid node
                lats = [c[1] for c in coords]
                lons = [c[0] for c in coords]
                lat_c, lon_c = sum(lats) / len(lats), sum(lons) / len(lons)
                xy = to_xy(lon_c, lat_c)
                props = {
                    "osm_type": "way_centroid",
                    "osm_id": osm_id,
                    "name": name,
                    "category_key": tag_key,
                    "category": tag_val,
                    "landuse": tags.get("landuse", ""),
                    "amenity": tags.get("amenity", ""),
                    "shop": tags.get("shop", ""),
                    "building": tags.get("building", ""),
                    "geom_kind": "point",
                    "area_m2": None,
                }
                features.append({
                    "type": "Feature",
                    "properties": props,
                    "geometry": {"type": "Point", "coordinates": [round(lon_c, 6), round(lat_c, 6)]},
                })
                nodes.append({
                    "osm_id": osm_id,
                    "name": name or tag_val,
                    "category": tag_val,
                    "xy": xy,
                    "lat": lat_c,
                    "lon": lon_c,
                })

        elif el_type == "relation":
            members = el.get("members", [])
            outer_ways = []
            for m in members:
                if m.get("type") == "way" and m.get("role", "outer") in ("outer", ""):
                    g = m.get("geometry", [])
                    if len(g) >= 2:
                        outer_ways.append([[pt["lon"], pt["lat"]] for pt in g])
            # Stitch simple closed outer rings
            for ow in outer_ways:
                if len(ow) >= 4 and ow[0] == ow[-1]:
                    ring_xy = [to_xy(c[0], c[1]) for c in ow]
                    area = ring_area_m2(ring_xy)
                    if area < 1.0:
                        continue
                    bbox = bbox_of_xy(ring_xy)
                    cx = sum(p[0] for p in ring_xy[:-1]) / (len(ring_xy) - 1)
                    cy = sum(p[1] for p in ring_xy[:-1]) / (len(ring_xy) - 1)
                    props = {
                        "osm_type": "relation",
                        "osm_id": osm_id,
                        "name": name,
                        "category_key": tag_key,
                        "category": tag_val,
                        "landuse": tags.get("landuse", ""),
                        "amenity": tags.get("amenity", ""),
                        "shop": tags.get("shop", ""),
                        "building": tags.get("building", ""),
                        "geom_kind": "polygon",
                        "area_m2": round(area, 1),
                    }
                    features.append({
                        "type": "Feature",
                        "properties": props,
                        "geometry": {"type": "Polygon", "coordinates": [ow]},
                    })
                    polys.append({
                        "osm_id": osm_id,
                        "osm_type": "relation",
                        "name": name or tag_val,
                        "category": tag_val,
                        "category_key": tag_key,
                        "area_m2": area,
                        "rings": [ring_xy],
                        "bbox": bbox,
                        "centroid_xy": (cx, cy),
                    })

        elif el_type == "node":
            lat, lon = el.get("lat"), el.get("lon")
            if lat is None or lon is None:
                continue
            xy = to_xy(lon, lat)
            props = {
                "osm_type": "node",
                "osm_id": osm_id,
                "name": name,
                "category_key": tag_key,
                "category": tag_val,
                "landuse": tags.get("landuse", ""),
                "amenity": tags.get("amenity", ""),
                "shop": tags.get("shop", ""),
                "building": tags.get("building", ""),
                "geom_kind": "point",
                "area_m2": None,
            }
            features.append({
                "type": "Feature",
                "properties": props,
                "geometry": {"type": "Point", "coordinates": [round(lon, 6), round(lat, 6)]},
            })
            nodes.append({
                "osm_id": osm_id,
                "name": name or tag_val,
                "category": tag_val,
                "xy": xy,
                "lat": lat,
                "lon": lon,
            })

    return features, polys, nodes


def build_road_segments(elements: list[dict]) -> tuple[list[tuple[float, float, float, float, str, float]], Counter]:
    """Return list of road segments (x1, y1, x2, y2, highway, length_m) and way counts by class."""
    segments = []
    way_counts = Counter()
    for el in elements:
        if el.get("type") != "way":
            continue
        tags = el.get("tags", {})
        hw = tags.get("highway", "")
        if hw not in ALLOWED_HIGHWAYS:
            continue
        geom_pts = el.get("geometry", [])
        if len(geom_pts) < 2:
            continue
        way_counts[hw] += 1
        pts_xy = [to_xy(pt["lon"], pt["lat"]) for pt in geom_pts]
        for i in range(len(pts_xy) - 1):
            x1, y1 = pts_xy[i]
            x2, y2 = pts_xy[i + 1]
            seg_len = math.hypot(x2 - x1, y2 - y1)
            if seg_len >= 0.5:
                segments.append((x1, y1, x2, y2, hw, seg_len))
    return segments, way_counts


def build_sanitation_civic(elements: list[dict]) -> dict[str, list[dict]]:
    buckets: dict[str, list[dict]] = {
        "toilets": [],
        "sanitation_tagged": [],
        "drinking_water": [],
    }
    for el in elements:
        tags = el.get("tags", {})
        lat = el.get("lat") if "lat" in el else (el.get("center") or {}).get("lat")
        lon = el.get("lon") if "lon" in el else (el.get("center") or {}).get("lon")
        if lat is None or lon is None:
            continue
        entry = {
            "osm_id": el.get("id"),
            "osm_type": el.get("type"),
            "name": tags.get("name") or tags.get("name:en") or "",
            "lat": lat,
            "lon": lon,
            "xy": to_xy(lon, lat),
            "tags": {k: tags[k] for k in ("amenity", "sanitation", "drinking_water", "fee", "access") if k in tags},
        }
        if tags.get("amenity") == "toilets":
            buckets["toilets"].append(entry)
        if "sanitation" in tags:
            buckets["sanitation_tagged"].append(entry)
        if tags.get("amenity") == "drinking_water":
            buckets["drinking_water"].append(entry)
    return buckets


# ---------------------------------------------------------------------------
# Per-patch metric computation
# ---------------------------------------------------------------------------

def compute_road_regularity_for_point(
    cx: float,
    cy: float,
    segments: list[tuple[float, float, float, float, str, float]],
    radius_m: float = BUFFER_RADIUS_M,
) -> dict:
    bin_lengths = np.zeros(ENTROPY_BINS, dtype=float)
    bin_width = 90.0 / ENTROPY_BINS
    clipped_lengths = []
    unclipped_lengths = []
    class_lengths = Counter()
    class_counts = Counter()

    r_pad = radius_m
    for x1, y1, x2, y2, hw, orig_len in segments:
        # Fast bbox rejection
        if max(x1, x2) < cx - r_pad or min(x1, x2) > cx + r_pad:
            continue
        if max(y1, y2) < cy - r_pad or min(y1, y2) > cy + r_pad:
            continue
        clipped = clip_segment_to_circle(x1, y1, x2, y2, cx, cy, radius_m)
        if clipped is None:
            continue
        ax, ay, bx, by = clipped
        dx, dy = bx - ax, by - ay
        seg_len = math.hypot(dx, dy)
        if seg_len < 0.5:
            continue

        clipped_lengths.append(seg_len)
        unclipped_lengths.append(orig_len)
        class_lengths[hw] += seg_len
        class_counts[hw] += 1

        # Bearing in degrees mod 90 (undirected road axis: orthogonal streets share same bin)
        # atan2(dx, dy) gives clockwise from North
        bearing = math.degrees(math.atan2(dx, dy)) % 180.0
        bearing_mod90 = bearing % 90.0
        bin_idx = min(ENTROPY_BINS - 1, int(bearing_mod90 / bin_width))
        bin_lengths[bin_idx] += seg_len

    total_len = float(sum(clipped_lengths))
    seg_count = len(clipped_lengths)
    area_km2 = math.pi * (radius_m / 1000.0) ** 2

    if total_len > 0.0 and seg_count > 0:
        probs = bin_lengths / total_len
        nz = probs[probs > 0]
        entropy_nats = float(-np.sum(nz * np.log(nz)))
        entropy_bits = float(-np.sum(nz * np.log2(nz)))
        max_nats = math.log(ENTROPY_BINS)
        entropy_norm = entropy_nats / max_nats
        dom_idx = int(np.argmax(bin_lengths))
        dominant_bearing_deg = round((dom_idx + 0.5) * bin_width, 1)
        dominant_bearing_share = round(float(bin_lengths[dom_idx] / total_len), 4)
        mean_seg_len = float(total_len / seg_count)
        mean_unclipped = float(sum(unclipped_lengths) / seg_count)
    else:
        entropy_nats = None
        entropy_bits = None
        entropy_norm = None
        dominant_bearing_deg = None
        dominant_bearing_share = None
        mean_seg_len = None
        mean_unclipped = None

    if entropy_norm is None:
        reg_class = "no_roads"
    elif entropy_norm < 0.65:
        reg_class = "planned_grid"
    elif entropy_norm < 0.80:
        reg_class = "semi_regular"
    else:
        reg_class = "organic_irregular"

    return {
        "buffer_radius_m": radius_m,
        "segment_count": seg_count,
        "total_road_length_m": round(total_len, 1),
        "mean_segment_length_m": round(mean_seg_len, 1) if mean_seg_len is not None else None,
        "mean_unclipped_segment_length_m": round(mean_unclipped, 1) if mean_unclipped is not None else None,
        "road_density_km_per_km2": round((total_len / 1000.0) / area_km2, 2),
        "orientation_entropy_nats": round(entropy_nats, 4) if entropy_nats is not None else None,
        "orientation_entropy_bits": round(entropy_bits, 4) if entropy_bits is not None else None,
        "orientation_entropy_norm": round(entropy_norm, 4) if entropy_norm is not None else None,
        "dominant_bearing_mod90_deg": dominant_bearing_deg,
        "dominant_bearing_share": dominant_bearing_share,
        "regularity_class": reg_class,
        "road_class_counts": dict(sorted(class_counts.items())),
        "road_class_length_m": {k: round(v, 1) for k, v in sorted(class_lengths.items())},
    }


def classify_commercial_edge_risk(
    nearest_poly_dist_m: float | None,
    poly_count_overlap: int,
    poly_count_50m: int,
    poly_count_250m: int,
    overlap_area_m2: float,
) -> str:
    if (
        poly_count_overlap > 0
        or (nearest_poly_dist_m is not None and nearest_poly_dist_m == 0.0)
        or overlap_area_m2 >= 2500.0
        or poly_count_50m >= 5
    ):
        return "high_commercial_overlap"
    if (
        (nearest_poly_dist_m is not None and nearest_poly_dist_m <= 150.0)
        or poly_count_250m >= 3
    ):
        return "mixed_commercial_edge"
    return "residential_candidate"


def nearest_and_count(px: float, py: float, items: list[dict], radius_m: float = 500.0) -> tuple[float | None, int]:
    best = float("inf")
    count = 0
    for it in items:
        ix, iy = it["xy"]
        d = math.hypot(px - ix, py - iy)
        if d < best:
            best = d
        if d <= radius_m:
            count += 1
    return (round(best, 1) if best < float("inf") else None), count


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------

def main():
    patches_path = OUTPUT_DIR / "informal_neighbourhoods_v3.geojson"
    if not patches_path.exists():
        raise FileNotFoundError(f"Missing input patches file: {patches_path}")

    patches_gj = json.loads(patches_path.read_text(encoding="utf-8"))
    patches = patches_gj.get("features", [])
    print(f"Loaded {len(patches)} patches from {patches_path}")

    # 1. Query Overpass API
    comm_els, road_els, civic_els, api_status = fetch_all_osm_layers()

    # 2. Build geometries
    comm_features, comm_polys, comm_nodes = build_commercial_features(comm_els)
    road_segments, road_way_counts = build_road_segments(road_els)
    civic_buckets = build_sanitation_civic(civic_els)

    comm_poly_cat_counts = Counter(p["category"] for p in comm_polys)
    comm_node_cat_counts = Counter(n["category"] for n in comm_nodes)
    total_road_len_km = sum(s[5] for s in road_segments) / 1000.0

    print(
        f"Commercial: {len(comm_polys)} polygons {dict(comm_poly_cat_counts)}, "
        f"{len(comm_nodes)} point markers {dict(comm_node_cat_counts)}"
    )
    print(
        f"Roads: {sum(road_way_counts.values())} ways, {len(road_segments)} segments, "
        f"{total_road_len_km:.2f} km total"
    )
    print(
        f"Sanitation/Civic: toilets={len(civic_buckets['toilets'])}, "
        f"sanitation_tag={len(civic_buckets['sanitation_tagged'])}, "
        f"drinking_water={len(civic_buckets['drinking_water'])}"
    )

    # 3. Save outputs/osm_commercial_polygons.geojson
    comm_geojson = {
        "type": "FeatureCollection",
        "metadata": {
            "source": "OpenStreetMap Overpass API",
            "generated_at_utc": datetime.now(timezone.utc).isoformat(),
            "aoi_bbox_wgs84": AOI_BBOX_WGS84,
            "query_bbox_overpass": BBOX_STR,
            "polygon_count": len(comm_polys),
            "node_count": len(comm_nodes),
            "polygon_category_counts": dict(sorted(comm_poly_cat_counts.items())),
            "node_category_counts": dict(sorted(comm_node_cat_counts.items())),
            "api_status": api_status["commercial"],
        },
        "features": comm_features,
    }
    comm_out = OUTPUT_DIR / "osm_commercial_polygons.geojson"
    comm_out.write_text(json.dumps(comm_geojson, indent=2), encoding="utf-8")
    print(f"Saved {comm_out} ({len(comm_features)} features)")

    # 4. Per-patch enrichment
    patch_results = []
    risk_counts = Counter()
    reg_counts = Counter()

    for feat in patches:
        props = feat.get("properties", {})
        patch_id = props.get("patch_id")
        c_lat = props.get("centroid_lat")
        c_lon = props.get("centroid_lon")
        cx, cy = to_xy(c_lon, c_lat)

        poly_rings_list = geom_to_polys_xy(feat.get("geometry", {}))
        p_polys = [{"rings": r, "bbox": bbox_of_xy(r[0])} for r in poly_rings_list]

        # Commercial polygon distances & counts
        nearest_poly_dist = float("inf")
        nearest_poly_name = None
        nearest_poly_cat = None
        poly_overlap = 0
        poly_50m = 0
        poly_100m = 0
        poly_250m = 0
        overlap_area_m2 = 0.0
        overlapping_names = []

        for cp in comm_polys:
            # Fast bbox lower bound check
            lb_min = min(bbox_min_dist(pp["bbox"], cp["bbox"]) for pp in p_polys)
            if lb_min > 250.0 and lb_min >= nearest_poly_dist:
                continue
            d = poly_distance_to_multipoly(p_polys, cp)
            if d < nearest_poly_dist:
                nearest_poly_dist = d
                nearest_poly_name = cp["name"]
                nearest_poly_cat = cp["category"]
            if d == 0.0:
                poly_overlap += 1
                if cp["name"] and cp["name"] not in overlapping_names:
                    overlapping_names.append(cp["name"])
                overlap_area_m2 += estimate_overlap_area_m2(p_polys, cp)
            if d <= 50.0:
                poly_50m += 1
            if d <= 100.0:
                poly_100m += 1
            if d <= 250.0:
                poly_250m += 1

        nearest_poly_dist_out = round(nearest_poly_dist, 1) if nearest_poly_dist < float("inf") else None

        # Commercial node markers distance & count (for comparison)
        nearest_node_dist, node_250m = nearest_and_count(cx, cy, comm_nodes, radius_m=250.0)

        risk_flag = classify_commercial_edge_risk(
            nearest_poly_dist_m=nearest_poly_dist_out,
            poly_count_overlap=poly_overlap,
            poly_count_50m=poly_50m,
            poly_count_250m=poly_250m,
            overlap_area_m2=overlap_area_m2,
        )
        risk_counts[risk_flag] += 1

        # Road regularity within 250 m of centroid
        road_metrics = compute_road_regularity_for_point(cx, cy, road_segments, radius_m=BUFFER_RADIUS_M)
        reg_counts[road_metrics["regularity_class"]] += 1

        # Sanitation / civic check (within 500 m of centroid)
        nearest_toilet_m, toilet_500m = nearest_and_count(cx, cy, civic_buckets["toilets"], radius_m=500.0)
        nearest_dw_m, dw_500m = nearest_and_count(cx, cy, civic_buckets["drinking_water"], radius_m=500.0)
        nearest_san_m, san_500m = nearest_and_count(cx, cy, civic_buckets["sanitation_tagged"], radius_m=500.0)

        patch_results.append({
            "patch_id": patch_id,
            "nearest_locality": props.get("nearest_locality"),
            "priority_tier": props.get("priority_tier"),
            "priority_score": props.get("priority_score"),
            "area_ha": props.get("area_ha"),
            "centroid_lat": c_lat,
            "centroid_lon": c_lon,
            "commercial_context": {
                "prev_commercial_features_250m": props.get("commercial_features_250m"),
                "prev_landuse_check": props.get("landuse_check"),
                "polygon_count_overlap": poly_overlap,
                "polygon_count_50m": poly_50m,
                "polygon_count_100m": poly_100m,
                "polygon_count_250m": poly_250m,
                "node_count_250m_centroid": node_250m,
                "nearest_commercial_poly_dist_m": nearest_poly_dist_out,
                "nearest_commercial_poly_name": nearest_poly_name,
                "nearest_commercial_poly_type": nearest_poly_cat,
                "nearest_commercial_node_dist_m": nearest_node_dist,
                "approx_overlap_area_m2": round(overlap_area_m2, 1),
                "overlapping_commercial_names": overlapping_names[:10],
                "commercial_edge_risk": risk_flag,
            },
            "road_regularity": road_metrics,
            "sanitation_civic_500m": {
                "toilets_count_500m": toilet_500m,
                "nearest_toilet_m": nearest_toilet_m,
                "drinking_water_count_500m": dw_500m,
                "nearest_drinking_water_m": nearest_dw_m,
                "sanitation_tag_count_500m": san_500m,
                "nearest_sanitation_tag_m": nearest_san_m,
            },
        })

    # Summary stats
    entropies = [r["road_regularity"]["orientation_entropy_norm"] for r in patch_results if r["road_regularity"]["orientation_entropy_norm"] is not None]
    road_lens = [r["road_regularity"]["total_road_length_m"] for r in patch_results]
    seg_counts = [r["road_regularity"]["segment_count"] for r in patch_results]

    output_json = {
        "metadata": {
            "source": "OpenStreetMap Overpass API",
            "generated_at_utc": datetime.now(timezone.utc).isoformat(),
            "aoi_bbox_wgs84": AOI_BBOX_WGS84,
            "query_bbox_overpass": BBOX_STR,
            "patch_count": len(patch_results),
            "buffer_radius_m": BUFFER_RADIUS_M,
            "projection": "local equirectangular centered on AOI",
            "orientation_entropy_method": {
                "domain_deg": "0-90 (undirected bearing mod 90 deg)",
                "bins": ENTROPY_BINS,
                "bin_width_deg": round(90.0 / ENTROPY_BINS, 2),
                "weighting": "clipped segment length (m) inside 250 m circle",
                "interpretation": "Lower normalized entropy (<0.65) indicates grid-aligned planned blocks; higher (>=0.80) indicates organic/irregular lanes.",
            },
            "commercial_edge_risk_rules": {
                "high_commercial_overlap": "direct overlap with any commercial/retail/market polygon (dist == 0 m), OR approx overlap area >= 2500 m2, OR >= 5 polygons within 50 m",
                "mixed_commercial_edge": "not high_commercial_overlap, AND (nearest polygon <= 150 m OR >= 3 polygons within 250 m)",
                "residential_candidate": "otherwise",
            },
            "api_status": api_status,
        },
        "aoi_summary": {
            "commercial_polygons_total": len(comm_polys),
            "commercial_nodes_total": len(comm_nodes),
            "commercial_polygon_categories": dict(sorted(comm_poly_cat_counts.items())),
            "commercial_node_categories": dict(sorted(comm_node_cat_counts.items())),
            "road_ways_total": int(sum(road_way_counts.values())),
            "road_segments_total": len(road_segments),
            "road_total_length_km": round(total_road_len_km, 2),
            "road_way_class_counts": dict(sorted(road_way_counts.items())),
            "sanitation_civic_counts": {
                "amenity_toilets": len(civic_buckets["toilets"]),
                "sanitation_tagged": len(civic_buckets["sanitation_tagged"]),
                "amenity_drinking_water": len(civic_buckets["drinking_water"]),
            },
            "commercial_edge_risk_counts": dict(sorted(risk_counts.items())),
            "road_regularity_class_counts": dict(sorted(reg_counts.items())),
            "road_entropy_norm_stats": {
                "min": round(min(entropies), 4) if entropies else None,
                "median": round(float(np.median(entropies)), 4) if entropies else None,
                "mean": round(float(np.mean(entropies)), 4) if entropies else None,
                "max": round(max(entropies), 4) if entropies else None,
            },
            "patch_250m_road_length_m_stats": {
                "min": round(min(road_lens), 1) if road_lens else None,
                "median": round(float(np.median(road_lens)), 1) if road_lens else None,
                "max": round(max(road_lens), 1) if road_lens else None,
            },
            "patch_250m_segment_count_stats": {
                "min": min(seg_counts) if seg_counts else None,
                "median": round(float(np.median(seg_counts)), 1) if seg_counts else None,
                "max": max(seg_counts) if seg_counts else None,
            },
            "patches_with_toilet_500m": sum(1 for r in patch_results if r["sanitation_civic_500m"]["toilets_count_500m"] > 0),
            "patches_with_drinking_water_500m": sum(1 for r in patch_results if r["sanitation_civic_500m"]["drinking_water_count_500m"] > 0),
            "patches_with_sanitation_tag_500m": sum(1 for r in patch_results if r["sanitation_civic_500m"]["sanitation_tag_count_500m"] > 0),
        },
        "patches": patch_results,
    }

    road_out = OUTPUT_DIR / "osm_road_regularity.json"
    road_out.write_text(json.dumps(output_json, indent=2), encoding="utf-8")
    print(f"Saved {road_out} ({len(patch_results)} patches)")

    # 5. Copy both to web/public/outputs/
    WEB_OUT_DIR.mkdir(parents=True, exist_ok=True)
    for src in (comm_out, road_out):
        dst = WEB_OUT_DIR / src.name
        shutil.copy2(src, dst)
        print(f"Copied {src.name} -> {dst}")

    # 6. Print concise summary
    print("\n=== SUMMARY ===")
    print("Commercial risk counts:", dict(sorted(risk_counts.items())))
    print("Road regularity counts:", dict(sorted(reg_counts.items())))
    print("Normalized entropy stats:", output_json["aoi_summary"]["road_entropy_norm_stats"])
    print("Sanitation/civic totals:", output_json["aoi_summary"]["sanitation_civic_counts"])

    print("\nTop 5 highest-entropy (most organic/irregular) patches:")
    by_ent_desc = sorted(
        [r for r in patch_results if r["road_regularity"]["orientation_entropy_norm"] is not None],
        key=lambda r: r["road_regularity"]["orientation_entropy_norm"],
        reverse=True,
    )
    for r in by_ent_desc[:5]:
        rr = r["road_regularity"]
        cc = r["commercial_context"]
        print(
            f"  {r['patch_id']} ({r['nearest_locality']}, {r['priority_tier']}): "
            f"H_norm={rr['orientation_entropy_norm']}, segs={rr['segment_count']}, "
            f"len={rr['total_road_length_m']}m, risk={cc['commercial_edge_risk']}, "
            f"comm_polys_250m={cc['polygon_count_250m']}, overlap={cc['polygon_count_overlap']}"
        )

    print("\nTop 5 lowest-entropy (most grid-aligned) patches:")
    for r in by_ent_desc[-5:]:
        rr = r["road_regularity"]
        cc = r["commercial_context"]
        print(
            f"  {r['patch_id']} ({r['nearest_locality']}, {r['priority_tier']}): "
            f"H_norm={rr['orientation_entropy_norm']}, segs={rr['segment_count']}, "
            f"len={rr['total_road_length_m']}m, risk={cc['commercial_edge_risk']}, "
            f"comm_polys_250m={cc['polygon_count_250m']}, overlap={cc['polygon_count_overlap']}"
        )

    print("\nCritical/High priority patches:")
    for r in patch_results:
        if r["priority_tier"] in ("Critical", "High"):
            rr = r["road_regularity"]
            cc = r["commercial_context"]
            sc = r["sanitation_civic_500m"]
            print(
                f"  {r['patch_id']} ({r['nearest_locality']}, {r['priority_tier']}, score={r['priority_score']}): "
                f"risk={cc['commercial_edge_risk']}, dist_poly={cc['nearest_commercial_poly_dist_m']}m, "
                f"overlap_polys={cc['polygon_count_overlap']} (~{cc['approx_overlap_area_m2']}m2), "
                f"H_norm={rr['orientation_entropy_norm']} ({rr['regularity_class']}), "
                f"toilets_500m={sc['toilets_count_500m']}, dw_500m={sc['drinking_water_count_500m']}"
            )


if __name__ == "__main__":
    main()
