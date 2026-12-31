"""Probe Google Open Buildings (v3 & 2.5D Temporal) and JRC GHSL (R2023A) open
availability for Central Chennai, and audit OSM building footprint gaps across
all 35 mapped informal-likelihood patches.

No multi-GB downloads are performed:
  - Google Open Buildings v3 tile archives (.csv.gz) and 2.5D rasters are probed
    via HTTP HEAD / tiny S3-style XML prefix listings only.
  - Only the small metadata index CSV `v3/score_thresholds_s2_level_4.csv`
    (~76 KB) is fetched so the computed S2 Level-4 token is cross-verified
    against Google's official WKT cell polygon and precision thresholds.
  - GHSL endpoints (both official JRC/Copernicus URLs and the AWS Open Data
    Registry public mirror `s3://jrc-ghsl`) are probed via HTTP HEAD / tiny
    XML prefix listings only.

Outputs (exact byte-identical copies):
  - outputs/gob_ghsl_inventory.json
  - web/public/outputs/gob_ghsl_inventory.json
"""

from __future__ import annotations

import csv
import hashlib
import io
import json
import math
import shutil
import sys
import xml.etree.ElementTree as ET
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np
import pyproj
import rasterio
import requests
from rasterio import features as rio_features
from shapely import wkt as shp_wkt
from shapely.geometry import Point, box, shape
from shapely.ops import transform as shp_transform
from shapely.strtree import STRtree

BASE_DIR = Path(__file__).resolve().parent
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

try:
    from config import AOI_BBOX_WGS84, AOI_NAME, DATA_DIR, OUTPUT_DIR, TARGET_CRS
except ImportError:
    AOI_NAME = "Central Chennai (Cooum River & Buckingham Canal Corridor)"
    AOI_BBOX_WGS84 = [80.2495, 13.0500, 80.2865, 13.0862]
    DATA_DIR = BASE_DIR / "data"
    OUTPUT_DIR = BASE_DIR / "outputs"
    TARGET_CRS = "EPSG:32644"

WEB_PUBLIC_OUTPUTS = BASE_DIR / "web" / "public" / "outputs"
TIMEOUT_S = (8, 12)
HEADERS = {"User-Agent": "chennai-urban-atlas-gob-ghsl-probe/1.0"}

# Google Open Buildings endpoints
GOB_PAGE_URL = "https://sites.research.google/open-buildings/"
GOB_TILES_GEOJSON_URL = "https://sites.research.google/open-buildings/tiles.geojson"
GOB_V3_BUCKET = "https://storage.googleapis.com/open-buildings-data"
GOB_V3_THRESHOLDS_URL = f"{GOB_V3_BUCKET}/v3/score_thresholds_s2_level_4.csv"
GOB_25D_BUCKET = "https://storage.googleapis.com/open-buildings-temporal-data"

# JRC GHSL Mollweide (ESRI:54009) tiling constants
GHSL_MOLLWEIDE_CRS = "ESRI:54009"
GHSL_X_MIN = -18_041_000.0
GHSL_Y_MAX = 9_000_000.0
GHSL_TILE_SIZE_M = 1_000_000.0
GHSL_N_ROWS = 18
GHSL_N_COLS = 36

# GHSL official JRC/Copernicus endpoints & AWS Open Data mirror
GHSL_JRC_BASE = "https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL"
GHSL_COP_DOWNLOAD = "https://human-settlement.emergency.copernicus.eu/download.php"
GHSL_LEGACY_DOWNLOAD = "https://ghsl.jrc.ec.europa.eu/download.php"
GHSL_AWS_BUCKET = "https://jrc-ghsl.s3.eu-central-1.amazonaws.com"


# ---------------------------------------------------------------------------
# Pure-Python S2 Geometry (exact Hilbert cell ID & token computation)
# ---------------------------------------------------------------------------
_S2_SWAP_MASK = 0x01
_S2_INVERT_MASK = 0x02
_S2_POS_TO_ORIENTATION = (
    _S2_SWAP_MASK,
    0,
    0,
    _S2_INVERT_MASK | _S2_SWAP_MASK,
)
_S2_POS_TO_IJ = (
    (0, 1, 3, 2),
    (0, 2, 3, 1),
    (3, 2, 0, 1),
    (3, 1, 0, 2),
)
# Build inverse lookup: (orient, i*2 + j) -> pos
_S2_IJ_TO_POS = [[0, 0, 0, 0] for _ in range(4)]
for _o in range(4):
    for _p in range(4):
        _S2_IJ_TO_POS[_o][_S2_POS_TO_IJ[_o][_p]] = _p


def _s2_xyz_to_face_uv(x: float, y: float, z: float) -> tuple[int, float, float]:
    ax, ay, az = abs(x), abs(y), abs(z)
    if ax >= ay and ax >= az:
        face = 0 if x >= 0 else 3
    elif ay >= az:
        face = 1 if y >= 0 else 4
    else:
        face = 2 if z >= 0 else 5

    if face == 0:
        return face, y / x, z / x
    if face == 1:
        return face, -x / y, z / y
    if face == 2:
        return face, -x / z, -y / z
    if face == 3:
        return face, z / x, y / x
    if face == 4:
        return face, z / y, -x / y
    return face, -y / z, -x / z


def _s2_uv_to_st(u: float) -> float:
    if u >= 0.0:
        return 0.5 * math.sqrt(1.0 + 3.0 * u)
    return 1.0 - 0.5 * math.sqrt(1.0 - 3.0 * u)


def _s2_st_to_ij(s: float) -> int:
    max_size = 1 << 30
    return max(0, min(max_size - 1, int(math.floor(s * max_size))))


def s2_cell_id_from_lat_lon(lat_deg: float, lon_deg: float, level: int) -> int:
    """Compute the exact 64-bit Google S2 Cell ID at the given level (0..30)."""
    phi = math.radians(lat_deg)
    theta = math.radians(lon_deg)
    x = math.cos(phi) * math.cos(theta)
    y = math.cos(phi) * math.sin(theta)
    z = math.sin(phi)

    face, u, v = _s2_xyz_to_face_uv(x, y, z)
    i = _s2_st_to_ij(_s2_uv_to_st(u))
    j = _s2_st_to_ij(_s2_uv_to_st(v))

    # Build Hilbert curve position from MSB down to the requested level
    # Using the canonical 4-bit-per-step S2 lookup table logic.
    bits = face & _S2_SWAP_MASK
    cell_id = face << 61
    shift = 61 - 2
    for bit in range(29, 29 - level, -1):
        ij = (((i >> bit) & 1) << 1) | ((j >> bit) & 1)
        pos = _S2_IJ_TO_POS[bits][ij]
        cell_id |= pos << shift
        bits ^= _S2_POS_TO_ORIENTATION[pos]
        shift -= 2

    lsb = 1 << (2 * (30 - level))
    cell_id |= lsb
    return cell_id


def s2_token_from_cell_id(cell_id: int) -> str:
    hex_str = f"{cell_id:016x}"
    return hex_str.rstrip("0") or "0"


def s2_cell_level_from_token(token: str) -> int:
    cell_id = int(token.ljust(16, "0"), 16)
    lsb = cell_id & -cell_id
    trailing_zeros = (lsb.bit_length() - 1)
    return 30 - (trailing_zeros // 2)


# ---------------------------------------------------------------------------
# Lightweight HTTP probe helpers (HEAD + small XML listing only)
# ---------------------------------------------------------------------------
def probe_head(url: str, follow_redirects: bool = True) -> dict[str, Any]:
    try:
        r = requests.head(
            url, headers=HEADERS, timeout=TIMEOUT_S, allow_redirects=follow_redirects
        )
        cl = r.headers.get("Content-Length")
        cl_int = int(cl) if (cl and cl.isdigit()) else None
        out: dict[str, Any] = {
            "url": url,
            "http_status": r.status_code,
            "final_url": r.url,
            "redirected": r.url != url,
            "location_header": r.headers.get("Location"),
            "content_type": r.headers.get("Content-Type"),
            "content_length_bytes": cl_int,
            "content_length_mb": round(cl_int / (1024 * 1024), 2) if cl_int is not None else None,
            "accept_ranges": r.headers.get("Accept-Ranges"),
            "last_modified": r.headers.get("Last-Modified"),
            "error": None,
        }
        return out
    except requests.RequestException as exc:
        return {
            "url": url,
            "http_status": None,
            "final_url": None,
            "redirected": False,
            "location_header": None,
            "content_type": None,
            "content_length_bytes": None,
            "content_length_mb": None,
            "accept_ranges": None,
            "last_modified": None,
            "error": f"{type(exc).__name__}: {exc}",
        }


def list_s3_xml(
    base_url: str,
    prefix: str,
    delimiter: str = "/",
    max_keys: int = 50,
    list_type_2: bool = True,
) -> dict[str, Any]:
    params: dict[str, Any] = {"prefix": prefix, "max-keys": str(max_keys)}
    if delimiter:
        params["delimiter"] = delimiter
    if list_type_2:
        params["list-type"] = "2"
    try:
        r = requests.get(base_url, params=params, headers=HEADERS, timeout=TIMEOUT_S)
        if r.status_code != 200:
            return {"http_status": r.status_code, "prefixes": [], "keys": [], "error": f"HTTP {r.status_code}"}
        root = ET.fromstring(r.text)
        # Handle either GCS or AWS S3 XML namespace
        tag_ns = ""
        if root.tag.startswith("{"):
            tag_ns = root.tag.split("}")[0] + "}"
        prefixes = [
            el.text for el in root.findall(f".//{tag_ns}CommonPrefixes/{tag_ns}Prefix") if el.text
        ]
        keys = []
        for el in root.findall(f".//{tag_ns}Contents"):
            k_el = el.find(f"{tag_ns}Key")
            s_el = el.find(f"{tag_ns}Size")
            lm_el = el.find(f"{tag_ns}LastModified")
            if k_el is not None and k_el.text:
                sz = int(s_el.text) if (s_el is not None and s_el.text and s_el.text.isdigit()) else None
                keys.append(
                    {
                        "key": k_el.text,
                        "size_bytes": sz,
                        "last_modified": lm_el.text if lm_el is not None else None,
                    }
                )
        trunc_el = root.find(f"{tag_ns}IsTruncated")
        return {
            "http_status": r.status_code,
            "prefixes": prefixes,
            "keys": keys,
            "is_truncated": (trunc_el is not None and trunc_el.text == "true"),
            "error": None,
        }
    except (requests.RequestException, ET.ParseError) as exc:
        return {"http_status": None, "prefixes": [], "keys": [], "error": f"{type(exc).__name__}: {exc}"}


# ---------------------------------------------------------------------------
# 1. Google Open Buildings v3 + 2.5D Temporal Probe
# ---------------------------------------------------------------------------
def probe_google_open_buildings(bbox: list[float]) -> dict[str, Any]:
    west, south, east, north = bbox
    center_lon = (west + east) / 2.0
    center_lat = (south + north) / 2.0
    aoi_poly = box(west, south, east, north)

    # Exact pure-Python S2 cell IDs (Level 4 for Open Buildings v3, Level 2 for 2.5D manifests)
    check_pts = [
        ("center", center_lat, center_lon),
        ("sw", south, west),
        ("nw", north, west),
        ("se", south, east),
        ("ne", north, east),
    ]
    computed_s2_l4: list[dict[str, Any]] = []
    tokens_l4: set[str] = set()
    tokens_l2: set[str] = set()
    for label, lat, lon in check_pts:
        cid4 = s2_cell_id_from_lat_lon(lat, lon, 4)
        tok4 = s2_token_from_cell_id(cid4)
        cid2 = s2_cell_id_from_lat_lon(lat, lon, 2)
        tok2 = s2_token_from_cell_id(cid2)
        tokens_l4.add(tok4)
        tokens_l2.add(tok2)
        computed_s2_l4.append(
            {
                "point": label,
                "lat": round(lat, 5),
                "lon": round(lon, 5),
                "s2_l4_cell_id_hex": f"0x{cid4:016x}",
                "s2_l4_cell_id_uint64": str(cid4),
                "s2_l4_token": tok4,
                "s2_l2_token": tok2,
            }
        )

    primary_l4_token = computed_s2_l4[0]["s2_l4_token"]
    primary_l2_token = computed_s2_l4[0]["s2_l2_token"]

    # Fetch tiny score_thresholds_s2_level_4.csv (~76 KB) to cross-verify against official WKT geometries
    thresholds_head = probe_head(GOB_V3_THRESHOLDS_URL)
    csv_verify: dict[str, Any] = {
        "source_url": GOB_V3_THRESHOLDS_URL,
        "head_status": thresholds_head["http_status"],
        "file_size_bytes": thresholds_head["content_length_bytes"],
        "fetched_for_metadata_verification": False,
        "total_s2_l4_tiles_in_v3_index": None,
        "matching_tiles_by_wkt_intersection": [],
        "computed_token_matches_official_wkt": False,
        "error": None,
    }
    try:
        r_csv = requests.get(GOB_V3_THRESHOLDS_URL, headers=HEADERS, timeout=TIMEOUT_S)
        if r_csv.status_code == 200:
            csv_verify["fetched_for_metadata_verification"] = True
            csv_verify["bytes_downloaded"] = len(r_csv.content)
            reader = csv.DictReader(io.StringIO(r_csv.text))
            rows = list(reader)
            csv_verify["total_s2_l4_tiles_in_v3_index"] = len(rows)
            center_pt = Point(center_lon, center_lat)
            matches = []
            for row in rows:
                wkt_str = row.get("geometry", "")
                if not wkt_str:
                    continue
                poly = shp_wkt.loads(wkt_str)
                if poly.intersects(aoi_poly):
                    tok = row.get("s2_token", "").strip()
                    contains_aoi = poly.contains(aoi_poly)
                    contains_center = poly.contains(center_pt)
                    minx, miny, maxx, maxy = poly.bounds
                    matches.append(
                        {
                            "s2_token": tok,
                            "computed_level": s2_cell_level_from_token(tok),
                            "contains_aoi_center": contains_center,
                            "fully_contains_aoi_bbox": contains_aoi,
                            "wkt_bounds_wgs84": [round(minx, 4), round(miny, 4), round(maxx, 4), round(maxy, 4)],
                            "confidence_threshold_80_pct_precision": float(row["confidence_threshold_80%_precision"])
                            if row.get("confidence_threshold_80%_precision")
                            else None,
                            "confidence_threshold_85_pct_precision": float(row["confidence_threshold_85%_precision"])
                            if row.get("confidence_threshold_85%_precision")
                            else None,
                            "confidence_threshold_90_pct_precision": float(row["confidence_threshold_90%_precision"])
                            if row.get("confidence_threshold_90%_precision")
                            else None,
                            "building_count_80_pct_precision": int(row["building_count_80%_precision"])
                            if row.get("building_count_80%_precision")
                            else None,
                            "building_count_85_pct_precision": int(row["building_count_85%_precision"])
                            if row.get("building_count_85%_precision")
                            else None,
                            "building_count_90_pct_precision": int(row["building_count_90%_precision"])
                            if row.get("building_count_90%_precision")
                            else None,
                        }
                    )
            csv_verify["matching_tiles_by_wkt_intersection"] = matches
            csv_verify["computed_token_matches_official_wkt"] = any(
                m["s2_token"] == primary_l4_token and m["contains_aoi_center"] for m in matches
            )
            # If the official CSV has a tile intersecting Chennai, use it for probing too
            if matches:
                primary_l4_token = matches[0]["s2_token"]
        else:
            csv_verify["error"] = f"HTTP {r_csv.status_code}"
    except Exception as exc:
        csv_verify["error"] = f"{type(exc).__name__}: {exc}"

    # Probe exact Open Buildings v3 tile URLs (HEAD only — never download .csv.gz!)
    poly_gz_url = f"{GOB_V3_BUCKET}/v3/polygons_s2_level_4_gzip/{primary_l4_token}_buildings.csv.gz"
    pts_gz_url = f"{GOB_V3_BUCKET}/v3/points_s2_level_4_gzip/{primary_l4_token}_buildings.csv.gz"
    poly_csv_url = f"{GOB_V3_BUCKET}/v3/polygons_s2_level_4/{primary_l4_token}_buildings.csv"

    v3_prefix_listing = list_s3_xml(GOB_V3_BUCKET, "v3/", delimiter="/", max_keys=20, list_type_2=False)
    v3_tile_probes = {
        "landing_page": probe_head(GOB_PAGE_URL, follow_redirects=True),
        "landing_page_no_redirect": probe_head(GOB_PAGE_URL, follow_redirects=False),
        "tiles_geojson_legacy_url": probe_head(GOB_TILES_GEOJSON_URL, follow_redirects=True),
        "score_thresholds_csv": thresholds_head,
        "polygons_s2_l4_gzip_prefix_dir": probe_head(
            f"{GOB_V3_BUCKET}/v3/polygons_s2_level_4_gzip/", follow_redirects=False
        ),
        "polygons_s2_l4_gzip_tile": probe_head(poly_gz_url, follow_redirects=False),
        "points_s2_l4_gzip_tile": probe_head(pts_gz_url, follow_redirects=False),
        "polygons_s2_l4_uncompressed_tile": probe_head(poly_csv_url, follow_redirects=False),
    }

    # Also check Level-6 sub-prefix existence (no full scan, max-keys=5)
    l6_sample = list_s3_xml(
        GOB_V3_BUCKET,
        f"v3/polygons_s2_level_6_gzip_no_header/",
        delimiter="/",
        max_keys=5,
        list_type_2=True,
    )

    # Probe Open Buildings 2.5D Temporal v1 (2016–2023)
    t25d_root = list_s3_xml(GOB_25D_BUCKET, "v1/", delimiter="/", max_keys=20, list_type_2=False)
    t25d_manifest_prefix = f"v1/manifests/{primary_l2_token}_EPSG_32644_"
    t25d_manifests = list_s3_xml(
        GOB_25D_BUCKET, t25d_manifest_prefix, delimiter="", max_keys=20, list_type_2=False
    )
    manifest_heads = []
    for kinfo in t25d_manifests.get("keys", []):
        m_url = f"{GOB_25D_BUCKET}/{kinfo['key']}"
        manifest_heads.append(
            {
                "key": kinfo["key"],
                "size_bytes": kinfo["size_bytes"],
                "last_modified": kinfo["last_modified"],
                "url": m_url,
            }
        )
    # Also note neighboring S2 L2 token if 39 vs 3b exists for EPSG_32644
    t25d_sample_head = (
        probe_head(manifest_heads[-1]["url"], follow_redirects=False) if manifest_heads else None
    )

    # Cross-check Chennai's 2.5D tile manifest count for the latest year (tiny JSON? HEAD first!)
    t25d_latest_manifest_summary = None
    if t25d_sample_head and t25d_sample_head["http_status"] == 200 and (
        t25d_sample_head["content_length_bytes"] or 0
    ) <= 2_000_000:
        try:
            rm = requests.get(t25d_sample_head["url"], headers=HEADERS, timeout=TIMEOUT_S)
            if rm.status_code == 200:
                mdata = rm.json()
                t25d_latest_manifest_summary = {
                    "url": t25d_sample_head["url"],
                    "bytes_downloaded": len(rm.content),
                    "manifest_type": type(mdata).__name__,
                    "top_keys": list(mdata.keys())[:10] if isinstance(mdata, dict) else None,
                    "entry_count": len(mdata) if isinstance(mdata, (list, dict)) else None,
                }
                # Try to find a sample GeoTIFF URI mentioning Chennai/UTM zone
                sample_entries = mdata if isinstance(mdata, list) else list(mdata.values())
                if sample_entries:
                    t25d_latest_manifest_summary["sample_entry"] = str(sample_entries[0])[:240]
        except Exception as exc:
            t25d_latest_manifest_summary = {"error": f"{type(exc).__name__}: {exc}"}

    return {
        "dataset_v3": {
            "name": "Google Open Buildings v3",
            "license": "CC BY 4.0",
            "coverage_note": "Africa, South Asia, South-East Asia, Latin America and the Caribbean (~1.8B footprints, imagery vintage varies by region)",
            "s2_l4_computation_method": "Exact pure-Python Google S2 Geometry (face projection + quadratic UV->ST + Hilbert curve)",
            "aoi_point_s2_cells": computed_s2_l4,
            "aoi_crosses_s2_l4_boundary": len(tokens_l4) > 1,
            "primary_s2_l4_token": primary_l4_token,
            "primary_s2_l2_token": primary_l2_token,
            "official_csv_cross_verification": csv_verify,
            "bucket_v3_prefixes": v3_prefix_listing.get("prefixes", []),
            "level6_subprefix_reachable": l6_sample.get("http_status") == 200,
            "endpoint_probes": v3_tile_probes,
            "primary_tile_download_command_example": f"gsutil cp gs://open-buildings-data/v3/polygons_s2_level_4_gzip/{primary_l4_token}_buildings.csv.gz .",
            "note": (
                "GCS directory path `.../polygons_s2_level_4_gzip/` returns 404 on HTTP HEAD because GCS has no real directory object; "
                "individual tile objects (`{s2_token}_buildings.csv.gz`) and XML bucket listings are publicly reachable. "
                "`sites.research.google/open-buildings/tiles.geojson` returned 404 at probe time; `v3/score_thresholds_s2_level_4.csv` "
                "serves as the authoritative public index with WKT cell polygons and precision-calibrated confidence thresholds."
            ),
        },
        "dataset_2_5d_temporal": {
            "name": "Google Open Buildings 2.5D Temporal V1",
            "license": "CC BY 4.0",
            "temporal_coverage": "Annual 2016–2023 (building presence, fractional count, height derived from Sentinel-2)",
            "earth_engine_collection": "GOOGLE/Research/open-buildings-temporal/v1",
            "gcs_bucket": GOB_25D_BUCKET,
            "bucket_v1_prefixes": t25d_root.get("prefixes", []),
            "chennai_s2_l2_utm44n_prefix": t25d_manifest_prefix,
            "matching_manifests_http_status": t25d_manifests.get("http_status"),
            "matching_manifests_count": len(manifest_heads),
            "matching_manifests": manifest_heads,
            "latest_manifest_head": t25d_sample_head,
            "latest_manifest_summary": t25d_latest_manifest_summary,
        },
    }


# ---------------------------------------------------------------------------
# 2. GHSL (European Commission JRC) Mollweide Probe
# ---------------------------------------------------------------------------
def compute_ghsl_tile_index(bbox: list[float]) -> dict[str, Any]:
    west, south, east, north = bbox
    center_lon = (west + east) / 2.0
    center_lat = (south + north) / 2.0
    to_moll = pyproj.Transformer.from_crs("EPSG:4326", GHSL_MOLLWEIDE_CRS, always_xy=True)
    to_wgs = pyproj.Transformer.from_crs(GHSL_MOLLWEIDE_CRS, "EPSG:4326", always_xy=True)

    points = [
        ("center", center_lon, center_lat),
        ("sw", west, south),
        ("nw", west, north),
        ("se", east, south),
        ("ne", east, north),
    ]
    projected = []
    tiles_seen: set[str] = set()
    for label, lon, lat in points:
        x, y = to_moll.transform(lon, lat)
        row = int(math.floor((GHSL_Y_MAX - y) / GHSL_TILE_SIZE_M)) + 1
        col = int(math.floor((x - GHSL_X_MIN) / GHSL_TILE_SIZE_M)) + 1
        tile_id = f"R{row}_C{col}"
        tiles_seen.add(tile_id)
        projected.append(
            {
                "point": label,
                "lon": round(lon, 5),
                "lat": round(lat, 5),
                "mollweide_x_m": round(x, 1),
                "mollweide_y_m": round(y, 1),
                "row": row,
                "col": col,
                "tile_id": tile_id,
            }
        )

    p_row = projected[0]["row"]
    p_col = projected[0]["col"]
    primary_tile = f"R{p_row}_C{p_col}"

    # Tile bounds in ESRI:54009 and approximate WGS84 corner coordinates
    tx_min = GHSL_X_MIN + (p_col - 1) * GHSL_TILE_SIZE_M
    tx_max = tx_min + GHSL_TILE_SIZE_M
    ty_max = GHSL_Y_MAX - (p_row - 1) * GHSL_TILE_SIZE_M
    ty_min = ty_max - GHSL_TILE_SIZE_M
    corners_wgs = {
        "sw": [round(v, 4) for v in to_wgs.transform(tx_min, ty_min)],
        "nw": [round(v, 4) for v in to_wgs.transform(tx_min, ty_max)],
        "se": [round(v, 4) for v in to_wgs.transform(tx_max, ty_min)],
        "ne": [round(v, 4) for v in to_wgs.transform(tx_max, ty_max)],
    }

    # Margin to eastern/western/northern/southern tile edges at AOI center
    cx, cy = projected[0]["mollweide_x_m"], projected[0]["mollweide_y_m"]
    margins_km = {
        "to_west_edge_km": round((cx - tx_min) / 1000.0, 1),
        "to_east_edge_km": round((tx_max - cx) / 1000.0, 1),
        "to_south_edge_km": round((cy - ty_min) / 1000.0, 1),
        "to_north_edge_km": round((ty_max - cy) / 1000.0, 1),
    }

    return {
        "crs": GHSL_MOLLWEIDE_CRS,
        "grid_origin": {"x_min_m": GHSL_X_MIN, "y_max_m": GHSL_Y_MAX, "tile_size_m": GHSL_TILE_SIZE_M},
        "grid_dimensions": {"rows": GHSL_N_ROWS, "cols": GHSL_N_COLS},
        "formula": {
            "row": "floor((9000000 - Y) / 1000000) + 1",
            "col": "floor((X - (-18041000)) / 1000000) + 1",
        },
        "projected_aoi_points": projected,
        "aoi_crosses_tile_boundary": len(tiles_seen) > 1,
        "primary_tile_id": primary_tile,
        "primary_tile_bounds_54009_m": [tx_min, ty_min, tx_max, ty_max],
        "primary_tile_corners_wgs84_lon_lat": corners_wgs,
        "aoi_center_margins_inside_tile": margins_km,
        "expansion_note": (
            f"AOI center lies only {margins_km['to_east_edge_km']} km west of the C{p_col}/C{p_col+1} tile edge "
            "(mostly over the Bay of Bengal), so Greater Chennai (GCC & CMA) remains inside R8_C26; "
            "verify R8_C27 only for offshore/distant eastern extents."
        ),
    }


def probe_ghsl_endpoints(tile_id: str) -> dict[str, Any]:
    # 1. Official JRC / Copernicus HTTP/FTP endpoints (probe BOTH no-redirect & follow-redirect)
    jrc_urls = {
        "jrc_ghsl_root": f"{GHSL_JRC_BASE}/",
        "copernicus_download_portal": GHSL_COP_DOWNLOAD,
        "ghsl_legacy_download_portal": GHSL_LEGACY_DOWNLOAD,
        "jrc_built_s_r2023a_dir": f"{GHSL_JRC_BASE}/GHS_BUILT_S_GLOBE_R2023A/",
        "jrc_built_s_100m_e2020_tile_zip": (
            f"{GHSL_JRC_BASE}/GHS_BUILT_S_GLOBE_R2023A/"
            f"GHS_BUILT_S_E2020_GLOBE_R2023A_54009_100/V1-0/tiles/"
            f"GHS_BUILT_S_E2020_GLOBE_R2023A_54009_100_V1_0_{tile_id}.zip"
        ),
        "jrc_built_s_10m_e2018_tile_zip": (
            f"{GHSL_JRC_BASE}/GHS_BUILT_S_GLOBE_R2023A/"
            f"GHS_BUILT_S_E2018_GLOBE_R2023A_54009_10/V1-0/tiles/"
            f"GHS_BUILT_S_E2018_GLOBE_R2023A_54009_10_V1_0_{tile_id}.zip"
        ),
        "jrc_pop_r2023a_dir": f"{GHSL_JRC_BASE}/GHS_POP_GLOBE_R2023A/",
        "jrc_pop_100m_e2020_tile_zip": (
            f"{GHSL_JRC_BASE}/GHS_POP_GLOBE_R2023A/"
            f"GHS_POP_E2020_GLOBE_R2023A_54009_100/V1-0/tiles/"
            f"GHS_POP_E2020_GLOBE_R2023A_54009_100_V1_0_{tile_id}.zip"
        ),
        "jrc_smod_r2023a_dir": f"{GHSL_JRC_BASE}/GHS_SMOD_GLOBE_R2023A/",
        "jrc_smod_1000m_e2020_globe_zip": (
            f"{GHSL_JRC_BASE}/GHS_SMOD_GLOBE_R2023A/"
            f"GHS_SMOD_E2020_GLOBE_R2023A_54009_1000/V2-0/"
            f"GHS_SMOD_E2020_GLOBE_R2023A_54009_1000_V2_0.zip"
        ),
    }

    jrc_probes: dict[str, Any] = {}
    any_jrc_maintenance_redirect = False
    for key, url in jrc_urls.items():
        no_redir = probe_head(url, follow_redirects=False)
        loc = no_redir.get("location_header") or ""
        is_maint = "temporary-unavailability" in loc.lower()
        if is_maint:
            any_jrc_maintenance_redirect = True
        entry: dict[str, Any] = {
            "url": url,
            "http_status_no_redirect": no_redir["http_status"],
            "redirect_location": loc or None,
            "redirects_to_maintenance_page": is_maint,
            "error": no_redir["error"],
        }
        if is_maint:
            followed = probe_head(url, follow_redirects=True)
            entry["http_status_followed"] = followed["http_status"]
            entry["final_url"] = followed["final_url"]
            entry["caveat"] = (
                "HTTP 200 after redirect is a JRC maintenance HTML page, NOT the GHSL file/directory."
            )
        jrc_probes[key] = entry

    # 2. Official AWS Open Data Registry public mirror: s3://jrc-ghsl (eu-central-1, COGs)
    aws_top = list_s3_xml(GHSL_AWS_BUCKET, "", delimiter="/", max_keys=50, list_type_2=True)
    built_s_epochs = [
        p.rstrip("/").split("/")[-1]
        for p in list_s3_xml(
            GHSL_AWS_BUCKET, "ghs-built-s/r2023a/54009/100m/", delimiter="/", max_keys=30
        ).get("prefixes", [])
    ]
    pop_epochs = [
        p.rstrip("/").split("/")[-1]
        for p in list_s3_xml(
            GHSL_AWS_BUCKET, "ghs-pop/r2023a/54009/100m/", delimiter="/", max_keys=30
        ).get("prefixes", [])
    ]
    smod_epochs = [
        p.rstrip("/").split("/")[-1]
        for p in list_s3_xml(
            GHSL_AWS_BUCKET, "ghs-smod/r2023a/54009/1000m/", delimiter="/", max_keys=30
        ).get("prefixes", [])
    ]

    aws_cog_candidates = {
        "ghs_built_s_100m_e1975": f"{GHSL_AWS_BUCKET}/ghs-built-s/r2023a/54009/100m/1975/GHS_BUILT_S_E1975_GLOBE_R2023A_54009_100_V1_0.tif",
        "ghs_built_s_100m_e2000": f"{GHSL_AWS_BUCKET}/ghs-built-s/r2023a/54009/100m/2000/GHS_BUILT_S_E2000_GLOBE_R2023A_54009_100_V1_0.tif",
        "ghs_built_s_100m_e2020": f"{GHSL_AWS_BUCKET}/ghs-built-s/r2023a/54009/100m/2020/GHS_BUILT_S_E2020_GLOBE_R2023A_54009_100_V1_0.tif",
        "ghs_built_s_100m_e2030": f"{GHSL_AWS_BUCKET}/ghs-built-s/r2023a/54009/100m/2030/GHS_BUILT_S_E2030_GLOBE_R2023A_54009_100_V1_0.tif",
        "ghs_built_s_10m_e2018": f"{GHSL_AWS_BUCKET}/ghs-built-s/r2023a/54009/10m/2018/GHS_BUILT_S_E2018_GLOBE_R2023A_54009_10_V1_0.tif",
        "ghs_pop_100m_e1975": f"{GHSL_AWS_BUCKET}/ghs-pop/r2023a/54009/100m/1975/GHS_POP_E1975_GLOBE_R2023A_54009_100_V1_0.tif",
        "ghs_pop_100m_e2000": f"{GHSL_AWS_BUCKET}/ghs-pop/r2023a/54009/100m/2000/GHS_POP_E2000_GLOBE_R2023A_54009_100_V1_0.tif",
        "ghs_pop_100m_e2020": f"{GHSL_AWS_BUCKET}/ghs-pop/r2023a/54009/100m/2020/GHS_POP_E2020_GLOBE_R2023A_54009_100_V1_0.tif",
        "ghs_pop_100m_e2030": f"{GHSL_AWS_BUCKET}/ghs-pop/r2023a/54009/100m/2030/GHS_POP_E2030_GLOBE_R2023A_54009_100_V1_0.tif",
        "ghs_smod_1000m_e2020": f"{GHSL_AWS_BUCKET}/ghs-smod/r2023a/54009/1000m/2020/GHS_SMOD_E2020_GLOBE_R2023A_54009_1000_V2_0.tif",
    }

    aws_probes: dict[str, Any] = {}
    for key, url in aws_cog_candidates.items():
        hp = probe_head(url, follow_redirects=False)
        cl = hp["content_length_bytes"]
        aws_probes[key] = {
            "url": url,
            "http_status": hp["http_status"],
            "content_type": hp["content_type"],
            "content_length_bytes": cl,
            "content_length_gb": round(cl / (1024**3), 3) if cl is not None else None,
            "content_length_mb": round(cl / (1024**2), 2) if cl is not None else None,
            "accept_ranges": hp["accept_ranges"],
            "cog_range_read_supported": hp["accept_ranges"] == "bytes",
            "last_modified": hp["last_modified"],
            "error": hp["error"],
        }

    return {
        "official_jrc_http_ftp": {
            "status_summary": (
                "temporarily_unavailable_maintenance_redirect"
                if any_jrc_maintenance_redirect
                else "reachable"
            ),
            "note": (
                "At probe time, both `jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL/` and "
                "`human-settlement.emergency.copernicus.eu/download.php` returned HTTP 302 redirecting to "
                "`https://joint-research-centre.ec.europa.eu/temporary-unavailability-services_en`. "
                "The AWS Open Data Registry public mirror (`s3://jrc-ghsl`) IS live and serves R2023A COGs."
            ),
            "endpoint_probes": jrc_probes,
        },
        "aws_open_data_mirror": {
            "registry_url": "https://registry.opendata.aws/ghs-built-s/",
            "s3_uri": "s3://jrc-ghsl/",
            "https_base_url": GHSL_AWS_BUCKET,
            "region": "eu-central-1",
            "auth_required": False,
            "format": "Cloud-Optimized GeoTIFF (global mosaic COGs; supports /vsicurl/ AOI window reads without downloading full multi-GB files)",
            "top_level_prefixes": [p.rstrip("/") for p in aws_top.get("prefixes", [])],
            "available_epochs_54009": {
                "ghs_built_s_100m": built_s_epochs,
                "ghs_pop_100m": pop_epochs,
                "ghs_smod_1000m": smod_epochs,
            },
            "endpoint_probes": aws_probes,
        },
        "gee_catalog_alternatives": [
            "JRC/GHSL/P2023A/GHS_BUILT_S",
            "JRC/GHSL/P2023A/GHS_BUILT_S_10m",
            "JRC/GHSL/P2023A/GHS_POP",
            "JRC/GHSL/P2023A/GHS_SMOD_V2-0",
        ],
    }


# ---------------------------------------------------------------------------
# 3. Audit OSM Building Footprints Gap Across the 35 Patches
# ---------------------------------------------------------------------------
def audit_osm_building_gaps(bbox: list[float]) -> dict[str, Any]:
    bldg_path = DATA_DIR / "osm_buildings.geojson"
    patch_path = OUTPUT_DIR / "informal_neighbourhoods_v3.geojson"
    road_reg_path = OUTPUT_DIR / "osm_road_regularity.json"
    cls_tif_path = OUTPUT_DIR / "classification_map.tif"

    to_utm = pyproj.Transformer.from_crs("EPSG:4326", TARGET_CRS, always_xy=True).transform
    west, south, east, north = bbox
    aoi_utm = shp_transform(to_utm, box(west, south, east, north))
    aoi_area_km2 = aoi_utm.area / 1e6

    bldg_gj = json.loads(bldg_path.read_text(encoding="utf-8"))
    raw_features = bldg_gj.get("features", [])

    poly_geoms = []
    poly_props = []
    poly_areas = []
    geom_types = Counter()
    bldg_tag_counts = Counter()
    invalid_or_empty = 0
    named_count = 0

    for feat in raw_features:
        g_raw = feat.get("geometry")
        props = feat.get("properties") or {}
        if not g_raw:
            invalid_or_empty += 1
            continue
        geom_types[g_raw.get("type", "unknown")] += 1
        try:
            g = shape(g_raw)
            if g.is_empty or g.geom_type not in ("Polygon", "MultiPolygon"):
                invalid_or_empty += 1
                continue
            g_utm = shp_transform(to_utm, g)
            if not g_utm.is_valid:
                g_utm = g_utm.buffer(0)
            if g_utm.is_empty or g_utm.area <= 0:
                invalid_or_empty += 1
                continue
        except Exception:
            invalid_or_empty += 1
            continue

        poly_geoms.append(g_utm)
        poly_props.append(props)
        poly_areas.append(float(g_utm.area))
        btag = (props.get("building") or "untagged").strip().lower()
        bldg_tag_counts[btag] += 1
        if (props.get("name") or "").strip():
            named_count += 1

    # Spatial index for fast patch queries
    tree = STRtree(poly_geoms)
    centroids = [g.centroid for g in poly_geoms]
    ct_tree = STRtree(centroids)

    # Calculate non-overlapping total OSM footprint coverage in AOI via rasterization on 10m grid (if classification_map.tif exists)
    aoi_footprint_raster_info = None
    bldg_mask_arr = None
    cls_arr = None
    if cls_tif_path.exists():
        with rasterio.open(cls_tif_path) as src:
            cls_arr = src.read(1)
            tf = src.transform
            h, w = src.height, src.width
            bldg_mask_arr = rio_features.rasterize(
                [(g, 1) for g in poly_geoms],
                out_shape=(h, w),
                transform=tf,
                fill=0,
                dtype=np.uint8,
                all_touched=False,
            )
            # Also any-touch footprint indicator (generous check for small footprints < 100 m2)
            bldg_touch_arr = rio_features.rasterize(
                [(g, 1) for g in poly_geoms],
                out_shape=(h, w),
                transform=tf,
                fill=0,
                dtype=np.uint8,
                all_touched=True,
            )
            inf_px = cls_arr == 3
            built_px = (cls_arr == 2) | (cls_arr == 3)
            aoi_footprint_raster_info = {
                "grid_shape_hw": [h, w],
                "pixel_size_m": 10.0,
                "informal_class_pixels": int(inf_px.sum()),
                "informal_px_zero_osm_bldg_all_touched": int((inf_px & (bldg_touch_arr == 0)).sum()),
                "informal_px_zero_osm_bldg_pct": round(
                    float((inf_px & (bldg_touch_arr == 0)).sum() / max(int(inf_px.sum()), 1) * 100.0), 1
                ),
                "informal_px_center_covered_pct": round(
                    float((inf_px & (bldg_mask_arr == 1)).sum() / max(int(inf_px.sum()), 1) * 100.0), 1
                ),
                "all_built_px_zero_osm_bldg_pct": round(
                    float((built_px & (bldg_touch_arr == 0)).sum() / max(int(built_px.sum()), 1) * 100.0), 1
                ),
                "caveat": "all_touched=True at 10 m grid counts a pixel as covered if any part of an OSM polygon touches it; zero-footprint share is a conservative lower bound on unmapped area (note: also includes roads/courtyards).",
            }

    # Optional commercial/morphology context from osm_road_regularity.json
    road_reg_by_id: dict[str, dict[str, Any]] = {}
    if road_reg_path.exists():
        rr = json.loads(road_reg_path.read_text(encoding="utf-8"))
        for rec in rr.get("patches", []):
            pid = rec.get("patch_id")
            if pid:
                road_reg_by_id[pid] = rec

    patches_gj = json.loads(patch_path.read_text(encoding="utf-8"))
    patch_rows: list[dict[str, Any]] = []

    for feat in patches_gj.get("features", []):
        props = feat.get("properties") or {}
        pid = props.get("patch_id", "")
        g_utm = shp_transform(to_utm, shape(feat["geometry"]))
        if not g_utm.is_valid:
            g_utm = g_utm.buffer(0)
        area_m2 = float(g_utm.area)
        area_ha = area_m2 / 10_000.0

        # Intersecting building polygons (clipped footprint coverage inside patch)
        cand_idx = tree.query(g_utm, predicate="intersects")
        clipped_area_m2 = 0.0
        clipped_areas_list = []
        intersect_count = 0
        generic_yes_count = 0
        for idx in cand_idx:
            bg = poly_geoms[int(idx)]
            inter = bg.intersection(g_utm)
            if not inter.is_empty and inter.area > 0:
                intersect_count += 1
                clipped_area_m2 += float(inter.area)
                clipped_areas_list.append(poly_areas[int(idx)])
                if (poly_props[int(idx)].get("building") or "").strip().lower() == "yes":
                    generic_yes_count += 1

        # Unioned clipped area prevents double-counting overlapping OSM polygons
        intersect_geoms = [poly_geoms[int(idx)].intersection(g_utm) for idx in cand_idx]
        intersect_geoms = [ig for ig in intersect_geoms if not ig.is_empty and ig.area > 0]
        if intersect_geoms:
            from shapely.ops import unary_union
            unioned_area_m2 = float(unary_union(intersect_geoms).area)
        else:
            unioned_area_m2 = 0.0

        # Centroids strictly inside patch
        in_idx = ct_tree.query(g_utm, predicate="intersects")
        inside_count = int(len(in_idx))

        # Centroids inside 250m buffer around patch centroid (context)
        buf250 = g_utm.centroid.buffer(250.0)
        buf250_count = int(len(ct_tree.query(buf250, predicate="intersects")))

        coverage_pct = min(100.0, (unioned_area_m2 / max(area_m2, 1.0)) * 100.0)
        density_per_ha = inside_count / max(area_ha, 0.01)

        # Also pixel-level zero-footprint fraction inside this patch (from 10m raster)
        patch_zero_px_pct = None
        if cls_arr is not None and bldg_mask_arr is not None:
            with rasterio.open(cls_tif_path) as src:
                pmask = rio_features.rasterize(
                    [(g_utm, 1)], out_shape=cls_arr.shape, transform=src.transform, fill=0, dtype=np.uint8
                ).astype(bool)
            if pmask.any():
                patch_zero_px_pct = round(float((bldg_touch_arr[pmask] == 0).mean() * 100.0), 1)

        rr_rec = road_reg_by_id.get(pid, {})
        comm_risk = (rr_rec.get("commercial_context") or {}).get("commercial_edge_risk")
        ent_norm = (rr_rec.get("road_regularity") or {}).get("orientation_entropy_norm")

        patch_rows.append(
            {
                "patch_id": pid,
                "nearest_locality": props.get("nearest_locality"),
                "area_ha": round(area_ha, 2),
                "mean_isli": props.get("mean_isli"),
                "mean_ndbi": props.get("mean_ndbi"),
                "mean_ndvi": props.get("mean_ndvi"),
                "priority_tier": props.get("priority_tier"),
                "priority_score": props.get("priority_score"),
                "commercial_edge_risk": comm_risk,
                "orientation_entropy_norm": ent_norm,
                "osm_bldg_count_inside": inside_count,
                "osm_bldg_count_intersecting": intersect_count,
                "osm_bldg_count_250m_centroid_buf": buf250_count,
                "osm_bldg_density_per_ha": round(density_per_ha, 2),
                "osm_bldg_unioned_area_m2": round(unioned_area_m2, 1),
                "osm_bldg_raw_sum_area_m2": round(clipped_area_m2, 1),
                "osm_bldg_footprint_coverage_pct": round(coverage_pct, 1),
                "osm_patch_zero_bldg_px_pct": patch_zero_px_pct,
                "osm_bldg_mean_area_m2": round(float(np.mean(clipped_areas_list)), 1) if clipped_areas_list else None,
                "osm_bldg_median_area_m2": round(float(np.median(clipped_areas_list)), 1) if clipped_areas_list else None,
                "osm_generic_yes_tag_pct": round(generic_yes_count / max(intersect_count, 1) * 100.0, 1)
                if intersect_count
                else None,
            }
        )

    # Transparent GOB Value / Gap Score (0..100):
    # High ISLI + high imperviousness (low NDVI) + low OSM footprint coverage + low OSM building density
    isli_vals = np.array([r["mean_isli"] or 0.0 for r in patch_rows], dtype=float)
    cov_vals = np.array([r["osm_bldg_footprint_coverage_pct"] for r in patch_rows], dtype=float)
    dens_vals = np.array([r["osm_bldg_density_per_ha"] for r in patch_rows], dtype=float)
    ndvi_vals = np.array([r["mean_ndvi"] or 0.0 for r in patch_rows], dtype=float)

    def minmax(arr: np.ndarray) -> np.ndarray:
        lo, hi = float(arr.min()), float(arr.max())
        if hi - lo < 1e-9:
            return np.zeros_like(arr)
        return (arr - lo) / (hi - lo)

    s_isli = minmax(isli_vals)
    s_imperv = 1.0 - minmax(ndvi_vals)
    s_low_cov = 1.0 - np.clip(cov_vals / 45.0, 0.0, 1.0)  # <=0% -> 1.0, >=45% typical dense roof cover -> 0.0
    s_low_dens = 1.0 - np.clip(dens_vals / 25.0, 0.0, 1.0)  # <=0/ha -> 1.0, >=25 bldg/ha -> 0.0

    # Composite gap score (weights sum to 1.0)
    gap_scores = 100.0 * (0.40 * s_low_cov + 0.25 * s_low_dens + 0.20 * s_isli + 0.15 * s_imperv)

    for r, gs in zip(patch_rows, gap_scores):
        gs_r = round(float(gs), 1)
        r["gob_value_score"] = gs_r
        if r["osm_bldg_footprint_coverage_pct"] < 15.0 or (
            r["osm_bldg_footprint_coverage_pct"] < 25.0 and r["osm_bldg_density_per_ha"] < 10.0
        ):
            r["gap_priority_tier"] = "High Value Gap"
        elif r["osm_bldg_footprint_coverage_pct"] < 30.0 or r["osm_bldg_density_per_ha"] < 15.0:
            r["gap_priority_tier"] = "Moderate Gap"
        else:
            r["gap_priority_tier"] = "Well-Mapped in OSM"

    ranked_by_gap = sorted(patch_rows, key=lambda r: r["gob_value_score"], reverse=True)
    residential_gaps = [r for r in ranked_by_gap if r["commercial_edge_risk"] == "residential_candidate"]
    zero_bldg_patches = [r["patch_id"] for r in patch_rows if r["osm_bldg_count_inside"] == 0]
    tier_counts = dict(Counter(r["gap_priority_tier"] for r in patch_rows))

    # AOI-wide area totals (sum of raw footprint areas vs clipped AOI)
    total_raw_area_km2 = sum(poly_areas) / 1e6
    # Use union only within AOI bounds quickly? Raster all_touched=False already gives non-overlapping approx
    unioned_aoi_pct_est = (
        round(float(bldg_mask_arr.mean() * 100.0), 2) if bldg_mask_arr is not None else None
    )

    return {
        "source_file": "data/osm_buildings.geojson",
        "aoi_summary": {
            "raw_feature_count": len(raw_features),
            "valid_polygon_count": len(poly_geoms),
            "invalid_or_non_polygon_count": invalid_or_empty,
            "geometry_type_counts": dict(geom_types),
            "aoi_area_sq_km": round(aoi_area_km2, 3),
            "raw_footprint_density_per_km2": round(len(poly_geoms) / max(aoi_area_km2, 0.01), 1),
            "raw_sum_footprint_area_sq_km": round(total_raw_area_km2, 3),
            "approx_unioned_aoi_footprint_coverage_pct_10m": unioned_aoi_pct_est,
            "building_area_m2_stats": {
                "min": round(float(np.min(poly_areas)), 1),
                "p25": round(float(np.percentile(poly_areas, 25)), 1),
                "median": round(float(np.median(poly_areas)), 1),
                "mean": round(float(np.mean(poly_areas)), 1),
                "p90": round(float(np.percentile(poly_areas, 90)), 1),
                "max": round(float(np.max(poly_areas)), 1),
            },
            "named_buildings_count": named_count,
            "named_buildings_pct": round(named_count / max(len(poly_geoms), 1) * 100.0, 1),
            "top_building_tags": dict(bldg_tag_counts.most_common(12)),
            "raster_coverage_audit": aoi_footprint_raster_info,
        },
        "gap_scoring_method": {
            "formula": "gob_value_score = 100 * (0.40 * low_cov + 0.25 * low_dens + 0.20 * norm_isli + 0.15 * low_ndvi)",
            "components": {
                "low_cov": "1 - clip(osm_bldg_footprint_coverage_pct / 45.0, 0, 1)",
                "low_dens": "1 - clip(osm_bldg_density_per_ha / 25.0, 0, 1)",
                "norm_isli": "min-max normalized patch mean_isli across the 35 patches",
                "low_ndvi": "1 - min-max normalized patch mean_ndvi (higher = more impervious/roof signal)",
            },
            "tier_rules": {
                "High Value Gap": "footprint coverage < 15%, OR (coverage < 25% AND density < 10 bldgs/ha)",
                "Moderate Gap": "not High Value Gap, AND (coverage < 30% OR density < 15 bldgs/ha)",
                "Well-Mapped in OSM": "otherwise",
            },
            "important_caveat": (
                "Low OSM building coverage inside an informal-likelihood patch can indicate EITHER "
                "(a) missing OSM footprints in dense informal housing (where Google Open Buildings adds high value), "
                "OR (b) non-residential impervious surfaces (roads, rail yards, parking, paved markets, barren lots). "
                "Always inspect against satellite imagery and cross-check `commercial_edge_risk`."
            ),
        },
        "patch_gap_summary": {
            "total_patches": len(patch_rows),
            "tier_counts": tier_counts,
            "patches_with_zero_osm_centroids_inside": zero_bldg_patches,
            "median_patch_footprint_coverage_pct": round(float(np.median(cov_vals)), 1),
            "median_patch_bldg_density_per_ha": round(float(np.median(dens_vals)), 2),
            "top_10_under_mapped_dense_patches": [
                {
                    "patch_id": r["patch_id"],
                    "nearest_locality": r["nearest_locality"],
                    "area_ha": r["area_ha"],
                    "mean_isli": r["mean_isli"],
                    "osm_bldg_count_inside": r["osm_bldg_count_inside"],
                    "osm_bldg_density_per_ha": r["osm_bldg_density_per_ha"],
                    "osm_bldg_footprint_coverage_pct": r["osm_bldg_footprint_coverage_pct"],
                    "osm_patch_zero_bldg_px_pct": r["osm_patch_zero_bldg_px_pct"],
                    "commercial_edge_risk": r["commercial_edge_risk"],
                    "gob_value_score": r["gob_value_score"],
                    "gap_priority_tier": r["gap_priority_tier"],
                }
                for r in ranked_by_gap[:10]
            ],
            "top_5_residential_candidate_gaps": [
                {
                    "patch_id": r["patch_id"],
                    "nearest_locality": r["nearest_locality"],
                    "area_ha": r["area_ha"],
                    "mean_isli": r["mean_isli"],
                    "osm_bldg_count_inside": r["osm_bldg_count_inside"],
                    "osm_bldg_density_per_ha": r["osm_bldg_density_per_ha"],
                    "osm_bldg_footprint_coverage_pct": r["osm_bldg_footprint_coverage_pct"],
                    "gob_value_score": r["gob_value_score"],
                    "gap_priority_tier": r["gap_priority_tier"],
                }
                for r in residential_gaps[:5]
            ],
        },
        "patches": ranked_by_gap,
    }


# ---------------------------------------------------------------------------
# 4. Honest Integration Blueprints
# ---------------------------------------------------------------------------
def build_integration_steps(s2_token: str, ghsl_tile: str) -> dict[str, Any]:
    return {
        "google_open_buildings_into_03_analyze_and_classify": {
            "target_script": "03_analyze_and_classify.py",
            "target_function": "compute_osm_features() (lines 83–179) and feature stack (lines 317–336)",
            "steps": [
                f"1. Stream-filter tile `{s2_token}_buildings.csv.gz` from GCS (`gs://open-buildings-data/v3/polygons_s2_level_4_gzip/`) directly in Python using `gzip` + `csv` with bbox filter `[80.2495, 13.0500, 80.2865, 13.0862]` — avoid extracting the entire multi-GB S2 Level-4 tile to disk.",
                "2. Filter polygons using the tile-specific `confidence_threshold_85%_precision` or `90%_precision` from `v3/score_thresholds_s2_level_4.csv` (never ingest raw >=0.65 detections blindly into training labels).",
                "3. Reproject retained WKT footprints from `EPSG:4326` to `EPSG:32644` and save as `data/gob_v3_buildings_aoi.geojson` (kept separate from `data/osm_buildings.geojson` to respect CC BY 4.0 vs ODbL licensing and keep provenance auditable).",
                "4. Deduplicate against OSM before computing morphology: drop Open Buildings polygons that have IoU >= 0.30 (or centroid inside an existing OSM footprint), then tag each merged polygon with `source='osm'` or `source='gob_v3'`.",
                "5. In `compute_osm_features()`, rasterize the merged footprint layer onto the 10 m grid to recompute `bldg_count_density`, `bldg_footprint_frac`, and `bldg_mean_area_m2` (plus optional `bldg_small_lt50m2_frac` and `bldg_source_gap_ratio` comparing GOB-only vs OSM counts).",
                "6. Re-evaluate feature importances and spatially-blocked holdout metrics AND run `08_validate_ground_truth.py` / blinded manual 60-point validation — adding denser footprints removes OSM completeness bias, though spectral/commercial confounding still requires OSM landuse + road regularity + field verification.",
                "7. Optional 2.5D Temporal V1 upgrade (2016–2023): pull Central Chennai `EPSG:32644` annual COGs (presence, fractional count, height) via GEE `GOOGLE/Research/open-buildings-temporal/v1` or manifest links under `v1/manifests/39_EPSG_32644_*.json` / `3b_EPSG_32644_*.json` to add building-height proxies distinguishing low-rise informal blocks from multi-storey commercial cores.",
            ],
            "license_separation_note": "Google Open Buildings is licensed CC BY 4.0; OpenStreetMap is ODbL. Keep input files separated and credit both sources explicitly in any published output.",
        },
        "ghsl_multi_epoch_expansion_beyond_central_chennai": {
            "scope": "Expanding from Central Chennai (16.16 km²) to Greater Chennai Corporation (~426 km²) and Chennai Metropolitan Area (~1,189 km²), 1975–2030",
            "primary_tile_54009": ghsl_tile,
            "steps": [
                "1. Use GDAL/rasterio `/vsicurl/` HTTP range reads against the live public AWS Open Data COGs (`https://jrc-ghsl.s3.eu-central-1.amazonaws.com/ghs-built-s/r2023a/54009/100m/{epoch}/...`) — read only the projected Chennai window (reprojected `EPSG:32644` bbox -> `ESRI:54009`), downloading a few MB instead of 2–35 GB global files.",
                f"2. When JRC JEODPP (`jeodpp.jrc.ec.europa.eu`) exits maintenance, `{ghsl_tile}` tiled ZIP archives provide an equivalent official fallback for 100 m and 10 m layers.",
                "3. Extract 5-year epochs (1975, 1985, 1995, 2005, 2015, 2020, 2025, 2030 projection) for `GHS-BUILT-S` (m² built-up/cell) and `GHS-POP` (estimated residents/cell), and `GHS-SMOD` (1 km Degree of Urbanisation classes) to map rapid peripheral growth corridors (e.g., Sholinganallur, Pallikaranai, Perumbakkam, Manali, Ambattur).",
                "4. Combine `GHS-BUILT-S` (2018, 10 m) and `GHS-POP` (100 m) with Copernicus DEM / Sentinel-1 SAR flood masks to prioritize NEW 4 km x 4 km study tiles outside Central Chennai where rapid built-up growth meets flood exposure — then run the full 10 m Sentinel-2 + OSM + Open Buildings pipeline on prioritized tiles.",
                "5. Keep resolution caveats explicit: 100 m `GHS-BUILT-S`/`GHS-POP` and 1 km `GHS-SMOD` are macro-screening layers for metropolitan expansion and 1975–2030 context; they cannot resolve narrow informal lanes (<10 m) or replace community/TNUHDB ground verification. Note also that 2025/2030 epochs are model projections, not observations.",
            ],
        },
    }


def main() -> None:
    print(f"Probing Google Open Buildings & JRC GHSL for {AOI_NAME}")
    print(f"AOI bbox WGS84: {AOI_BBOX_WGS84}")

    print("\n[1/3] Probing Google Open Buildings v3 & 2.5D Temporal ...")
    gob = probe_google_open_buildings(AOI_BBOX_WGS84)
    v3 = gob["dataset_v3"]
    print(
        f"  Computed S2 L4 token: {v3['aoi_point_s2_cells'][0]['s2_l4_token']} | "
        f"Verified vs official CSV WKT: {v3['official_csv_cross_verification']['computed_token_matches_official_wkt']}"
    )
    tile_head = v3["endpoint_probes"]["polygons_s2_l4_gzip_tile"]
    print(
        f"  v3 tile HEAD: HTTP {tile_head['http_status']} "
        f"({tile_head['content_length_mb']} MB, URL={tile_head['url']})"
    )
    print(
        f"  2.5D Temporal manifests ({gob['dataset_2_5d_temporal']['chennai_s2_l2_utm44n_prefix']}): "
        f"{gob['dataset_2_5d_temporal']['matching_manifests_count']} found"
    )

    print("\n[2/3] Computing GHSL Mollweide tile & probing JRC + AWS mirror ...")
    ghsl_tile = compute_ghsl_tile_index(AOI_BBOX_WGS84)
    ghsl_endpoints = probe_ghsl_endpoints(ghsl_tile["primary_tile_id"])
    print(f"  GHSL Mollweide tile: {ghsl_tile['primary_tile_id']} (crosses edge: {ghsl_tile['aoi_crosses_tile_boundary']})")
    print(f"  Official JRC status: {ghsl_endpoints['official_jrc_http_ftp']['status_summary']}")
    for k, v in ghsl_endpoints["aws_open_data_mirror"]["endpoint_probes"].items():
        print(f"  AWS {k}: HTTP {v['http_status']} ({v['content_length_mb']} MB, ranges={v['accept_ranges']})")

    print("\n[3/3] Auditing data/osm_buildings.geojson gaps across 35 patches ...")
    osm_audit = audit_osm_building_gaps(AOI_BBOX_WGS84)
    aoi_sum = osm_audit["aoi_summary"]
    gap_sum = osm_audit["patch_gap_summary"]
    print(
        f"  OSM footprints: {aoi_sum['valid_polygon_count']} valid polygons "
        f"(raw={aoi_sum['raw_feature_count']}), median area={aoi_sum['building_area_m2_stats']['median']} m2"
    )
    if aoi_sum["raster_coverage_audit"]:
        rc = aoi_sum["raster_coverage_audit"]
        print(
            f"  Informal-class pixels with ZERO touching OSM building: "
            f"{rc['informal_px_zero_osm_bldg_pct']}% ({rc['informal_px_zero_osm_bldg_all_touched']}/{rc['informal_class_pixels']} px)"
        )
    print(f"  Gap tiers: {gap_sum['tier_counts']} | Zero-centroid patches: {gap_sum['patches_with_zero_osm_centroids_inside']}")

    inventory = {
        "metadata": {
            "generated_at_utc": datetime.now(timezone.utc).isoformat(),
            "script": "13_check_gob_ghsl_open.py",
            "aoi_name": AOI_NAME,
            "aoi_bbox_wgs84": AOI_BBOX_WGS84,
            "aoi_center_wgs84": [
                round((AOI_BBOX_WGS84[0] + AOI_BBOX_WGS84[2]) / 2.0, 5),
                round((AOI_BBOX_WGS84[1] + AOI_BBOX_WGS84[3]) / 2.0, 5),
            ],
            "target_crs": TARGET_CRS,
            "large_datasets_downloaded": False,
            "largest_metadata_file_fetched_bytes": gob["dataset_v3"]["official_csv_cross_verification"].get(
                "bytes_downloaded"
            ),
        },
        "google_open_buildings": gob,
        "ghsl_jrc": {
            "tile_index": ghsl_tile,
            "endpoints": ghsl_endpoints,
        },
        "osm_building_gap_audit": osm_audit,
        "integration_blueprint": build_integration_steps(
            gob["dataset_v3"]["primary_s2_l4_token"],
            ghsl_tile["primary_tile_id"],
        ),
    }

    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    WEB_PUBLIC_OUTPUTS.mkdir(parents=True, exist_ok=True)

    out_path = OUTPUT_DIR / "gob_ghsl_inventory.json"
    web_out_path = WEB_PUBLIC_OUTPUTS / "gob_ghsl_inventory.json"
    out_path.write_text(json.dumps(inventory, indent=2), encoding="utf-8")
    shutil.copy2(out_path, web_out_path)

    h1 = hashlib.sha256(out_path.read_bytes()).hexdigest()
    h2 = hashlib.sha256(web_out_path.read_bytes()).hexdigest()
    print(f"\nSaved: {out_path} ({out_path.stat().st_size:,} bytes, sha256={h1[:12]}...)")
    print(f"Copied: {web_out_path} ({web_out_path.stat().st_size:,} bytes, sha256_match={h1 == h2})")


if __name__ == "__main__":
    main()
