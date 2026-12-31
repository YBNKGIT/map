"""Fetch the 2024 Sentinel-2 L2A scene (preferring S2B_44PMV_20240330_0_L2A)
over the exact same 402x402 EPSG:32644 Central Chennai AOI grid as
data/sentinel2_chennai_aoi.tif for 3-year spectral trend analysis (2024 -> 2025 -> 2026).
"""

import json

import numpy as np
import rasterio
from rasterio.enums import Resampling
from rasterio.warp import reproject
import requests

from config import AOI_BBOX_WGS84, DATA_DIR, STAC_COLLECTION, STAC_URL, TARGET_CRS

BANDS = ["blue", "green", "red", "nir", "swir16", "swir22"]
PREFERRED_SCENE_ID = "S2B_44PMV_20240330_0_L2A"


def read_band_to_grid(href, dst_crs, dst_transform, dst_shape, resampling=Resampling.bilinear):
    with rasterio.Env(
        GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR",
        CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".tif,.tiff",
        VSI_CACHE=True,
    ):
        with rasterio.open(href) as src:
            dst = np.zeros(dst_shape, dtype=np.float32)
            reproject(
                source=rasterio.band(src, 1),
                destination=dst,
                src_transform=src.transform,
                src_crs=src.crs,
                dst_transform=dst_transform,
                dst_crs=dst_crs,
                resampling=resampling,
            )
            return dst


def valid_fraction(item, dst_crs, transform, shape):
    scl = read_band_to_grid(item["assets"]["scl"]["href"], dst_crs, transform, shape, Resampling.nearest)
    valid = np.isin(scl.astype(np.int32), [2, 4, 5, 6, 7])
    return float(valid.mean())


def main():
    # Use the exact transform, CRS, shape & profile of the primary 2026-03-05 scene
    with rasterio.open(DATA_DIR / "sentinel2_chennai_aoi.tif") as ref:
        transform = ref.transform
        crs = ref.crs
        h, w = ref.height, ref.width
        profile = ref.profile.copy()

    print(f"Reference grid: {w}x{h}, CRS={crs}")

    selected = None
    best_valid = -1.0

    # 1. Try the exact preferred 2024 scene first
    try:
        item_url = f"{STAC_URL}/collections/{STAC_COLLECTION}/items/{PREFERRED_SCENE_ID}"
        print(f"Fetching preferred 2024 scene metadata: {PREFERRED_SCENE_ID} ...")
        r = requests.get(item_url, timeout=30)
        if r.status_code == 200:
            item = r.json()
            vf = valid_fraction(item, crs, transform, (h, w))
            cc = item["properties"].get("eo:cloud_cover", -1.0)
            print(f"  Preferred {PREFERRED_SCENE_ID}: cloud={cc:.2f}%, valid={vf*100:.2f}%")
            if vf >= 0.90:
                selected = item
                best_valid = vf
        else:
            print(f"  Preferred scene HTTP {r.status_code}; falling back to STAC search.")
    except Exception as e:
        print(f"  Preferred scene lookup failed ({e}); falling back to STAC search.")

    # 2. Fallback: search dry-season 2024 scenes on Earth Search STAC
    if selected is None:
        payload = {
            "collections": [STAC_COLLECTION],
            "bbox": AOI_BBOX_WGS84,
            "datetime": "2024-01-01T00:00:00Z/2024-05-31T23:59:59Z",
            "query": {"eo:cloud_cover": {"lt": 15.0}},
            "limit": 30,
        }
        print("Searching STAC for best dry-season 2024 scene (2024-01 to 2024-05) ...")
        resp = requests.post(f"{STAC_URL}/search", json=payload, timeout=30)
        resp.raise_for_status()
        feats = resp.json().get("features", [])
        if not feats:
            raise RuntimeError("No 2024 Sentinel-2 scene found.")

        def score(it):
            dt = it["properties"].get("datetime", "")
            month = int(dt[5:7]) if len(dt) >= 7 else 0
            season_pen = 0 if month in (2, 3, 4) else (1 if month in (1, 5) else 2)
            cc = it["properties"].get("eo:cloud_cover", 100.0)
            return (season_pen, cc)

        feats.sort(key=score)
        print("Top 5 2024 candidates:")
        for it in feats[:5]:
            p = it["properties"]
            print(f"  - {it['id']} | date={p.get('datetime','')[:10]} | cloud={p.get('eo:cloud_cover',-1):.2f}%")

        for it in feats[:5]:
            vf = valid_fraction(it, crs, transform, (h, w))
            print(f"  Checking {it['id']}: valid={vf*100:.2f}%")
            if vf > best_valid:
                best_valid = vf
                selected = it
            if vf >= 0.96:
                break

    dt_str = selected["properties"].get("datetime", "")
    print(f"\nSelected 2024 scene: {selected['id']} | date={dt_str[:10]} ({best_valid*100:.2f}% valid)")

    stack = []
    for b in BANDS:
        print(f"  Downloading '{b}' ...")
        arr = read_band_to_grid(selected["assets"][b]["href"], crs, transform, (h, w), Resampling.bilinear)
        if float(np.nanmedian(arr)) > 5.0:
            arr = arr * 0.0001
        stack.append(np.clip(arr, 0.0, 1.0).astype(np.float32))

    out_tif = DATA_DIR / "sentinel2_chennai_2024.tif"
    profile.update(count=len(BANDS), dtype="float32")
    with rasterio.open(out_tif, "w", **profile) as dst:
        dst.write(np.stack(stack, axis=0))
        dst.descriptions = tuple(BANDS)

    meta = {
        "scene_id": selected["id"],
        "datetime": dt_str,
        "date": dt_str[:10],
        "tile_cloud_cover_pct": selected["properties"].get("eo:cloud_cover"),
        "aoi_valid_fraction_pct": round(best_valid * 100, 2),
        "width": w,
        "height": h,
        "crs": str(crs),
        "bands": BANDS,
        "purpose": "3-year multi-temporal baseline (2024 -> 2025 -> 2026)",
    }
    meta_path = DATA_DIR / "sentinel2_2024_meta.json"
    meta_path.write_text(json.dumps(meta, indent=2), encoding="utf-8")
    print(f"Saved: {out_tif} ({out_tif.stat().st_size} bytes)")
    print(f"Updated: {meta_path}")


if __name__ == "__main__":
    main()
