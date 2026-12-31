"""Probe AWS Earth Search STAC (v1 and v2) for open historical Sentinel-1 SAR
monsoon/cyclone flood imagery and Copernicus DEM GLO-30 tiles over Central Chennai.

Outputs:
  - outputs/stac_flood_dem_inventory.json
  - web/public/outputs/stac_flood_dem_inventory.json

Zero heavy geospatial dependencies (uses only Python stdlib + requests).
Never downloads large GeoTIFFs.
"""

from __future__ import annotations

import json
import shutil
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import requests

# Reuse project config when available
BASE_DIR = Path(__file__).resolve().parent
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

try:
    from config import AOI_BBOX_WGS84, AOI_NAME, OUTPUT_DIR
except ImportError:
    AOI_NAME = "Central Chennai (Cooum River & Buckingham Canal Corridor)"
    AOI_BBOX_WGS84 = [80.2495, 13.0500, 80.2865, 13.0862]
    OUTPUT_DIR = BASE_DIR / "outputs"

STAC_ENDPOINTS = [
    "https://earth-search.aws.element84.com/v1",
    "https://earth-search.aws.element84.com/v2",
]

TIMEOUT_S = 30
MAX_ITEMS_PER_SEARCH = 100

RELEVANT_KEYWORDS = (
    "sentinel-1",
    "sentinel-2",
    "cop-dem",
    "dem",
    "elevation",
    "landsat",
    "sar",
    "flood",
    "water",
    "nasadem",
    "alos",
)

SAR_EVENT_WINDOWS = [
    {
        "key": "2015_chennai_floods",
        "label": "Nov–Dec 2015 Chennai Floods",
        "datetime": "2015-11-01T00:00:00Z/2015-12-31T23:59:59Z",
        "purpose": "Historical benchmark flood event (1–2 Dec 2015 extreme rainfall)",
    },
    {
        "key": "2023_cyclone_michaung",
        "label": "Nov–Dec 2023 Cyclone Michaung (Peak: 4–8 Dec 2023)",
        "datetime": "2023-11-15T00:00:00Z/2023-12-20T23:59:59Z",
        "purpose": "Major cyclone flood event over Chennai; peak inundation 4–8 Dec 2023",
    },
    {
        "key": "2024_dry_baseline",
        "label": "Feb–Apr 2024 Pre-Monsoon Dry Baseline",
        "datetime": "2024-02-01T00:00:00Z/2024-04-30T23:59:59Z",
        "purpose": "Pre-monsoon dry reference for VV/VH backscatter change detection",
    },
    {
        "key": "2024_ne_monsoon",
        "label": "Oct–Dec 2024 NE Monsoon",
        "datetime": "2024-10-01T00:00:00Z/2024-12-31T23:59:59Z",
        "purpose": "2024 Northeast monsoon flood/waterlogging observation window",
    },
    {
        "key": "2025_dry_baseline",
        "label": "Feb–Apr 2025 Pre-Monsoon Dry Baseline",
        "datetime": "2025-02-01T00:00:00Z/2025-04-30T23:59:59Z",
        "purpose": "Pre-monsoon dry reference for 2025 VV/VH backscatter change detection",
    },
    {
        "key": "2025_ne_monsoon",
        "label": "Oct–Dec 2025 NE Monsoon",
        "datetime": "2025-10-01T00:00:00Z/2025-12-31T23:59:59Z",
        "purpose": "2025 Northeast monsoon flood/waterlogging observation window",
    },
]

HEADERS = {
    "Accept": "application/json",
    "User-Agent": "chennai-urban-atlas-stac-probe/1.0",
}


def safe_get_json(url: str) -> tuple[int | None, dict[str, Any] | None, str | None]:
    try:
        resp = requests.get(url, headers=HEADERS, timeout=TIMEOUT_S)
        status = resp.status_code
        if status >= 400:
            return status, None, f"HTTP {status}: {resp.text[:300]}"
        return status, resp.json(), None
    except requests.RequestException as exc:
        return None, None, f"{type(exc).__name__}: {exc}"


def safe_post_json(
    url: str, payload: dict[str, Any]
) -> tuple[int | None, dict[str, Any] | None, str | None]:
    try:
        resp = requests.post(url, json=payload, headers=HEADERS, timeout=TIMEOUT_S)
        status = resp.status_code
        if status >= 400:
            return status, None, f"HTTP {status}: {resp.text[:300]}"
        return status, resp.json(), None
    except requests.RequestException as exc:
        return None, None, f"{type(exc).__name__}: {exc}"


def probe_endpoint(base_url: str) -> dict[str, Any]:
    collections_url = f"{base_url.rstrip('/')}/collections"
    status, data, err = safe_get_json(collections_url)
    result: dict[str, Any] = {
        "endpoint": base_url,
        "collections_url": collections_url,
        "reachable": err is None and data is not None,
        "http_status": status,
        "error": err,
        "total_collections": 0,
        "all_collection_ids": [],
        "relevant_collections": [],
    }
    if not data:
        return result

    raw_cols = data.get("collections", [])
    result["total_collections"] = len(raw_cols)
    all_ids: list[str] = []
    relevant: list[dict[str, Any]] = []

    for col in raw_cols:
        cid = col.get("id", "")
        all_ids.append(cid)
        title = col.get("title", "") or ""
        desc = col.get("description", "") or ""
        haystack = f"{cid} {title} {desc}".lower()
        if any(kw in haystack for kw in RELEVANT_KEYWORDS):
            temporal = (col.get("extent") or {}).get("temporal", {}).get("interval")
            relevant.append(
                {
                    "id": cid,
                    "title": title,
                    "license": col.get("license"),
                    "temporal_interval": temporal[0] if temporal else None,
                    "stac_extensions": col.get("stac_extensions", []),
                }
            )

    result["all_collection_ids"] = sorted(all_ids)
    result["relevant_collections"] = sorted(relevant, key=lambda c: c["id"])
    return result


def infer_resolution(item: dict[str, Any]) -> str | None:
    props = item.get("properties") or {}
    if props.get("gsd") is not None:
        return f"{props['gsd']} m (gsd)"
    rg = props.get("sar:resolution_range")
    az = props.get("sar:resolution_azimuth")
    if rg is not None or az is not None:
        return f"{rg} x {az} m (range x azimuth)"
    ps_rg = props.get("sar:pixel_spacing_range")
    ps_az = props.get("sar:pixel_spacing_azimuth")
    if ps_rg is not None or ps_az is not None:
        return f"{ps_rg} x {ps_az} m (pixel spacing)"
    # Try asset-level gsd or proj:transform
    assets = item.get("assets") or {}
    for key in ("vv", "vh", "data", "dem"):
        asset = assets.get(key)
        if not isinstance(asset, dict):
            continue
        if asset.get("gsd") is not None:
            return f"{asset['gsd']} m ({key} asset gsd)"
        transform = asset.get("proj:transform")
        if isinstance(transform, list) and len(transform) >= 5:
            xres = abs(transform[0])
            yres = abs(transform[4])
            return f"{xres:g} x {yres:g} (proj:transform, {key})"
    if props.get("proj:transform") and len(props["proj:transform"]) >= 5:
        t = props["proj:transform"]
        return f"{abs(t[0]):g} x {abs(t[4]):g} (proj:transform)"
    return None


def summarize_item(item: dict[str, Any], window_key: str | None = None) -> dict[str, Any]:
    props = item.get("properties") or {}
    dt_str = props.get("datetime") or props.get("start_datetime") or ""
    date_only = dt_str[:10] if dt_str else None
    assets = item.get("assets") or {}
    asset_keys = sorted(assets.keys())
    asset_summary: dict[str, dict[str, Any]] = {}
    for k in asset_keys:
        a = assets.get(k) or {}
        if not isinstance(a, dict):
            continue
        asset_summary[k] = {
            "href": a.get("href"),
            "type": a.get("type"),
            "roles": a.get("roles"),
        }

    is_michaung_peak = (
        window_key == "2023_cyclone_michaung"
        and date_only is not None
        and "2023-12-04" <= date_only <= "2023-12-08"
    )

    return {
        "id": item.get("id"),
        "collection": item.get("collection"),
        "datetime": dt_str or None,
        "date": date_only,
        "platform": props.get("platform"),
        "constellation": props.get("constellation"),
        "instrument_mode": props.get("sar:instrument_mode"),
        "polarizations": props.get("sar:polarizations"),
        "product_type": props.get("sar:product_type"),
        "orbit_direction": props.get("sat:orbit_state"),
        "relative_orbit": props.get("sat:relative_orbit"),
        "epsg": props.get("proj:epsg") or props.get("proj:code"),
        "resolution": infer_resolution(item),
        "bbox": item.get("bbox"),
        "asset_keys": asset_keys,
        "assets": asset_summary,
        "is_michaung_peak": is_michaung_peak,
    }


def search_stac(
    base_url: str,
    collection: str,
    bbox: list[float],
    dt_range: str | None = None,
    limit: int = MAX_ITEMS_PER_SEARCH,
) -> dict[str, Any]:
    search_url = f"{base_url.rstrip('/')}/search"
    payload: dict[str, Any] = {
        "collections": [collection],
        "bbox": bbox,
        "limit": limit,
    }
    if dt_range:
        payload["datetime"] = dt_range
    status, data, err = safe_post_json(search_url, payload)
    if err or not data:
        return {
            "ok": False,
            "http_status": status,
            "error": err,
            "matched": None,
            "returned": 0,
            "features": [],
        }
    feats = data.get("features") or []
    matched = data.get("numberMatched")
    if matched is None:
        matched = (data.get("context") or {}).get("matched")
    return {
        "ok": True,
        "http_status": status,
        "error": None,
        "matched": matched,
        "returned": len(feats),
        "features": feats,
    }


def build_recommendations(
    selected_endpoint: str | None,
    sar_collections_found: list[str],
    sar_results: dict[str, Any],
    dem_results: dict[str, Any],
) -> dict[str, Any]:
    cop30_count = (dem_results.get("cop-dem-glo-30") or {}).get("returned", 0)
    michaung_hits = []
    for col_id, col_windows in sar_results.items():
        w = col_windows.get("2023_cyclone_michaung") or {}
        if w.get("returned", 0) > 0:
            peak_scenes = [s for s in w.get("scenes", []) if s.get("is_michaung_peak")]
            michaung_hits.append(
                {
                    "collection": col_id,
                    "window_scenes": w.get("returned", 0),
                    "peak_4_to_8_dec_scenes": len(peak_scenes),
                    "peak_scene_ids": [s["id"] for s in peak_scenes],
                }
            )

    best_sar_col = (
        "sentinel-1-rtc"
        if "sentinel-1-rtc" in sar_collections_found
        else (sar_collections_found[0] if sar_collections_found else None)
    )

    steps = [
        {
            "step": 1,
            "title": "Use COG range-reads instead of full ~1 GB downloads",
            "detail": (
                "AWS Earth Search assets are Cloud-Optimized GeoTIFFs (COGs). Read only the "
                "Central Chennai bbox [80.2495, 13.0500, 80.2865, 13.0862] via rasterio/GDAL "
                "`/vsicurl/` with `GDAL_DISABLE_READDIR_ON_OPEN=EMPTY_DIR` and "
                "`AWS_NO_SIGN_REQUEST=YES`, matching the existing 402x402 EPSG:32644 10 m grid."
            ),
        },
        {
            "step": 2,
            "title": "Match orbit direction & relative orbit for urban SAR change detection",
            "detail": (
                "Dense urban buildings cause strong radar layover and double-bounce. Always pair "
                "each monsoon/cyclone scene (e.g., Cyclone Michaung Dec 2023, NE monsoon 2024/2025) "
                "with a pre-monsoon dry baseline (Feb–Apr 2024/2025) from the SAME `sat:orbit_state` "
                "(ASCENDING or DESCENDING) and `sat:relative_orbit`."
            ),
        },
        {
            "step": 3,
            "title": "Apply speckle filtering + VV/VH backscatter drop thresholding",
            "detail": (
                "Convert linear backscatter to dB (`10 * log10(dn)`), apply a 3x3 or 5x5 Lee/median "
                "filter to suppress speckle, and compute `ΔVV_dB = VV_monsoon - VV_dry` (and `ΔVH_dB`). "
                "Standing water typically causes a sharp specular drop (e.g., `ΔVV <= -3 dB` and low "
                "post-event VV). Validate against permanent water mask (Cooum River & Buckingham Canal) "
                "to isolate transient floodwater/waterlogging around the 35 informal patches."
            ),
        },
        {
            "step": 4,
            "title": "Integrate Copernicus DEM GLO-30 (~30 m) for flood-risk & radar-shadow masking",
            "detail": (
                "Use `cop-dem-glo-30` to derive elevation, slope, and Height Above Nearest Drainage "
                "(HAND) relative to Cooum River & Buckingham Canal. Low-lying flat cells (< 3–5 m HAND) "
                "provide physical flood susceptibility and help exclude steep radar-shadow false alarms. "
                "Note: GLO-30 is a DSM (surface model, ~30 m), so buildings slightly elevate readings in "
                "dense urban blocks."
            ),
        },
    ]

    if best_sar_col is None:
        steps.insert(
            0,
            {
                "step": 0,
                "title": "Alternate STAC source needed for Sentinel-1 SAR",
                "detail": (
                    "Neither sentinel-1-rtc nor sentinel-1-grd returned scenes on Earth Search for "
                    "this query. Query Microsoft Planetary Computer STAC "
                    "(`https://planetarycomputer.microsoft.com/api/stac/v1`, collection `sentinel-1-rtc` "
                    "or `sentinel-1-grd`) or ASF DAAC Search API."
                ),
            },
        )

    return {
        "recommended_endpoint": selected_endpoint,
        "recommended_sar_collection": best_sar_col,
        "cop_dem_glo_30_available": cop30_count > 0,
        "cop_dem_glo_30_tile_count": cop30_count,
        "michaung_coverage_summary": michaung_hits,
        "note_on_2015_archive": (
            "Sentinel-1A began routine global dual-pol IW coverage in 2014–2015; archive availability "
            "varies by STAC provider (Earth Search hosts sentinel-1-grd/rtc subsets; ASF DAAC / Copernicus "
            "Data Space Ecosystem hold the complete 2015 mission archive if Earth Search lacks Nov–Dec 2015)."
        ),
        "next_script_suggestion": "11_fetch_s1_michaung_and_dem.py",
        "actionable_steps": steps,
    }


def main() -> None:
    print(f"=== STAC Flood & DEM Probe: {AOI_NAME} ===")
    print(f"BBox (WGS84): {AOI_BBOX_WGS84}\n")

    endpoint_reports: list[dict[str, Any]] = []
    for url in STAC_ENDPOINTS:
        print(f"Probing collections at {url} ...")
        rep = probe_endpoint(url)
        endpoint_reports.append(rep)
        if rep["reachable"]:
            rel_ids = [c["id"] for c in rep["relevant_collections"]]
            print(
                f"  OK (HTTP {rep['http_status']}): {rep['total_collections']} total collections, "
                f"{len(rel_ids)} relevant -> {rel_ids}"
            )
        else:
            print(f"  UNAVAILABLE (HTTP {rep['http_status']}): {rep['error']}")

    reachable = [r for r in endpoint_reports if r["reachable"]]
    if not reachable:
        print("ERROR: No Earth Search STAC endpoint reachable.")
        sys.exit(1)

    # Prefer v1 if reachable (standard stable endpoint used by config.py), else first reachable
    primary = reachable[0]
    selected_endpoint = primary["endpoint"]
    available_ids = set(primary["all_collection_ids"])
    print(f"\nUsing primary endpoint: {selected_endpoint}")

    # Identify Sentinel-1 collections present across reachable endpoints
    sar_collections_found = sorted(
        cid for cid in available_ids if cid.startswith("sentinel-1")
    )
    print(f"Sentinel-1 collections discovered on primary: {sar_collections_found}")

    # Also check if any secondary reachable endpoint has additional sentinel-1 or dem collections
    secondary_notes: list[str] = []
    for r in reachable[1:]:
        extra = sorted(
            cid
            for cid in r["all_collection_ids"]
            if (cid.startswith("sentinel-1") or "cop-dem" in cid)
            and cid not in available_ids
        )
        if extra:
            secondary_notes.append(f"{r['endpoint']} has extra relevant collections: {extra}")
            print(f"Note: {secondary_notes[-1]}")

    # Search Sentinel-1 SAR across event windows
    sar_results: dict[str, dict[str, Any]] = {}
    for col_id in sar_collections_found:
        print(f"\n--- Searching Sentinel-1 collection: {col_id} ---")
        sar_results[col_id] = {}
        for win in SAR_EVENT_WINDOWS:
            res = search_stac(selected_endpoint, col_id, AOI_BBOX_WGS84, win["datetime"])
            scenes = [summarize_item(f, win["key"]) for f in res["features"]]
            scenes.sort(key=lambda s: s["datetime"] or "")
            orbit_dirs = sorted(
                {s["orbit_direction"] for s in scenes if s.get("orbit_direction")}
            )
            rel_orbits = sorted(
                {s["relative_orbit"] for s in scenes if s.get("relative_orbit") is not None}
            )
            pols = sorted(
                {
                    p
                    for s in scenes
                    for p in (s.get("polarizations") or [])
                    if isinstance(p, str)
                }
            )
            peak_count = sum(1 for s in scenes if s.get("is_michaung_peak"))
            sar_results[col_id][win["key"]] = {
                "label": win["label"],
                "purpose": win["purpose"],
                "datetime_range": win["datetime"],
                "ok": res["ok"],
                "http_status": res["http_status"],
                "error": res["error"],
                "matched": res["matched"],
                "returned": res["returned"],
                "peak_michaung_4_to_8_dec_count": peak_count,
                "orbit_directions": orbit_dirs,
                "relative_orbits": rel_orbits,
                "polarizations_seen": pols,
                "scenes": scenes,
            }
            print(
                f"  {win['key']}: {res['returned']} scenes "
                f"(matched={res['matched']}, orbits={orbit_dirs}, rel_orbits={rel_orbits}, pols={pols}"
                + (f", peak_Dec4-8={peak_count}" if win["key"] == "2023_cyclone_michaung" else "")
                + ")"
            )

    # Search DEM collections (cop-dem-glo-30, cop-dem-glo-90)
    dem_candidates = [c for c in ("cop-dem-glo-30", "cop-dem-glo-90") if c in available_ids]
    dem_results: dict[str, Any] = {}
    for dem_col in dem_candidates:
        print(f"\n--- Searching DEM collection: {dem_col} ---")
        res = search_stac(selected_endpoint, dem_col, AOI_BBOX_WGS84, dt_range=None, limit=25)
        tiles = [summarize_item(f) for f in res["features"]]
        tiles.sort(key=lambda t: t["id"] or "")
        dem_results[dem_col] = {
            "ok": res["ok"],
            "http_status": res["http_status"],
            "error": res["error"],
            "matched": res["matched"],
            "returned": res["returned"],
            "tiles": tiles,
        }
        print(
            f"  {dem_col}: {res['returned']} tile(s) "
            f"(matched={res['matched']}) -> {[t['id'] for t in tiles]}"
        )

    # Optional quick count check on landsat-c2-l2 for Cyclone Michaung optical cross-check
    landsat_summary: dict[str, Any] | None = None
    if "landsat-c2-l2" in available_ids:
        print("\n--- Quick check: landsat-c2-l2 (Nov–Dec 2023) ---")
        lres = search_stac(
            selected_endpoint,
            "landsat-c2-l2",
            AOI_BBOX_WGS84,
            "2023-11-15T00:00:00Z/2023-12-20T23:59:59Z",
            limit=20,
        )
        landsat_summary = {
            "collection": "landsat-c2-l2",
            "datetime_range": "2023-11-15T00:00:00Z/2023-12-20T23:59:59Z",
            "ok": lres["ok"],
            "returned": lres["returned"],
            "scene_ids": [f.get("id") for f in lres["features"]],
            "dates": sorted(
                {
                    (f.get("properties") or {}).get("datetime", "")[:10]
                    for f in lres["features"]
                }
            ),
        }
        print(f"  landsat-c2-l2: {lres['returned']} scene(s) -> {landsat_summary['dates']}")

    recommendations = build_recommendations(
        selected_endpoint=selected_endpoint,
        sar_collections_found=sar_collections_found,
        sar_results=sar_results,
        dem_results=dem_results,
    )

    inventory = {
        "generated_at_utc": datetime.now(timezone.utc).isoformat(),
        "aoi_name": AOI_NAME,
        "aoi_bbox_wgs84": AOI_BBOX_WGS84,
        "endpoints_probed": endpoint_reports,
        "selected_endpoint": selected_endpoint,
        "secondary_endpoint_notes": secondary_notes,
        "sentinel1_collections_found": sar_collections_found,
        "sentinel1_searches": sar_results,
        "dem_searches": dem_results,
        "landsat_michaung_check": landsat_summary,
        "integration_recommendation": recommendations,
    }

    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    out_path = OUTPUT_DIR / "stac_flood_dem_inventory.json"
    with out_path.open("w", encoding="utf-8") as fh:
        json.dump(inventory, fh, indent=2)

    web_out_dir = BASE_DIR / "web" / "public" / "outputs"
    web_out_dir.mkdir(parents=True, exist_ok=True)
    web_out_path = web_out_dir / "stac_flood_dem_inventory.json"
    shutil.copy2(out_path, web_out_path)

    print(f"\nSaved inventory to: {out_path} ({out_path.stat().st_size:,} bytes)")
    print(f"Copied inventory to: {web_out_path} ({web_out_path.stat().st_size:,} bytes)")


if __name__ == "__main__":
    main()
