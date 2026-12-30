"""Enrich Problem Statement 2 with:
1. Multi-temporal Sentinel-2 persistence & stability (Baseline vs. 2026-03-05)
2. Riparian flood-risk exposure buffers (50m, 100m, 200m from Cooum/Buckingham Canal)
3. Composite Civic Intervention Priority Score (0-100) per mapped patch
4. Crisp OSM waterway/railway vector overlays + upgraded web demo data bundle
"""

import json
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from PIL import Image
import pyproj
import rasterio
from rasterio import features as rio_features
from rasterio.warp import transform_bounds
from scipy import ndimage
from shapely.geometry import mapping, shape
from shapely.ops import transform as shp_transform

from config import DATA_DIR, OUTPUT_DIR, PIXEL_SIZE_M, TARGET_CRS

DEMO_DIR = Path(__file__).resolve().parent / "demo"
DEMO_DIR.mkdir(parents=True, exist_ok=True)


def safe_nd(a, b):
    d = a + b
    out = np.zeros_like(a, dtype=np.float32)
    m = np.abs(d) > 1e-6
    out[m] = (a[m] - b[m]) / d[m]
    return np.clip(out, -1.0, 1.0)


def stretch_rgb(r, g, b, p_low=2, p_high=98):
    rgb = np.stack([r, g, b], axis=-1).astype(np.float32)
    out = np.zeros_like(rgb)
    for c in range(3):
        lo, hi = np.nanpercentile(rgb[..., c], [p_low, p_high])
        if hi - lo > 1e-6:
            out[..., c] = np.clip((rgb[..., c] - lo) / (hi - lo), 0.0, 1.0)
    return out


def main():
    # Load primary (2026) and baseline scenes
    with rasterio.open(DATA_DIR / "sentinel2_chennai_aoi.tif") as src:
        s2_now = src.read()
        transform = src.transform
        b = src.bounds
        h, w = src.height, src.width
        extent = [b.left, b.right, b.bottom, b.top]
        wgs_bounds = transform_bounds(TARGET_CRS, "EPSG:4326", b.left, b.bottom, b.right, b.top)
        leaflet_bounds = [[wgs_bounds[1], wgs_bounds[0]], [wgs_bounds[3], wgs_bounds[2]]]

    with rasterio.open(DATA_DIR / "sentinel2_chennai_baseline.tif") as src:
        s2_base = src.read()

    with rasterio.open(OUTPUT_DIR / "classification_map.tif") as src:
        cls_map = src.read(1)

    with rasterio.open(OUTPUT_DIR / "isli_index.tif") as src:
        isli = src.read(1)

    meta_now = json.loads((DATA_DIR / "sentinel2_metadata.json").read_text(encoding="utf-8"))
    meta_base = json.loads((DATA_DIR / "sentinel2_baseline_meta.json").read_text(encoding="utf-8"))
    metrics = json.loads((OUTPUT_DIR / "metrics.json").read_text(encoding="utf-8"))
    patches_gj = json.loads((OUTPUT_DIR / "informal_neighbourhoods.geojson").read_text(encoding="utf-8"))

    # Spectral indices for both dates
    ndvi_now = safe_nd(s2_now[3], s2_now[2])
    ndbi_now = safe_nd(s2_now[4], s2_now[3])
    ndvi_base = safe_nd(s2_base[3], s2_base[2])
    ndbi_base = safe_nd(s2_base[4], s2_base[3])

    dndvi = ndvi_now - ndvi_base
    dndbi = ndbi_now - ndbi_base
    # Persistent built-up: stable spectral signature across ~1 year (|dNDBI| < 0.08 and |dNDVI| < 0.10)
    is_persistent = (np.abs(dndbi) < 0.08) & (np.abs(dndvi) < 0.10)

    # Extract OSM waterways & railways for both raster distance AND lightweight map vectors
    osm_ctx = json.loads((DATA_DIR / "osm_context.geojson").read_text(encoding="utf-8"))
    to_utm = pyproj.Transformer.from_crs("EPSG:4326", TARGET_CRS, always_xy=True).transform
    water_utm = []
    water_wgs = []
    rail_wgs = []

    for f in osm_ctx.get("features", []):
        props = f.get("properties", {})
        geom = f.get("geometry")
        if not geom:
            continue
        is_waterway = props.get("waterway") in ("river", "canal", "stream", "drain") or props.get("natural") == "water"
        is_rail = props.get("railway") in ("rail", "light_rail", "subway")
        if is_waterway:
            try:
                g = shape(geom)
                if not g.is_empty:
                    water_utm.append((mapping(shp_transform(to_utm, g)), 1))
                    # Simplify slightly for crisp web overlay
                    gs = g.simplify(0.00004, preserve_topology=True)
                    water_wgs.append({
                        "type": "Feature",
                        "properties": {"name": props.get("name") or "Waterway", "kind": props.get("waterway") or "water"},
                        "geometry": mapping(gs),
                    })
            except Exception:
                pass
        elif is_rail:
            try:
                g = shape(geom)
                if not g.is_empty:
                    gs = g.simplify(0.00004, preserve_topology=True)
                    rail_wgs.append({
                        "type": "Feature",
                        "properties": {"name": props.get("name") or "Railway / MRTS", "kind": props.get("railway")},
                        "geometry": mapping(gs),
                    })
            except Exception:
                pass

    water_r = rio_features.rasterize(
        water_utm, out_shape=(h, w), transform=transform, fill=0, dtype=np.uint8, all_touched=True
    )
    dist_water_m = ndimage.distance_transform_edt(water_r == 0) * PIXEL_SIZE_M

    # Riparian flood exposure stats across entire informal class
    inf_mask = cls_map == 3
    total_inf_px = int(inf_mask.sum())
    exposure = {}
    for buf_m in (50, 100, 200, 300):
        in_buf = int((inf_mask & (dist_water_m <= buf_m)).sum())
        area_km2 = in_buf * (PIXEL_SIZE_M ** 2) / 1e6
        exposure[f"within_{buf_m}m"] = {
            "area_sq_km": round(area_km2, 3),
            "pct_of_informal": round(in_buf / max(total_inf_px, 1) * 100, 1),
        }

    inf_persistence_pct = round(float(is_persistent[inf_mask].mean()) * 100, 1)
    inf_mean_dndbi = round(float(dndbi[inf_mask].mean()), 4)
    inf_mean_dndvi = round(float(dndvi[inf_mask].mean()), 4)

    # Enrich each patch with priority score & temporal stability
    areas_ha = [f["properties"]["area_ha"] for f in patches_gj["features"]]
    log_areas = np.log1p(areas_ha)
    log_min, log_max = float(log_areas.min()), float(log_areas.max())
    isli_vals = [f["properties"]["mean_isli"] for f in patches_gj["features"]]
    isli_min, isli_max = min(isli_vals), max(isli_vals)
    ndvi_vals = [f["properties"]["mean_ndvi"] for f in patches_gj["features"]]
    ndvi_min, ndvi_max = min(ndvi_vals), max(ndvi_vals)

    enriched_rows = []
    for f in patches_gj["features"]:
        p = f["properties"]
        g_utm = shp_transform(to_utm, shape(f["geometry"]))
        pmask = rio_features.rasterize(
            [(mapping(g_utm), 1)], out_shape=(h, w), transform=transform, fill=0, dtype=np.uint8
        ).astype(bool)

        p_persist = round(float(is_persistent[pmask].mean()) * 100, 1) if pmask.any() else 0.0
        p_dndbi = round(float(dndbi[pmask].mean()), 4) if pmask.any() else 0.0
        p_pct_100m = round(float((dist_water_m[pmask] <= 100.0).mean()) * 100, 1) if pmask.any() else 0.0

        # Composite Priority Score (0..100) for civic upgrading
        s_isli = (p["mean_isli"] - isli_min) / max(isli_max - isli_min, 1e-6)
        s_area = (np.log1p(p["area_ha"]) - log_min) / max(log_max - log_min, 1e-6)
        s_flood = np.clip(1.0 - p["min_dist_water_m"] / 300.0, 0.0, 1.0)
        s_heat = 1.0 - (p["mean_ndvi"] - ndvi_min) / max(ndvi_max - ndvi_min, 1e-6)

        priority = round(float((0.35 * s_isli + 0.25 * s_area + 0.25 * s_flood + 0.15 * s_heat) * 100), 1)
        tier = "Critical" if priority >= 70 else ("High" if priority >= 52 else "Moderate")

        p["persistence_pct"] = p_persist
        p["mean_dndbi"] = p_dndbi
        p["pct_within_100m_water"] = p_pct_100m
        p["priority_score"] = priority
        p["priority_tier"] = tier
        enriched_rows.append(p)

    # Save enriched CSV & GeoJSON
    df = pd.DataFrame(enriched_rows).sort_values("priority_score", ascending=False)
    df.to_csv(OUTPUT_DIR / "informal_neighbourhoods_enriched.csv", index=False)
    (OUTPUT_DIR / "informal_neighbourhoods_enriched.geojson").write_text(
        json.dumps(patches_gj, indent=2), encoding="utf-8"
    )

    # Temporal comparison PNG overlay for Leaflet swipe
    rgb_base = (stretch_rgb(s2_base[2], s2_base[1], s2_base[0]) * 255).astype(np.uint8)
    Image.fromarray(rgb_base, mode="RGB").save(DEMO_DIR / "overlay_baseline.png", optimize=True)

    # dNDBI overlay PNG (blue = less built-up, white = stable, red = denser)
    norm_d = np.clip((dndbi + 0.15) / 0.30, 0.0, 1.0)
    rgba_d = (matplotlib.colormaps["coolwarm"](norm_d) * 255).astype(np.uint8)
    rgba_d[..., 3] = 200
    Image.fromarray(rgba_d, mode="RGBA").save(DEMO_DIR / "overlay_dndbi.png", optimize=True)

    # 3-panel Temporal Persistence Figure
    d_base_str = meta_base["datetime"][:10]
    d_now_str = meta_now["datetime"][:10]
    fig, axes = plt.subplots(1, 3, figsize=(16.5, 5.8), dpi=180)
    axes[0].imshow(stretch_rgb(s2_base[2], s2_base[1], s2_base[0]), extent=extent, origin="upper")
    axes[0].set_title(f"A. Baseline Sentinel-2 ({d_base_str})\nCloud: {meta_base['tile_cloud_cover_pct']:.2f}%", fontsize=11, fontweight="bold")
    axes[1].imshow(stretch_rgb(s2_now[2], s2_now[1], s2_now[0]), extent=extent, origin="upper")
    axes[1].set_title(f"B. Recent Sentinel-2 ({d_now_str})\nCloud: {meta_now['tile_cloud_cover_pct']:.2f}%", fontsize=11, fontweight="bold")
    im = axes[2].imshow(dndbi, cmap="coolwarm", vmin=-0.15, vmax=0.15, extent=extent, origin="upper")
    axes[2].set_title(f"C. ΔNDBI Change ({d_now_str} − {d_base_str})\nInformal Persistence: {inf_persistence_pct:.1f}%", fontsize=11, fontweight="bold")
    cb = fig.colorbar(im, ax=axes[2], fraction=0.045, pad=0.025)
    cb.set_label("ΔNDBI (Red = denser built-up)", fontsize=8.5)
    for ax in axes:
        ax.tick_params(labelsize=7.5)
        ax.ticklabel_format(style="plain", useOffset=False)
    fig.suptitle(
        f"Multi-Temporal Persistence Check — Central Chennai ({d_base_str} → {d_now_str})\n"
        f"Informal Class: {inf_persistence_pct:.1f}% spectrally persistent  |  Mean ΔNDBI = {inf_mean_dndbi:+.4f}  |  "
        f"{exposure['within_100m']['pct_of_informal']:.1f}% within 100 m of waterway",
        fontsize=12.5, fontweight="bold", y=0.98
    )
    plt.tight_layout(rect=[0, 0, 1, 0.90])
    fig.savefig(OUTPUT_DIR / "temporal_persistence.png", dpi=180)
    plt.close(fig)

    # Save enriched metrics summary
    enrichment = {
        "baseline_scene": meta_base,
        "recent_scene_date": d_now_str,
        "baseline_scene_date": d_base_str,
        "informal_persistence_pct": inf_persistence_pct,
        "informal_mean_dndbi": inf_mean_dndbi,
        "informal_mean_dndvi": inf_mean_dndvi,
        "riparian_exposure": exposure,
        "priority_tier_counts": {
            "Critical": int((df["priority_tier"] == "Critical").sum()),
            "High": int((df["priority_tier"] == "High").sum()),
            "Moderate": int((df["priority_tier"] == "Moderate").sum()),
        },
        "top_5_priority_patches": df.head(5)[
            ["patch_id", "nearest_locality", "area_ha", "priority_score", "priority_tier", "pct_within_100m_water", "persistence_pct"]
        ].to_dict(orient="records"),
    }
    (OUTPUT_DIR / "enrichment_metrics.json").write_text(json.dumps(enrichment, indent=2), encoding="utf-8")

    # Updated JS bundles for index.html
    js_lines = [
        "// Auto-generated by 05_build_demo_assets.py + 06_enrich_analysis.py",
        f"window.DEMO_BOUNDS = {json.dumps(leaflet_bounds)};",
        f"window.DEMO_AOI_BBOX = {json.dumps([[meta_now['aoi_bbox_wgs84'][1], meta_now['aoi_bbox_wgs84'][0]], [meta_now['aoi_bbox_wgs84'][3], meta_now['aoi_bbox_wgs84'][2]]])};",
        f"window.DEMO_METRICS = {json.dumps(metrics)};",
        f"window.DEMO_META = {json.dumps(meta_now)};",
        f"window.DEMO_ENRICHMENT = {json.dumps(enrichment)};",
        f"window.DEMO_PATCHES = {json.dumps(patches_gj)};",
        f"window.DEMO_WATERWAYS = {json.dumps({'type':'FeatureCollection','features':water_wgs})};",
        f"window.DEMO_RAILWAYS = {json.dumps({'type':'FeatureCollection','features':rail_wgs})};",
    ]
    (DEMO_DIR / "demo_data.js").write_text("\n".join(js_lines), encoding="utf-8")

    print(f"Baseline: {meta_base['scene_id']} ({d_base_str}) vs Recent: {d_now_str}")
    print(f"Informal spectral persistence: {inf_persistence_pct:.1f}% | Mean dNDBI: {inf_mean_dndbi:+.4f}")
    print(f"Riparian flood exposure (informal class):")
    for k, v in exposure.items():
        print(f"  {k}: {v['area_sq_km']:.3f} km² ({v['pct_of_informal']:.1f}%)")
    print(f"Priority tiers: {enrichment['priority_tier_counts']}")
    print("Top 5 Priority Patches:")
    for r in enrichment["top_5_priority_patches"]:
        print(f"  {r['patch_id']} ({r['nearest_locality']}): score={r['priority_score']} [{r['priority_tier']}], {r['area_ha']} ha, water100m={r['pct_within_100m_water']}%")


if __name__ == "__main__":
    main()
