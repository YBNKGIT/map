"""Fetch cloud-free Sentinel-2 L2A imagery over the Chennai AOI via AWS Earth Search STAC.

Reads only the AOI window directly from Cloud-Optimized GeoTIFFs (COGs) via HTTP range
requests—no API key required and no huge full-tile downloads.
"""

import json
import sys
from pathlib import Path

import numpy as np
import pyproj
import rasterio
from rasterio.enums import Resampling
from rasterio.transform import from_bounds
from rasterio.warp import reproject, transform_bounds
import requests

from config import (
    AOI_BBOX_WGS84,
    DATA_DIR,
    DATE_RANGE,
    MAX_CLOUD_COVER,
    PIXEL_SIZE_M,
    STAC_COLLECTION,
    STAC_URL,
    TARGET_CRS,
)

# Band mapping in AWS Earth Search sentinel-2-l2a items
BANDS = {
    "blue": "blue",       # B02 (10m)
    "green": "green",     # B03 (10m)
    "red": "red",         # B04 (10m)
    "nir": "nir",         # B08 (10m)
    "swir16": "swir16",   # B11 (20m -> resampled to 10m)
    "swir22": "swir22",   # B12 (20m -> resampled to 10m)
    "scl": "scl",         # Scene Classification Layer (20m -> nearest 10m)
}


def compute_target_grid():
    """Return (utm_bounds, transform, width, height) in TARGET_CRS."""
    west, south, east, north = transform_bounds(
        "EPSG:4326", TARGET_CRS, *AOI_BBOX_WGS84, densify_pts=21
    )
    width = int(round((east - west) / PIXEL_SIZE_M))
    height = int(round((north - south) / PIXEL_SIZE_M))
    # Snap east/north to exact multiple of PIXEL_SIZE_M
    east = west + width * PIXEL_SIZE_M
    north = south + height * PIXEL_SIZE_M
    transform = from_bounds(west, south, east, north, width, height)
    area_km2 = (width * height * (PIXEL_SIZE_M ** 2)) / 1e6
    return (west, south, east, north), transform, width, height, area_km2


def search_best_scene():
    """Search AWS Earth Search STAC for lowest cloud-cover Sentinel-2 L2A scenes."""
    payload = {
        "collections": [STAC_COLLECTION],
        "bbox": AOI_BBOX_WGS84,
        "datetime": DATE_RANGE,
        "query": {"eo:cloud_cover": {"lt": MAX_CLOUD_COVER}},
        "limit": 30,
    }
    print(f"Querying STAC API: {STAC_URL}/search ...")
    resp = requests.post(f"{STAC_URL}/search", json=payload, timeout=30)
    resp.raise_for_status()
    features = resp.json().get("features", [])
    if not features:
        raise RuntimeError(
            f"No Sentinel-2 L2A scenes found for {DATE_RANGE} with cloud < {MAX_CLOUD_COVER}%"
        )

    # Sort by cloud cover ascending, preferring scenes with all required bands
    def score(item):
        assets = item.get("assets", {})
        has_all = all(k in assets for k in BANDS.values())
        cc = item.get("properties", {}).get("eo:cloud_cover", 100.0)
        return (0 if has_all else 1, cc)

    features.sort(key=score)
    print(f"Found {len(features)} candidate scenes. Top 5:")
    for item in features[:5]:
        props = item["properties"]
        print(
            f"  - {item['id']} | date={props.get('datetime','')[:10]} | "
            f"cloud={props.get('eo:cloud_cover', -1):.2f}%"
        )
    return features[:3]


def read_band_to_grid(href, dst_crs, dst_transform, dst_shape, resampling=Resampling.bilinear):
    """Read and reproject a remote COG band directly into the target AOI grid."""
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
    utm_bounds, transform, width, height, area_km2 = compute_target_grid()
    print(f"AOI Grid ({TARGET_CRS}): {width} x {height} px @ {PIXEL_SIZE_M}m = {area_km2:.2f} sq. km")

    candidates = search_best_scene()
    selected = None
    best_valid_frac = -1.0
    best_stack = None
    best_scl = None

    for item in candidates:
        assets = item["assets"]
        print(f"\nChecking AOI cloud mask for {item['id']} ...")
        scl = read_band_to_grid(
            assets["scl"]["href"], TARGET_CRS, transform, (height, width), Resampling.nearest
        )
        # Valid Sentinel-2 SCL classes:
        # 2=dark/shadow, 4=vegetation, 5=bare/not vegetated, 6=water, 7=unclassified
        # Exclude: 0=no data, 1=saturated/defective, 3=cloud shadow, 8=cloud med, 9=cloud high, 10=thin cirrus
        valid = np.isin(scl.astype(np.int32), [2, 4, 5, 6, 7])
        valid_frac = float(valid.mean())
        print(f"  AOI clear/valid pixels: {valid_frac * 100:.2f}%")
        if valid_frac > best_valid_frac:
            best_valid_frac = valid_frac
            selected = item
            best_scl = scl.astype(np.uint8)
        if valid_frac >= 0.97:
            break

    if selected is None:
        raise RuntimeError("Could not read any Sentinel-2 scene.")

    print(f"\nSelected scene: {selected['id']} (AOI valid fraction: {best_valid_frac*100:.2f}%)")
    assets = selected["assets"]
    band_names = ["blue", "green", "red", "nir", "swir16", "swir22"]
    stack = []
    for bname in band_names:
        print(f"  Downloading AOI window for band '{bname}' ...")
        arr = read_band_to_grid(
            assets[BANDS[bname]]["href"],
            TARGET_CRS,
            transform,
            (height, width),
            Resampling.bilinear,
        )
        # Convert Sentinel-2 L2A surface reflectance DN (0..10000) to float [0, 1]
        # AWS Earth Search COGs store DN values (offset may be 0 or -1000 depending on baseline)
        scale = 1.0
        offset = 0.0
        raster_bands = assets[BANDS[bname]].get("raster:bands", [])
        if raster_bands:
            scale = raster_bands[0].get("scale", 0.0001)
            offset = raster_bands[0].get("offset", 0.0)
        else:
            if np.nanmedian(arr) > 5.0:
                scale = 0.0001
        arr = np.clip(arr * scale + offset, 0.0, 1.0).astype(np.float32)
        stack.append(arr)

    best_stack = np.stack(stack, axis=0)  # (6, H, W)

    out_tif = DATA_DIR / "sentinel2_chennai_aoi.tif"
    profile = {
        "driver": "GTiff",
        "height": height,
        "width": width,
        "count": len(band_names),
        "dtype": "float32",
        "crs": TARGET_CRS,
        "transform": transform,
        "compress": "lzw",
    }
    with rasterio.open(out_tif, "w", **profile) as dst:
        dst.write(best_stack)
        dst.descriptions = tuple(band_names)

    out_scl = DATA_DIR / "sentinel2_chennai_scl.tif"
    scl_profile = profile.copy()
    scl_profile.update({"count": 1, "dtype": "uint8"})
    with rasterio.open(out_scl, "w", **scl_profile) as dst:
        dst.write(best_scl, 1)

    # Save metadata
    meta = {
        "scene_id": selected["id"],
        "datetime": selected["properties"].get("datetime"),
        "tile_cloud_cover_pct": selected["properties"].get("eo:cloud_cover"),
        "aoi_valid_fraction_pct": round(best_valid_frac * 100, 2),
        "platform": selected["properties"].get("platform"),
        "processing_baseline": selected["properties"].get("s2:processing_baseline"),
        "mgrs_tile": selected["properties"].get("grid:code"),
        "aoi_bbox_wgs84": AOI_BBOX_WGS84,
        "target_crs": TARGET_CRS,
        "utm_bounds": list(utm_bounds),
        "width": width,
        "height": height,
        "pixel_size_m": PIXEL_SIZE_M,
        "study_area_sq_km": round(area_km2, 3),
        "bands": band_names,
        "source": f"{STAC_URL} ({STAC_COLLECTION})",
    }
    meta_path = DATA_DIR / "sentinel2_metadata.json"
    meta_path.write_text(json.dumps(meta, indent=2), encoding="utf-8")

    print(f"\nSaved: {out_tif}")
    print(f"Saved: {out_scl}")
    print(f"Saved: {meta_path}")
    print(f"Study area: {area_km2:.3f} sq. km")


if __name__ == "__main__":
    main()
