"""Fetch a second cloud-free Sentinel-2 L2A scene (from ~1 year earlier) over the exact
same Central Chennai AOI grid to analyze spectral persistence & temporal stability.
"""

import json

import numpy as np
import rasterio
from rasterio.enums import Resampling
from rasterio.warp import reproject
import requests

from config import AOI_BBOX_WGS84, DATA_DIR, STAC_COLLECTION, STAC_URL, TARGET_CRS

BANDS = ["blue", "green", "red", "nir", "swir16", "swir22"]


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


def main():
    # Use the exact transform & shape of the primary 2026-03-05 scene
    with rasterio.open(DATA_DIR / "sentinel2_chennai_aoi.tif") as ref:
        transform = ref.transform
        h, w = ref.height, ref.width
        profile = ref.profile.copy()

    payload = {
        "collections": [STAC_COLLECTION],
        "bbox": AOI_BBOX_WGS84,
        "datetime": "2024-01-01T00:00:00Z/2025-05-31T23:59:59Z",
        "query": {"eo:cloud_cover": {"lt": 15.0}},
        "limit": 30,
    }
    print("Searching STAC for baseline comparison scene (2024-01 to 2025-05) ...")
    resp = requests.post(f"{STAC_URL}/search", json=payload, timeout=30)
    resp.raise_for_status()
    feats = resp.json().get("features", [])
    if not feats:
        raise RuntimeError("No baseline Sentinel-2 scene found.")

    # Prefer dry-season (Feb–Apr) matching our March 2026 scene with lowest cloud cover
    def score(item):
        dt = item["properties"].get("datetime", "")
        month = int(dt[5:7]) if len(dt) >= 7 else 0
        season_pen = 0 if month in (2, 3, 4) else (1 if month in (1, 5) else 2)
        cc = item["properties"].get("eo:cloud_cover", 100.0)
        return (season_pen, cc)

    feats.sort(key=score)
    print("Top 5 baseline candidates:")
    for it in feats[:5]:
        p = it["properties"]
        print(f"  - {it['id']} | date={p.get('datetime','')[:10]} | cloud={p.get('eo:cloud_cover',-1):.2f}%")

    selected = None
    best_valid = -1.0
    for it in feats[:4]:
        scl = read_band_to_grid(it["assets"]["scl"]["href"], TARGET_CRS, transform, (h, w), Resampling.nearest)
        valid = np.isin(scl.astype(np.int32), [2, 4, 5, 6, 7])
        vf = float(valid.mean())
        print(f"  Checking {it['id']}: valid={vf*100:.2f}%")
        if vf > best_valid:
            best_valid = vf
            selected = it
        if vf >= 0.96:
            break

    print(f"\nSelected baseline scene: {selected['id']} ({best_valid*100:.2f}% valid)")
    stack = []
    for b in BANDS:
        print(f"  Downloading '{b}' ...")
        arr = read_band_to_grid(selected["assets"][b]["href"], TARGET_CRS, transform, (h, w), Resampling.bilinear)
        if float(np.nanmedian(arr)) > 5.0:
            arr = arr * 0.0001
        stack.append(np.clip(arr, 0.0, 1.0).astype(np.float32))

    out_tif = DATA_DIR / "sentinel2_chennai_baseline.tif"
    with rasterio.open(out_tif, "w", **profile) as dst:
        dst.write(np.stack(stack, axis=0))
        dst.descriptions = tuple(BANDS)

    meta = {
        "scene_id": selected["id"],
        "datetime": selected["properties"].get("datetime"),
        "tile_cloud_cover_pct": selected["properties"].get("eo:cloud_cover"),
        "aoi_valid_fraction_pct": round(best_valid * 100, 2),
        "purpose": "Multi-temporal persistence & stability verification",
    }
    (DATA_DIR / "sentinel2_baseline_meta.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    print(f"Saved: {out_tif}")


if __name__ == "__main__":
    main()
