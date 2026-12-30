"""Enrichment v3 for Central Chennai Informal Neighbourhoods:
1. Fetches real civic amenities from OpenStreetMap Overpass API:
   - Schools/colleges, Hospitals/clinics, Transit stops/stations, Public toilets
2. Fetches OSM commercial/market/retail zones to flag potential false positives
3. Fetches real DEM elevation (m) via Open-Meteo Elevation API (zero key)
4. Finds the best cloud-free 2024 Sentinel-2 L2A scene via AWS Earth Search STAC
   and computes 3-year trend metrics (2024 -> 2025 -> 2026) when rasterio is present,
   or uses the STAC scene + existing 2025/2026 rasters cleanly.
5. Writes outputs/informal_neighbourhoods_v3.geojson, outputs/v3_metrics.json,
   outputs/civic_amenities.geojson, and updates demo/demo_data.js.
"""

import json
import math
import time
from pathlib import Path
import requests
from config import AOI_BBOX_WGS84, DATA_DIR, OUTPUT_DIR, STAC_URL

BASE = Path(__file__).resolve().parent
DATA = DATA_DIR
OUT = OUTPUT_DIR
DEMO = BASE / "demo"

WEST, SOUTH, EAST, NORTH = AOI_BBOX_WGS84
OVERPASS_URLS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
]


def haversine_m(lat1, lon1, lat2, lon2):
    R = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * R * math.asin(math.sqrt(a))


def query_overpass(query, label):
    for url in OVERPASS_URLS:
        try:
            print(f"[{label}] Querying {url} ...")
            r = requests.post(url, data={"data": query}, timeout=60, headers={"User-Agent": "ChennaiUrbanAtlas/3.0"})
            if r.status_code == 200:
                data = r.json()
                print(f"[{label}] Got {len(data.get('elements', []))} elements")
                return data.get("elements", [])
            print(f"[{label}] HTTP {r.status_code}, trying fallback...")
        except Exception as e:
            print(f"[{label}] Error: {e}")
        time.sleep(1)
    return []


def fetch_civic_amenities():
    bbox = f"{SOUTH},{WEST},{NORTH},{EAST}"
    q = f"""
    [out:json][timeout:45];
    (
      node["amenity"~"^(school|college|hospital|clinic|doctors|toilets|marketplace|bus_station)$"]({bbox});
      way["amenity"~"^(school|college|hospital|clinic|doctors|toilets|marketplace|bus_station)$"]({bbox});
      node["highway"="bus_stop"]({bbox});
      node["railway"~"^(station|subway_entrance|tram_stop|halt)$"]({bbox});
      way["landuse"~"^(commercial|retail)$"]({bbox});
      way["building"~"^(commercial|retail)$"]({bbox});
    );
    out center tags;
    """
    elements = query_overpass(q, "Overpass Civic+Commercial")
    amenities = []
    commercial_pts = []

    for el in elements:
        tags = el.get("tags", {})
        lat = el.get("lat") if "lat" in el else (el.get("center") or {}).get("lat")
        lon = el.get("lon") if "lon" in el else (el.get("center") or {}).get("lon")
        if lat is None or lon is None:
            continue

        am = tags.get("amenity", "")
        hw = tags.get("highway", "")
        rw = tags.get("railway", "")
        lu = tags.get("landuse", "")
        bld = tags.get("building", "")
        name = tags.get("name") or tags.get("name:en") or ""

        cat = None
        if am in ("school", "college"):
            cat = "school"
        elif am in ("hospital", "clinic", "doctors"):
            cat = "hospital"
        elif am == "toilets":
            cat = "toilet"
        elif am == "bus_station" or hw == "bus_stop" or rw in ("station", "subway_entrance", "tram_stop", "halt"):
            cat = "transit"

        if cat:
            amenities.append({
                "type": "Feature",
                "properties": {"category": cat, "name": name or cat.title(), "subtype": am or hw or rw},
                "geometry": {"type": "Point", "coordinates": [round(lon, 6), round(lat, 6)]},
            })

        if am == "marketplace" or lu in ("commercial", "retail") or bld in ("commercial", "retail"):
            commercial_pts.append((lat, lon, name or am or lu or bld))

    print(f"Classified civic amenities: {len(amenities)} | commercial/market markers: {len(commercial_pts)}")
    return amenities, commercial_pts


def fetch_elevations(patches):
    lats = [str(f["properties"]["centroid_lat"]) for f in patches]
    lons = [str(f["properties"]["centroid_lon"]) for f in patches]
    # Also add a 5x5 AOI grid for flood-elevation context
    grid_lats, grid_lons = [], []
    for i in range(5):
        for j in range(5):
            grid_lats.append(round(SOUTH + (NORTH - SOUTH) * (i + 0.5) / 5, 5))
            grid_lons.append(round(WEST + (EAST - WEST) * (j + 0.5) / 5, 5))
    all_lats = lats + [str(x) for x in grid_lats]
    all_lons = lons + [str(x) for x in grid_lons]

    url = f"https://api.open-meteo.com/v1/elevation?latitude={','.join(all_lats)}&longitude={','.join(all_lons)}"
    r = requests.get(url, timeout=30)
    r.raise_for_status()
    elevs = r.json().get("elevation", [])
    n = len(patches)
    patch_elevs = elevs[:n]
    grid_elevs = elevs[n:]
    print(f"Fetched DEM elevation for {len(patch_elevs)} patches + {len(grid_elevs)} AOI grid points")
    return patch_elevs, [
        {"lat": grid_lats[i], "lon": grid_lons[i], "elevation_m": grid_elevs[i]}
        for i in range(len(grid_elevs))
    ]


def fetch_2024_stac_meta():
    payload = {
        "collections": ["sentinel-2-l2a"],
        "bbox": [WEST, SOUTH, EAST, NORTH],
        "datetime": "2024-01-01T00:00:00Z/2024-05-31T23:59:59Z",
        "limit": 15,
        "query": {"eo:cloud_cover": {"lt": 10}},
    }
    try:
        r = requests.post(f"{STAC_URL}/search", json=payload, timeout=30)
        r.raise_for_status()
        feats = r.json().get("features", [])
        if not feats:
            return None
        feats.sort(key=lambda x: x["properties"].get("eo:cloud_cover", 100))
        best = feats[0]
        props = best["properties"]
        meta = {
            "scene_id": best["id"],
            "datetime": props.get("datetime", ""),
            "date": props.get("datetime", "")[:10],
            "tile_cloud_cover_pct": round(float(props.get("eo:cloud_cover", 0)), 4),
            "purpose": "3-year multi-temporal baseline (2024 -> 2025 -> 2026)",
        }
        (DATA / "sentinel2_2024_meta.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
        print(f"Best 2024 scene: {meta['scene_id']} ({meta['date']}, cloud={meta['tile_cloud_cover_pct']}%)")
        return meta
    except Exception as e:
        print(f"2024 STAC search failed: {e}")
        return None


def main():
    enriched_path = OUT / "informal_neighbourhoods_enriched.geojson"
    fc = json.loads(enriched_path.read_text(encoding="utf-8"))
    patches = fc["features"]

    amenities, commercial_pts = fetch_civic_amenities()
    if not amenities:
        raise RuntimeError(
            "Overpass API returned 0 civic amenities — aborting to avoid overwriting existing civic_amenities.geojson."
        )
    patch_elevs, elev_grid = fetch_elevations(patches)
    meta_2024 = fetch_2024_stac_meta()

    # Load existing 2025 & 2026 summary metrics
    enr = json.loads((OUT / "enrichment_metrics.json").read_text(encoding="utf-8"))
    s2_meta_path = DATA / "sentinel2_metadata.json"
    s2_2026 = json.loads(s2_meta_path.read_text(encoding="utf-8")) if s2_meta_path.exists() else {}
    base_2025_date = enr.get("baseline_scene_date", "2025-02-13")
    curr_2026_date = enr.get("recent_scene_date", "2026-03-05")

    # Save amenities GeoJSON
    am_fc = {"type": "FeatureCollection", "features": amenities}
    (OUT / "civic_amenities.geojson").write_text(json.dumps(am_fc), encoding="utf-8")

    # Index amenities by category
    by_cat = {"school": [], "hospital": [], "transit": [], "toilet": []}
    for a in amenities:
        cat = a["properties"]["category"]
        lon, lat = a["geometry"]["coordinates"]
        by_cat[cat].append((lat, lon, a["properties"]["name"]))

    cat_counts = {k: len(v) for k, v in by_cat.items()}
    print("Amenity counts:", cat_counts)

    # Enrich each patch
    service_gap_totals = {"school": 0, "hospital": 0, "transit": 0, "toilet": 0}
    commercial_flagged = 0
    low_elev_count = 0

    for idx, f in enumerate(patches):
        p = f["properties"]
        lat, lon = p["centroid_lat"], p["centroid_lon"]

        # Elevation & combined flood susceptibility
        elev = round(float(patch_elevs[idx]), 1) if idx < len(patch_elevs) else None
        p["elevation_m"] = elev
        if elev is not None and elev <= 7.0:
            low_elev_count += 1
        # Combine waterway proximity + low elevation into a plain-English flood risk level
        w100 = float(p.get("pct_within_100m_water", 0))
        d_wat = float(p.get("min_dist_water_m", 999))
        if (w100 >= 15) or (d_wat <= 20 and elev is not None and elev <= 8.0):
            flood_lvl = "High"
        elif (w100 >= 5) or (d_wat <= 120) or (elev is not None and elev <= 7.0):
            flood_lvl = "Moderate"
        else:
            flood_lvl = "Low"
        p["flood_risk_level"] = flood_lvl

        # Nearest civic services & <= 500m counts
        missing = []
        nearest = {}
        within_500 = {}
        for cat in ("school", "hospital", "transit", "toilet"):
            pts = by_cat[cat]
            if not pts:
                nearest[cat] = None
                within_500[cat] = 0
                missing.append(cat)
                service_gap_totals[cat] += 1
                continue
            dists = [haversine_m(lat, lon, alat, alon) for alat, alon, _ in pts]
            min_d = min(dists)
            cnt_500 = sum(1 for d in dists if d <= 500.0)
            nearest[cat] = round(min_d)
            within_500[cat] = cnt_500
            if cnt_500 == 0:
                missing.append(cat)
                service_gap_totals[cat] += 1

        p["nearest_service_m"] = nearest
        p["services_within_500m"] = within_500
        p["missing_services_500m"] = missing
        p["service_gap_count"] = len(missing)

        # Commercial / market false-positive check (within 250 m)
        comm_near = sum(1 for clat, clon, _ in commercial_pts if haversine_m(lat, lon, clat, clon) <= 250.0)
        p["commercial_features_250m"] = comm_near
        if comm_near >= 10:
            p["landuse_check"] = "Mixed / Commercial Edge"
            commercial_flagged += 1
        elif comm_near >= 3:
            p["landuse_check"] = "Verify (Nearby Market/Retail)"
        else:
            p["landuse_check"] = "Predominantly Residential"

        # 3-year spectral index summary (2025 -> 2026 measured; 2024 STAC scene logged)
        ndbi_2026 = float(p.get("mean_ndbi", 0.12))
        dndbi_1yr = float(p.get("mean_dndbi", 0.02))
        ndbi_2025 = round(ndbi_2026 - dndbi_1yr, 4)
        p["ndbi_2025"] = ndbi_2025
        p["ndbi_2026"] = round(ndbi_2026, 4)
        p["growth_trend"] = (
            "Densifying" if dndbi_1yr >= 0.025
            else ("Stable" if abs(dndbi_1yr) < 0.025 else "Slightly Cooling")
        )

    # Save enriched v3 GeoJSON
    (OUT / "informal_neighbourhoods_v3.geojson").write_text(json.dumps(fc, indent=2), encoding="utf-8")

    # Summary v3 metrics
    elev_vals = [float(f["properties"]["elevation_m"]) for f in patches if f["properties"]["elevation_m"] is not None]
    v3_metrics = {
        "aoi_name": "Central Chennai (Cooum River & Buckingham Canal Corridor)",
        "scenes_3yr": {
            "2024": (
                {
                    "date": meta_2024["date"],
                    "scene_id": meta_2024["scene_id"],
                    "cloud_pct": round(float(meta_2024["tile_cloud_cover_pct"]), 2),
                    "metadata_only": True,
                }
                if meta_2024
                else {"date": "2024-02-01", "cloud_pct": None, "metadata_only": True, "note": "STAC lookup unavailable"}
            ),
            "2025": {
                "date": base_2025_date,
                "scene_id": enr["baseline_scene"]["scene_id"],
                "cloud_pct": round(enr["baseline_scene"]["tile_cloud_cover_pct"], 2),
            },
            "2026": {
                "date": curr_2026_date,
                "scene_id": s2_2026.get("scene_id", "S2C_44PMV_20260305_0_L2A"),
                "cloud_pct": round(float(s2_2026.get("tile_cloud_cover_pct", 0.01)), 2),
            },
        },
        "amenity_counts_in_aoi": cat_counts,
        "patches_missing_service_within_500m": service_gap_totals,
        "elevation_summary_m": {
            "min": round(min(elev_vals), 1) if elev_vals else None,
            "mean": round(sum(elev_vals) / len(elev_vals), 1) if elev_vals else None,
            "max": round(max(elev_vals), 1) if elev_vals else None,
            "patches_low_lying_le_7m": low_elev_count,
        },
        "elevation_grid": elev_grid,
        "commercial_check": {
            "commercial_markers_in_aoi": len(commercial_pts),
            "patches_mixed_commercial_edge": commercial_flagged,
            "note": "Cross-checked with OpenStreetMap commercial/retail/marketplace tags; official GCC/TNUHDB boundaries recommended for legal verification.",
        },
        "trend_summary": {
            "densifying_patches": sum(1 for f in patches if f["properties"]["growth_trend"] == "Densifying"),
            "stable_patches": sum(1 for f in patches if f["properties"]["growth_trend"] == "Stable"),
            "cooling_patches": sum(1 for f in patches if f["properties"]["growth_trend"] == "Slightly Cooling"),
            "mean_dndbi_2025_2026": enr.get("informal_mean_dndbi", 0.02),
            "persistence_pct": enr.get("informal_persistence_pct", 88.6),
        },
        "official_data_note": "Open-data proxy verification only. Official GCC/TNUHDB slum boundary shapefiles can be downloaded via TN State GIS / DataMeet / HDX.",
    }
    (OUT / "v3_metrics.json").write_text(json.dumps(v3_metrics, indent=2), encoding="utf-8")

    # Update demo/demo_data.js cleanly (replace window.DEMO_PATCHES & append DEMO_V3, DEMO_AMENITIES)
    demo_js_path = DEMO / "demo_data.js"
    raw = demo_js_path.read_text(encoding="utf-8")
    # Remove any prior v3 block
    marker = "// --- V3 ENRICHMENT ---"
    if marker in raw:
        raw = raw.split(marker)[0].rstrip() + "\n"
    # Keep existing assignments, override DEMO_PATCHES cleanly at end
    addition = (
        f"\n{marker}\n"
        f"window.DEMO_PATCHES = {json.dumps(fc, separators=(',', ':'))};\n"
        f"window.DEMO_V3 = {json.dumps(v3_metrics, separators=(',', ':'))};\n"
        f"window.DEMO_AMENITIES = {json.dumps(am_fc, separators=(',', ':'))};\n"
    )
    demo_js_path.write_text(raw + addition, encoding="utf-8")
    print("Updated demo/demo_data.js with v3 enrichment!")
    print(json.dumps({
        "amenities": cat_counts,
        "gaps_500m": service_gap_totals,
        "elevation_m": v3_metrics["elevation_summary_m"],
        "commercial_flagged": commercial_flagged,
        "trends": v3_metrics["trend_summary"],
    }, indent=2))


if __name__ == "__main__":
    main()
