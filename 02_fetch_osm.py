"""Fetch OpenStreetMap (OSM) urban context vectors over the Chennai AOI via Overpass API.

Retrieves waterways (Cooum River, Buckingham Canal), railways, roads, parks/green spaces,
and building footprints to provide morphological features and validation context.
"""

import json
import time
from pathlib import Path

import requests

from config import AOI_BBOX_WGS84, DATA_DIR

OVERPASS_ENDPOINTS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
]

HEADERS = {
    "User-Agent": "VIT-Mapathon-PS2-Chennai/1.0 (https://github.com/YBNKGIT/map)",
    "Accept": "application/json",
}


def overpass_query(ql: str, label: str, max_retries: int = 2) -> dict:
    for endpoint in OVERPASS_ENDPOINTS:
        for attempt in range(max_retries):
            try:
                print(f"Fetching OSM {label} from {endpoint} (attempt {attempt + 1}) ...")
                resp = requests.post(endpoint, data={"data": ql}, headers=HEADERS, timeout=90)
                resp.raise_for_status()
                data = resp.json()
                n = len(data.get("elements", []))
                print(f"  Received {n} elements for {label}.")
                return data
            except Exception as e:
                print(f"  Warning: {label} failed on {endpoint}: {e}")
                time.sleep(3)
    raise RuntimeError(f"Failed to fetch OSM {label} from all Overpass endpoints.")


def to_geojson_lines_and_polys(elements: list, kind: str) -> dict:
    features = []
    for el in elements:
        geom = el.get("geometry")
        if not geom:
            continue
        coords = [[pt["lon"], pt["lat"]] for pt in geom]
        if len(coords) < 2:
            continue
        tags = el.get("tags", {})
        is_closed = len(coords) >= 4 and coords[0] == coords[-1]
        if kind == "polygon" and is_closed:
            g = {"type": "Polygon", "coordinates": [coords]}
        elif kind == "auto" and is_closed and (
            "building" in tags
            or tags.get("natural") == "water"
            or tags.get("leisure") in ("park", "garden", "pitch", "playground")
            or tags.get("landuse") in ("grass", "forest", "recreation_ground", "cemetery")
            or tags.get("waterway") == "riverbank"
        ):
            g = {"type": "Polygon", "coordinates": [coords]}
        else:
            g = {"type": "LineString", "coordinates": coords}
        features.append(
            {
                "type": "Feature",
                "properties": {
                    "osm_id": el.get("id"),
                    "name": tags.get("name", ""),
                    "highway": tags.get("highway", ""),
                    "waterway": tags.get("waterway", ""),
                    "natural": tags.get("natural", ""),
                    "railway": tags.get("railway", ""),
                    "leisure": tags.get("leisure", ""),
                    "landuse": tags.get("landuse", ""),
                    "building": tags.get("building", ""),
                },
                "geometry": g,
            }
        )
    return {"type": "FeatureCollection", "features": features}


def main():
    west, south, east, north = AOI_BBOX_WGS84
    bbox_str = f"{south},{west},{north},{east}"

    # 1. Context layers: waterways, water, railways, parks/green, major+minor roads
    context_ql = f"""
    [out:json][timeout:60];
    (
      way["waterway"]({bbox_str});
      way["natural"="water"]({bbox_str});
      way["railway"~"rail|subway|light_rail|monorail"]({bbox_str});
      way["highway"~"motorway|trunk|primary|secondary|tertiary|residential|living_street|unclassified|service"]({bbox_str});
      way["leisure"~"park|garden|recreation_ground"]({bbox_str});
      way["landuse"~"grass|forest|recreation_ground|cemetery"]({bbox_str});
    );
    out geom;
    """
    ctx_data = overpass_query(context_ql, "context vectors")
    ctx_gj = to_geojson_lines_and_polys(ctx_data.get("elements", []), kind="auto")
    ctx_path = DATA_DIR / "osm_context.geojson"
    ctx_path.write_text(json.dumps(ctx_gj), encoding="utf-8")
    print(f"Saved: {ctx_path} ({len(ctx_gj['features'])} features)")

    # 2. Building footprints (for morphology density / average size metrics)
    bldg_ql = f"""
    [out:json][timeout:90];
    (
      way["building"]({bbox_str});
    );
    out geom;
    """
    try:
        bldg_data = overpass_query(bldg_ql, "building footprints")
        bldg_gj = to_geojson_lines_and_polys(bldg_data.get("elements", []), kind="polygon")
        bldg_path = DATA_DIR / "osm_buildings.geojson"
        bldg_path.write_text(json.dumps(bldg_gj), encoding="utf-8")
        print(f"Saved: {bldg_path} ({len(bldg_gj['features'])} buildings)")
    except Exception as e:
        print(f"Warning: OSM buildings fetch skipped due to error: {e}")


if __name__ == "__main__":
    main()
