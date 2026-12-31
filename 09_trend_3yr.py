"""Compute REAL measured 3-year Sentinel-2 spectral trends (2024 -> 2025 -> 2026)
across the 35 patches in outputs/informal_neighbourhoods_v3.geojson and the
informal-class mask (class 3) in outputs/classification_map.tif.

Outputs:
  - outputs/trend_3yr.json
  - web/public/outputs/trend_3yr.json
"""

import json
import shutil
from pathlib import Path

import numpy as np
import rasterio
from rasterio.features import geometry_mask
from shapely.geometry import shape
from shapely.ops import transform as shp_transform
from pyproj import Transformer

from config import BASE_DIR, CLASSES, DATA_DIR, OUTPUT_DIR, TARGET_CRS

WEB_OUTPUTS_DIR = BASE_DIR / "web" / "public" / "outputs"


def safe_nd(a: np.ndarray, b: np.ndarray) -> np.ndarray:
    denom = a + b
    out = np.zeros_like(a, dtype=np.float32)
    valid = np.abs(denom) > 1e-6
    out[valid] = (a[valid] - b[valid]) / denom[valid]
    return out


def load_s2_indices(tif_path: Path):
    with rasterio.open(tif_path) as src:
        arr = src.read().astype(np.float32)  # (6, H, W): blue, green, red, nir, swir16, swir22
        meta = {
            "width": src.width,
            "height": src.height,
            "crs": str(src.crs),
            "transform": tuple(src.transform),
        }
    red = arr[2]
    nir = arr[3]
    swir16 = arr[4]
    ndvi = safe_nd(nir, red)
    ndbi = safe_nd(swir16, nir)
    return ndvi, ndbi, meta


def classify_trend_3yr(dndbi_24_26: float, dndbi_24_25: float, dndbi_25_26: float) -> str:
    if dndbi_24_26 >= 0.025:
        if dndbi_24_25 > -0.005 and dndbi_25_26 > -0.005:
            return "Steadily Densifying"
        return "Densifying"
    if dndbi_24_26 <= -0.025:
        return "Cooling / Greening"
    return "Stable"


def classify_trend_1yr(dndbi_25_26: float) -> str:
    if dndbi_25_26 >= 0.025:
        return "Densifying"
    if abs(dndbi_25_26) < 0.025:
        return "Stable"
    return "Slightly Cooling"


def summarize_mask(
    mask: np.ndarray,
    ndvi_24, ndvi_25, ndvi_26,
    ndbi_24, ndbi_25, ndbi_26,
    dndvi_24_25, dndvi_25_26, dndvi_24_26,
    dndbi_24_25, dndbi_25_26, dndbi_24_26,
    pers_24_25, pers_25_26, pers_24_26, pers_3yr,
):
    n = int(mask.sum())
    if n == 0:
        return None

    m_ndvi_24 = round(float(np.nanmean(ndvi_24[mask])), 4)
    m_ndvi_25 = round(float(np.nanmean(ndvi_25[mask])), 4)
    m_ndvi_26 = round(float(np.nanmean(ndvi_26[mask])), 4)

    m_ndbi_24 = round(float(np.nanmean(ndbi_24[mask])), 4)
    m_ndbi_25 = round(float(np.nanmean(ndbi_25[mask])), 4)
    m_ndbi_26 = round(float(np.nanmean(ndbi_26[mask])), 4)

    m_dndvi_24_25 = round(float(np.nanmean(dndvi_24_25[mask])), 4)
    m_dndvi_25_26 = round(float(np.nanmean(dndvi_25_26[mask])), 4)
    m_dndvi_24_26 = round(float(np.nanmean(dndvi_24_26[mask])), 4)

    m_dndbi_24_25 = round(float(np.nanmean(dndbi_24_25[mask])), 4)
    m_dndbi_25_26 = round(float(np.nanmean(dndbi_25_26[mask])), 4)
    m_dndbi_24_26 = round(float(np.nanmean(dndbi_24_26[mask])), 4)

    p_24_25 = round(float(pers_24_25[mask].mean()) * 100.0, 2)
    p_25_26 = round(float(pers_25_26[mask].mean()) * 100.0, 2)
    p_24_26 = round(float(pers_24_26[mask].mean()) * 100.0, 2)
    p_3yr = round(float(pers_3yr[mask].mean()) * 100.0, 2)

    return {
        "pixel_count": n,
        "mean_ndvi_2024": m_ndvi_24,
        "mean_ndvi_2025": m_ndvi_25,
        "mean_ndvi_2026": m_ndvi_26,
        "mean_ndbi_2024": m_ndbi_24,
        "mean_ndbi_2025": m_ndbi_25,
        "mean_ndbi_2026": m_ndbi_26,
        "ndvi_series": [m_ndvi_24, m_ndvi_25, m_ndvi_26],
        "ndbi_series": [m_ndbi_24, m_ndbi_25, m_ndbi_26],
        "dndvi_2024_2025": m_dndvi_24_25,
        "dndvi_2025_2026": m_dndvi_25_26,
        "dndvi_2024_2026": m_dndvi_24_26,
        "dndbi_2024_2025": m_dndbi_24_25,
        "dndbi_2025_2026": m_dndbi_25_26,
        "dndbi_2024_2026": m_dndbi_24_26,
        "persistence_2024_2025_pct": p_24_25,
        "persistence_2025_2026_pct": p_25_26,
        "persistence_2024_2026_pct": p_24_26,
        "persistence_3yr_pct": p_3yr,
        "trend_label": classify_trend_3yr(m_dndbi_24_26, m_dndbi_24_25, m_dndbi_25_26),
        "trend_1yr_label": classify_trend_1yr(m_dndbi_25_26),
    }


def main():
    p_2024 = DATA_DIR / "sentinel2_chennai_2024.tif"
    p_2025 = DATA_DIR / "sentinel2_chennai_baseline.tif"
    p_2026 = DATA_DIR / "sentinel2_chennai_aoi.tif"
    p_cls = OUTPUT_DIR / "classification_map.tif"
    p_geojson = OUTPUT_DIR / "informal_neighbourhoods_v3.geojson"

    for p in (p_2024, p_2025, p_2026, p_cls, p_geojson):
        if not p.exists():
            raise FileNotFoundError(f"Missing required input: {p}")

    ndvi_24, ndbi_24, g24 = load_s2_indices(p_2024)
    ndvi_25, ndbi_25, g25 = load_s2_indices(p_2025)
    ndvi_26, ndbi_26, g26 = load_s2_indices(p_2026)

    assert g24 == g25 == g26, f"Grid mismatch across S2 scenes: {g24} vs {g25} vs {g26}"

    with rasterio.open(p_cls) as src:
        cls_arr = src.read(1)
        cls_transform = src.transform
        cls_crs = src.crs
        cls_shape = (src.height, src.width)
        assert (src.width, src.height) == (g26["width"], g26["height"]), "Classification shape mismatch"
        assert str(cls_crs) == g26["crs"], "Classification CRS mismatch"

    # Load scene metadata
    meta_24 = json.loads((DATA_DIR / "sentinel2_2024_meta.json").read_text(encoding="utf-8"))
    meta_25 = json.loads((DATA_DIR / "sentinel2_baseline_meta.json").read_text(encoding="utf-8"))
    meta_26 = json.loads((DATA_DIR / "sentinel2_metadata.json").read_text(encoding="utf-8"))

    # Compute differences
    dndvi_24_25 = ndvi_25 - ndvi_24
    dndvi_25_26 = ndvi_26 - ndvi_25
    dndvi_24_26 = ndvi_26 - ndvi_24

    dndbi_24_25 = ndbi_25 - ndbi_24
    dndbi_25_26 = ndbi_26 - ndbi_25
    dndbi_24_26 = ndbi_26 - ndbi_24

    # Persistence criterion matching 06_enrich_analysis.py: |dNDBI| < 0.08 & |dNDVI| < 0.10
    pers_24_25 = (np.abs(dndbi_24_25) < 0.08) & (np.abs(dndvi_24_25) < 0.10)
    pers_25_26 = (np.abs(dndbi_25_26) < 0.08) & (np.abs(dndvi_25_26) < 0.10)
    pers_24_26 = (np.abs(dndbi_24_26) < 0.08) & (np.abs(dndvi_24_26) < 0.10)
    pers_3yr = pers_24_25 & pers_25_26

    arrays = (
        ndvi_24, ndvi_25, ndvi_26,
        ndbi_24, ndbi_25, ndbi_26,
        dndvi_24_25, dndvi_25_26, dndvi_24_26,
        dndbi_24_25, dndbi_25_26, dndbi_24_26,
        pers_24_25, pers_25_26, pers_24_26, pers_3yr,
    )

    # Informal class (class 3) overall mask
    inf_mask = cls_arr == 3
    overall_inf = summarize_mask(inf_mask, *arrays)

    # By-class summary (0..3)
    by_class = {}
    for cid, cname in CLASSES.items():
        cmask = cls_arr == cid
        if cmask.any():
            stats = summarize_mask(cmask, *arrays)
            stats["class_name"] = cname
            by_class[str(cid)] = stats

    # Per-patch metrics across the 35 informal neighbourhood polygons
    gj = json.loads(p_geojson.read_text(encoding="utf-8"))
    to_utm = Transformer.from_crs("EPSG:4326", TARGET_CRS, always_xy=True).transform

    patch_results = []
    for feat in gj["features"]:
        props = feat["properties"]
        geom_wgs = shape(feat["geometry"])
        geom_utm = shp_transform(to_utm, geom_wgs)
        pmask = geometry_mask([geom_utm], out_shape=cls_shape, transform=cls_transform, invert=True)
        stats = summarize_mask(pmask, *arrays)
        if stats is None:
            print(f"  WARNING: patch {props.get('patch_id')} had 0 raster pixels!")
            continue
        rec = {
            "patch_id": props.get("patch_id"),
            "nearest_locality": props.get("nearest_locality"),
            "area_ha": props.get("area_ha"),
            "priority_tier": props.get("priority_tier"),
            "priority_score": props.get("priority_score"),
            **stats,
        }
        patch_results.append(rec)

    # Sort by patch_id for deterministic order
    patch_results.sort(key=lambda r: r["patch_id"] or "")

    # Trend label distribution across patches
    trend_counts = {}
    trend_1yr_counts = {}
    for r in patch_results:
        tl = r["trend_label"]
        trend_counts[tl] = trend_counts.get(tl, 0) + 1
        t1 = r["trend_1yr_label"]
        trend_1yr_counts[t1] = trend_1yr_counts.get(t1, 0) + 1

    out = {
        "years": [2024, 2025, 2026],
        "method": "Measured per-pixel Sentinel-2 L2A spectral indices (NDVI, NDBI) on exact 402x402 EPSG:32644 grid",
        "persistence_rule": "|dNDBI| < 0.08 and |dNDVI| < 0.10",
        "trend_rule_3yr": {
            "Steadily Densifying": "dNDBI_2024_2026 >= 0.025 and both step changes > -0.005",
            "Densifying": "dNDBI_2024_2026 >= 0.025",
            "Stable": "|dNDBI_2024_2026| < 0.025",
            "Cooling / Greening": "dNDBI_2024_2026 <= -0.025",
        },
        "scenes": {
            "2024": {
                "scene_id": meta_24.get("scene_id"),
                "date": meta_24.get("date") or meta_24.get("datetime", "")[:10],
                "tile_cloud_cover_pct": meta_24.get("tile_cloud_cover_pct"),
                "aoi_valid_fraction_pct": meta_24.get("aoi_valid_fraction_pct"),
            },
            "2025": {
                "scene_id": meta_25.get("scene_id"),
                "date": meta_25.get("datetime", "")[:10],
                "tile_cloud_cover_pct": meta_25.get("tile_cloud_cover_pct"),
                "aoi_valid_fraction_pct": meta_25.get("aoi_valid_fraction_pct"),
            },
            "2026": {
                "scene_id": meta_26.get("scene_id"),
                "date": meta_26.get("datetime", "")[:10],
                "tile_cloud_cover_pct": meta_26.get("tile_cloud_cover_pct"),
                "aoi_valid_fraction_pct": meta_26.get("aoi_valid_fraction_pct"),
            },
        },
        "grid": {
            "width": g26["width"],
            "height": g26["height"],
            "crs": g26["crs"],
        },
        "informal_class_overall": overall_inf,
        "by_class": by_class,
        "patch_count": len(patch_results),
        "trend_counts": trend_counts,
        "trend_1yr_counts": trend_1yr_counts,
        "patches": patch_results,
    }

    out_path = OUTPUT_DIR / "trend_3yr.json"
    out_path.write_text(json.dumps(out, indent=2), encoding="utf-8")

    WEB_OUTPUTS_DIR.mkdir(parents=True, exist_ok=True)
    web_path = WEB_OUTPUTS_DIR / "trend_3yr.json"
    shutil.copy2(out_path, web_path)

    print(f"Saved: {out_path} ({out_path.stat().st_size} bytes)")
    print(f"Copied: {web_path} ({web_path.stat().st_size} bytes)")
    print("\nInformal class (class 3) 3-year trend:")
    print(json.dumps(overall_inf, indent=2))
    print(f"\nPatches processed: {len(patch_results)}")
    print(f"3-yr trend counts: {trend_counts}")
    print(f"1-yr (2025->2026) trend counts: {trend_1yr_counts}")


if __name__ == "__main__":
    main()
