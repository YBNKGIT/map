"""Feature extraction, Informal Settlement Likelihood Index (ISLI), classification,
validation, and polygonization for Central Chennai (Sentinel-2 + OSM).
"""

import json
from pathlib import Path

import numpy as np
import pandas as pd
import rasterio
from rasterio import features as rio_features
from rasterio.warp import transform_geom
from scipy import ndimage
from shapely.geometry import shape, mapping
from shapely.ops import transform as shp_transform
import pyproj
from sklearn.cluster import KMeans
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import (
    accuracy_score,
    cohen_kappa_score,
    confusion_matrix,
    precision_recall_fscore_support,
)

from config import (
    AOI_NAME,
    CLASSES,
    DATA_DIR,
    MIN_INFORMAL_PATCH_M2,
    OUTPUT_DIR,
    PIXEL_SIZE_M,
    RANDOM_SEED,
    TARGET_CRS,
)


def safe_norm_diff(a: np.ndarray, b: np.ndarray) -> np.ndarray:
    denom = a + b
    out = np.zeros_like(a, dtype=np.float32)
    mask = np.abs(denom) > 1e-6
    out[mask] = (a[mask] - b[mask]) / denom[mask]
    return np.clip(out, -1.0, 1.0)


def local_std(arr: np.ndarray, size: int) -> np.ndarray:
    mean = ndimage.uniform_filter(arr, size=size, mode="nearest")
    mean_sq = ndimage.uniform_filter(arr * arr, size=size, mode="nearest")
    var = np.maximum(mean_sq - mean * mean, 0.0)
    return np.sqrt(var).astype(np.float32)


def robust_scale(arr: np.ndarray, mask: np.ndarray, p_low=5, p_high=95) -> np.ndarray:
    vals = arr[mask]
    lo, hi = np.nanpercentile(vals, [p_low, p_high])
    if hi - lo < 1e-6:
        return np.zeros_like(arr, dtype=np.float32)
    return np.clip((arr - lo) / (hi - lo), 0.0, 1.0).astype(np.float32)


def reproject_geojson_features(gj_path: Path, src_crs="EPSG:4326", dst_crs=TARGET_CRS):
    if not gj_path.exists():
        return []
    data = json.loads(gj_path.read_text(encoding="utf-8"))
    transformer = pyproj.Transformer.from_crs(src_crs, dst_crs, always_xy=True).transform
    out = []
    for f in data.get("features", []):
        geom = f.get("geometry")
        if not geom:
            continue
        try:
            g = shape(geom)
            if g.is_empty:
                continue
            g_utm = shp_transform(transformer, g)
            out.append((mapping(g_utm), f.get("properties", {})))
        except Exception:
            continue
    return out


def compute_osm_features(shape_hw, transform):
    """Rasterize OSM waterways, railways, roads, parks, and buildings onto the 10m grid."""
    h, w = shape_hw
    ctx = reproject_geojson_features(DATA_DIR / "osm_context.geojson")
    bldgs = reproject_geojson_features(DATA_DIR / "osm_buildings.geojson")

    water_geoms, rail_geoms, road_geoms, park_geoms = [], [], [], []
    named_features = []

    for geom, props in ctx:
        name = (props.get("name") or "").strip()
        if name:
            g = shape(geom)
            c = g.centroid
            named_features.append((name, c.x, c.y, props.get("highway") or props.get("waterway") or props.get("leisure") or ""))
        if props.get("waterway") or props.get("natural") == "water":
            water_geoms.append((geom, 1))
        if props.get("railway"):
            rail_geoms.append((geom, 1))
        if props.get("highway"):
            road_geoms.append((geom, 1))
        if props.get("leisure") in ("park", "garden", "recreation_ground") or props.get("landuse") in (
            "grass", "forest", "recreation_ground", "cemetery"
        ):
            park_geoms.append((geom, 1))

    def rasterize_bin(geoms):
        if not geoms:
            return np.zeros((h, w), dtype=np.uint8)
        return rio_features.rasterize(
            geoms, out_shape=(h, w), transform=transform, fill=0, dtype=np.uint8, all_touched=True
        )

    water_r = rasterize_bin(water_geoms)
    rail_r = rasterize_bin(rail_geoms)
    road_r = rasterize_bin(road_geoms)
    park_r = rasterize_bin(park_geoms)

    # Distances in meters
    dist_water = (
        ndimage.distance_transform_edt(water_r == 0) * PIXEL_SIZE_M
        if water_r.any()
        else np.full((h, w), 9999.0, dtype=np.float32)
    ).astype(np.float32)
    dist_rail = (
        ndimage.distance_transform_edt(rail_r == 0) * PIXEL_SIZE_M
        if rail_r.any()
        else np.full((h, w), 9999.0, dtype=np.float32)
    ).astype(np.float32)

    # Road density within ~150m Gaussian window
    road_density = ndimage.gaussian_filter(road_r.astype(np.float32), sigma=7.0).astype(np.float32)

    # Building morphology features (if OSM footprints exist)
    has_buildings = len(bldgs) > 100
    bldg_count_density = np.zeros((h, w), dtype=np.float32)
    bldg_footprint_frac = np.zeros((h, w), dtype=np.float32)
    bldg_mean_area = np.full((h, w), np.nan, dtype=np.float32)

    if has_buildings:
        print(f"Processing {len(bldgs)} OSM building footprints for morphology metrics ...")
        bldg_mask_geoms = []
        bldg_centroid_counts = np.zeros((h, w), dtype=np.float32)
        bldg_area_sum = np.zeros((h, w), dtype=np.float32)
        inv_tf = ~transform

        for geom, _ in bldgs:
            g = shape(geom)
            if not g.is_valid or g.area < 5.0 or g.area > 50000.0:
                continue
            bldg_mask_geoms.append((geom, 1))
            cx, cy = g.centroid.x, g.centroid.y
            col, row = inv_tf * (cx, cy)
            ri, ci = int(round(row)), int(round(col))
            if 0 <= ri < h and 0 <= ci < w:
                bldg_centroid_counts[ri, ci] += 1.0
                bldg_area_sum[ri, ci] += float(g.area)

        bldg_r = rasterize_bin(bldg_mask_geoms)
        # 11x11 window ~= 110m x 110m neighborhood
        win = 11
        bldg_footprint_frac = ndimage.uniform_filter(bldg_r.astype(np.float32), size=win, mode="nearest")
        win_count = ndimage.uniform_filter(bldg_centroid_counts, size=win, mode="nearest") * (win * win)
        win_area_sum = ndimage.uniform_filter(bldg_area_sum, size=win, mode="nearest") * (win * win)
        bldg_count_density = win_count / ((win * PIXEL_SIZE_M) ** 2 / 10000.0)  # buildings per hectare
        valid_b = win_count >= 1.0
        bldg_mean_area[valid_b] = win_area_sum[valid_b] / win_count[valid_b]
    else:
        print("Note: Insufficient OSM building footprints; relying on Sentinel-2 spectral+texture+context features.")

    return {
        "water_r": water_r,
        "rail_r": rail_r,
        "road_r": road_r,
        "park_r": park_r,
        "dist_water_m": dist_water,
        "dist_rail_m": dist_rail,
        "road_density": road_density,
        "has_buildings": has_buildings,
        "bldg_count_total": len(bldgs),
        "bldg_density_per_ha": bldg_count_density,
        "bldg_footprint_frac": bldg_footprint_frac,
        "bldg_mean_area_m2": bldg_mean_area,
        "named_features": named_features,
    }


def nearest_place_name(x, y, named_features):
    best_name = "Central Chennai"
    best_d2 = float("inf")
    for name, fx, fy, _ in named_features:
        d2 = (x - fx) ** 2 + (y - fy) ** 2
        if d2 < best_d2:
            best_d2 = d2
            best_name = name
    return best_name


def main():
    s2_path = DATA_DIR / "sentinel2_chennai_aoi.tif"
    scl_path = DATA_DIR / "sentinel2_chennai_scl.tif"
    meta_path = DATA_DIR / "sentinel2_metadata.json"

    with rasterio.open(s2_path) as src:
        bands = src.read()  # (6, H, W): blue, green, red, nir, swir16, swir22
        transform = src.transform
        crs = src.crs
        h, w = src.height, src.width
        profile = src.profile.copy()

    with rasterio.open(scl_path) as src:
        scl = src.read(1)

    meta = json.loads(meta_path.read_text(encoding="utf-8"))
    blue, green, red, nir, swir16, swir22 = bands

    study_area_km2 = (h * w * PIXEL_SIZE_M * PIXEL_SIZE_M) / 1e6
    print(f"Loaded Sentinel-2 AOI: {w} x {h} px ({study_area_km2:.3f} sq. km)")

    # --- 1. Spectral Indices ---
    ndvi = safe_norm_diff(nir, red)
    ndwi = safe_norm_diff(green, nir)
    mndwi = safe_norm_diff(green, swir16)
    ndbi = safe_norm_diff(swir16, nir)
    ui = safe_norm_diff(swir22, nir)
    bsi = safe_norm_diff(swir16 + red, nir + blue)
    brightness = ((blue + green + red + nir) / 4.0).astype(np.float32)

    # --- 2. Spatial Texture Metrics ---
    nir_std3 = local_std(nir, 3)
    nir_std7 = local_std(nir, 7)
    red_std3 = local_std(red, 3)
    sobel_x = ndimage.sobel(nir, axis=1)
    sobel_y = ndimage.sobel(nir, axis=0)
    edge_mag = np.hypot(sobel_x, sobel_y).astype(np.float32)
    edge_density = ndimage.uniform_filter(edge_mag, size=5, mode="nearest")

    # --- 3. OSM Context & Morphology ---
    osm = compute_osm_features((h, w), transform)

    # --- 4. Physical Land-Cover Masking ---
    is_water = (mndwi > 0.05) | ((ndwi > 0.05) & (ndvi < 0.05)) | (scl == 6)
    # Remove tiny false water shadows inside urban blocks (keep connected water >= 20 px)
    labeled_w, n_w = ndimage.label(is_water)
    if n_w > 0:
        sizes = np.bincount(labeled_w.ravel())
        keep_w = sizes >= 20
        keep_w[0] = False
        is_water = keep_w[labeled_w] | (osm["water_r"].astype(bool) & (mndwi > -0.1))

    is_veg = (~is_water) & ((ndvi >= 0.25) | ((osm["park_r"].astype(bool)) & (ndvi >= 0.16)))
    is_built = (~is_water) & (~is_veg)

    print(
        f"Land cover pre-mask: Water={is_water.mean()*100:.1f}%, "
        f"Veg/Open={is_veg.mean()*100:.1f}%, Built-up={is_built.mean()*100:.1f}%"
    )

    # --- 5. Informal Settlement Likelihood Index (ISLI, 0..1) ---
    s_ndbi = robust_scale(ndbi, is_built)
    s_ui = robust_scale(ui, is_built)
    s_low_ndvi = 1.0 - robust_scale(ndvi, is_built)
    s_bsi = robust_scale(bsi, is_built)
    s_tex = 0.5 * robust_scale(nir_std3, is_built) + 0.5 * robust_scale(edge_density, is_built)
    s_water_prox = np.clip(1.0 - (osm["dist_water_m"] / 350.0), 0.0, 1.0)
    s_rail_prox = np.clip(1.0 - (osm["dist_rail_m"] / 250.0), 0.0, 1.0)
    s_corridor_prox = np.maximum(s_water_prox, 0.8 * s_rail_prox)

    if osm["has_buildings"] and np.isfinite(osm["bldg_mean_area_m2"]).sum() > 500:
        b_area_filled = np.where(
            np.isfinite(osm["bldg_mean_area_m2"]),
            osm["bldg_mean_area_m2"],
            np.nanmedian(osm["bldg_mean_area_m2"]),
        )
        s_bldg_dens = robust_scale(osm["bldg_density_per_ha"], is_built)
        s_small_bldg = 1.0 - robust_scale(b_area_filled, is_built, 10, 90)
        isli_raw = (
            0.22 * s_ndbi
            + 0.16 * s_low_ndvi
            + 0.14 * s_tex
            + 0.10 * s_bsi
            + 0.18 * s_bldg_dens
            + 0.10 * s_small_bldg
            + 0.10 * s_corridor_prox
        )
        isli_mode = "Sentinel-2 spectral + texture + OSM building morphology + corridor proximity"
    else:
        isli_raw = (
            0.28 * s_ndbi
            + 0.12 * s_ui
            + 0.20 * s_low_ndvi
            + 0.18 * s_tex
            + 0.10 * s_bsi
            + 0.12 * s_corridor_prox
        )
        isli_mode = "Sentinel-2 spectral + texture + OSM corridor proximity"

    isli = np.zeros((h, w), dtype=np.float32)
    isli[is_built] = robust_scale(isli_raw, is_built, 2, 98)[is_built]
    # Light spatial smoothing so neighbourhood patches cohere naturally
    isli_smooth = ndimage.gaussian_filter(isli, sigma=1.0)
    isli_smooth[~is_built] = 0.0

    # Reference weak-supervision labels: top 22% of built-up ISLI pixels as high-likelihood informal
    built_vals = isli_smooth[is_built]
    isli_thresh = float(np.percentile(built_vals, 78))
    print(f"ISLI high-likelihood threshold (78th pct of built-up): {isli_thresh:.3f}")

    ref_class = np.full((h, w), 2, dtype=np.uint8)  # Formal urban default
    ref_class[is_water] = 0
    ref_class[is_veg] = 1
    ref_class[is_built & (isli_smooth >= isli_thresh)] = 3

    # --- 6. Supervised Random Forest with Spatially-Blocked Train/Test Split ---
    feature_names = [
        "Blue", "Green", "Red", "NIR", "SWIR16", "SWIR22",
        "NDVI", "NDWI", "MNDWI", "NDBI", "UI", "BSI", "Brightness",
        "NIR_Std3", "NIR_Std7", "Red_Std3", "Edge_Density",
        "Dist_Water_m", "Dist_Rail_m", "Road_Density",
    ]
    feature_arrays = [
        blue, green, red, nir, swir16, swir22,
        ndvi, ndwi, mndwi, ndbi, ui, bsi, brightness,
        nir_std3, nir_std7, red_std3, edge_density,
        osm["dist_water_m"], osm["dist_rail_m"], osm["road_density"],
    ]
    if osm["has_buildings"]:
        b_area_clean = np.where(
            np.isfinite(osm["bldg_mean_area_m2"]),
            osm["bldg_mean_area_m2"],
            float(np.nanmedian(osm["bldg_mean_area_m2"])),
        ).astype(np.float32)
        feature_names += ["Bldg_Density_ha", "Bldg_Footprint_Frac", "Bldg_Mean_Area_m2"]
        feature_arrays += [osm["bldg_density_per_ha"], osm["bldg_footprint_frac"], b_area_clean]

    X_full = np.stack([a.ravel() for a in feature_arrays], axis=1)
    X_full = np.nan_to_num(X_full, nan=0.0, posinf=0.0, neginf=0.0)
    y_full = ref_class.ravel()

    # Spatial block split: checkerboard of 40x40 px (400m x 400m) blocks -> 75% train, 25% test
    yy, xx = np.mgrid[0:h, 0:w]
    block_id = ((yy // 40) + (xx // 40)) % 4
    test_mask = (block_id == 0).ravel()
    train_mask = ~test_mask

    rng = np.random.default_rng(RANDOM_SEED)
    train_idx_all = np.where(train_mask)[0]
    sampled_train = []
    for cls in sorted(CLASSES.keys()):
        cls_idx = train_idx_all[y_full[train_idx_all] == cls]
        n_pick = min(len(cls_idx), 3500)
        if n_pick > 0:
            sampled_train.append(rng.choice(cls_idx, size=n_pick, replace=False))
    train_idx = np.concatenate(sampled_train)

    print(f"Training Random Forest (n_estimators=200) on {len(train_idx)} stratified pixels ...")
    rf = RandomForestClassifier(
        n_estimators=200,
        max_depth=16,
        min_samples_leaf=4,
        n_jobs=-1,
        random_state=RANDOM_SEED,
        class_weight="balanced_subsample",
    )
    rf.fit(X_full[train_idx], y_full[train_idx])

    # Evaluate on spatially held-out blocks
    y_test = y_full[test_mask]
    y_pred_test = rf.predict(X_full[test_mask])

    oa = float(accuracy_score(y_test, y_pred_test))
    kappa = float(cohen_kappa_score(y_test, y_pred_test))
    cm = confusion_matrix(y_test, y_pred_test, labels=[0, 1, 2, 3])
    prec, rec, f1, supp = precision_recall_fscore_support(
        y_test, y_pred_test, labels=[0, 1, 2, 3], zero_division=0
    )

    print(f"\nSpatial Holdout Validation -> OA: {oa*100:.2f}%, Kappa: {kappa:.3f}")
    for i, cid in enumerate([0, 1, 2, 3]):
        print(
            f"  Class {cid} ({CLASSES[cid]}): "
            f"P={prec[i]:.3f} R={rec[i]:.3f} F1={f1[i]:.3f} (n={supp[i]})"
        )

    # Full-scene RF prediction + morphological cleanup on informal class
    pred_full = rf.predict(X_full).reshape(h, w).astype(np.uint8)
    # Enforce clean physical water mask
    pred_full[is_water] = 0
    # Smooth informal class to remove isolated pixel speckles
    inf_mask = pred_full == 3
    inf_clean = ndimage.binary_opening(inf_mask, structure=np.ones((2, 2)))
    inf_clean = ndimage.binary_closing(inf_clean, structure=np.ones((3, 3)))
    pred_clean = pred_full.copy()
    pred_clean[(pred_full == 3) & (~inf_clean)] = 2
    pred_clean[inf_clean & (~is_water) & (~is_veg)] = 3

    # Unsupervised K-Means cross-check inside built-up area (k=2: compact vs open built-up)
    built_indices = np.where(is_built.ravel())[0]
    km_sample = rng.choice(built_indices, size=min(len(built_indices), 15000), replace=False)
    km = KMeans(n_clusters=2, random_state=RANDOM_SEED, n_init=10)
    km.fit(X_full[km_sample][:, [6, 9, 10, 11, 13, 16]])  # NDVI, NDBI, UI, BSI, NIR_Std3, Edge
    km_labels = km.predict(X_full[built_indices][:, [6, 9, 10, 11, 13, 16]])
    # Identify which cluster has higher mean NDBI (index 9)
    c0_ndbi = X_full[built_indices[km_labels == 0], 9].mean()
    c1_ndbi = X_full[built_indices[km_labels == 1], 9].mean()
    km_high_cluster = 0 if c0_ndbi > c1_ndbi else 1
    rf_inf_in_built = (pred_clean.ravel()[built_indices] == 3)
    km_overlap = float(np.mean(km_labels[rf_inf_in_built] == km_high_cluster)) if rf_inf_in_built.any() else 0.0

    # --- 7. Save Classified Rasters ---
    cls_tif = OUTPUT_DIR / "classification_map.tif"
    out_profile = profile.copy()
    out_profile.update({"count": 1, "dtype": "uint8", "nodata": 255})
    with rasterio.open(cls_tif, "w", **out_profile) as dst:
        dst.write(pred_clean, 1)

    isli_tif = OUTPUT_DIR / "isli_index.tif"
    isli_profile = profile.copy()
    isli_profile.update({"count": 1, "dtype": "float32"})
    with rasterio.open(isli_tif, "w", **isli_profile) as dst:
        dst.write(isli_smooth.astype(np.float32), 1)

    # Save spectral index stack (NDVI, NDBI, MNDWI) for plotting
    idx_tif = OUTPUT_DIR / "spectral_indices.tif"
    idx_profile = profile.copy()
    idx_profile.update({"count": 3, "dtype": "float32"})
    with rasterio.open(idx_tif, "w", **idx_profile) as dst:
        dst.write(np.stack([ndvi, ndbi, mndwi], axis=0))
        dst.descriptions = ("NDVI", "NDBI", "MNDWI")

    # --- 8. Polygonize Informal Neighbourhoods ---
    inf_u8 = (pred_clean == 3).astype(np.uint8)
    raw_shapes = list(rio_features.shapes(inf_u8, mask=inf_u8 == 1, transform=transform))
    to_wgs84 = pyproj.Transformer.from_crs(TARGET_CRS, "EPSG:4326", always_xy=True).transform

    patch_records = []
    geojson_features = []

    for geom_utm, val in raw_shapes:
        g_utm = shape(geom_utm)
        area_m2 = float(g_utm.area)
        if area_m2 < MIN_INFORMAL_PATCH_M2:
            continue
        # Pixel mask for stats
        p_mask = rio_features.rasterize(
            [(geom_utm, 1)], out_shape=(h, w), transform=transform, fill=0, dtype=np.uint8
        ).astype(bool)

        cx, cy = g_utm.centroid.x, g_utm.centroid.y
        lon, lat = to_wgs84(cx, cy)
        locality = nearest_place_name(cx, cy, osm["named_features"])

        patch_rec = {
            "patch_id": 0,  # assigned after sorting
            "nearest_locality": locality,
            "area_ha": round(area_m2 / 10000.0, 2),
            "area_sq_km": round(area_m2 / 1e6, 4),
            "pct_of_aoi": round((area_m2 / 1e6) / study_area_km2 * 100, 2),
            "mean_isli": round(float(isli_smooth[p_mask].mean()), 3),
            "mean_ndvi": round(float(ndvi[p_mask].mean()), 3),
            "mean_ndbi": round(float(ndbi[p_mask].mean()), 3),
            "min_dist_water_m": round(float(osm["dist_water_m"][p_mask].min()), 1),
            "min_dist_rail_m": round(float(osm["dist_rail_m"][p_mask].min()), 1),
            "centroid_lat": round(float(lat), 5),
            "centroid_lon": round(float(lon), 5),
        }
        g_wgs84 = shp_transform(to_wgs84, g_utm)
        patch_records.append((area_m2, patch_rec, mapping(g_wgs84)))

    # Sort largest first
    patch_records.sort(key=lambda x: x[0], reverse=True)
    summary_rows = []
    for i, (_, patch_rec, geom_wgs) in enumerate(patch_records, start=1):
        patch_rec["patch_id"] = f"INF-{i:02d}"
        summary_rows.append(patch_rec)
        geojson_features.append(
            {"type": "Feature", "properties": patch_rec, "geometry": geom_wgs}
        )

    gj_out = OUTPUT_DIR / "informal_neighbourhoods.geojson"
    gj_out.write_text(
        json.dumps({"type": "FeatureCollection", "features": geojson_features}, indent=2),
        encoding="utf-8",
    )
    csv_out = OUTPUT_DIR / "informal_neighbourhoods_summary.csv"
    df_patches = pd.DataFrame(summary_rows)
    df_patches.to_csv(csv_out, index=False)

    # --- 9. Class Area Summary & Metrics JSON ---
    class_areas = []
    for cid, cname in CLASSES.items():
        px = int((pred_clean == cid).sum())
        area_km2 = (px * PIXEL_SIZE_M * PIXEL_SIZE_M) / 1e6
        class_areas.append(
            {
                "class_id": cid,
                "class_name": cname,
                "pixels": px,
                "area_sq_km": round(area_km2, 3),
                "pct_of_aoi": round(area_km2 / study_area_km2 * 100, 2),
            }
        )

    feat_imp = sorted(
        zip(feature_names, [round(float(x), 4) for x in rf.feature_importances_]),
        key=lambda t: t[1],
        reverse=True,
    )

    metrics = {
        "aoi_name": AOI_NAME,
        "study_area_sq_km": round(study_area_km2, 3),
        "minimum_required_sq_km": 10.0,
        "exceeds_minimum": study_area_km2 >= 10.0,
        "sentinel2_scene_id": meta["scene_id"],
        "sentinel2_date": meta["datetime"],
        "tile_cloud_cover_pct": meta["tile_cloud_cover_pct"],
        "aoi_valid_fraction_pct": meta["aoi_valid_fraction_pct"],
        "target_crs": TARGET_CRS,
        "pixel_size_m": PIXEL_SIZE_M,
        "osm_buildings_used": osm["has_buildings"],
        "osm_building_count": osm["bldg_count_total"],
        "isli_mode": isli_mode,
        "isli_threshold": round(isli_thresh, 3),
        "class_areas": class_areas,
        "mapped_informal_patches_ge_0_5ha": len(summary_rows),
        "total_mapped_patch_area_sq_km": round(
            sum(r["area_sq_km"] for r in summary_rows), 3
        ),
        "validation": {
            "method": "Spatially-blocked 400m checkerboard holdout (~25% test pixels) against multi-criteria morphological+spectral weak-supervision reference",
            "overall_accuracy": round(oa, 4),
            "cohens_kappa": round(kappa, 4),
            "confusion_matrix": cm.tolist(),
            "per_class": [
                {
                    "class_id": cid,
                    "class_name": CLASSES[cid],
                    "precision": round(float(prec[i]), 4),
                    "recall": round(float(rec[i]), 4),
                    "f1_score": round(float(f1[i]), 4),
                    "support_pixels": int(supp[i]),
                }
                for i, cid in enumerate([0, 1, 2, 3])
            ],
            "kmeans_high_density_agreement_pct": round(km_overlap * 100, 1),
        },
        "top_feature_importances": [
            {"feature": k, "importance": v} for k, v in feat_imp[:12]
        ],
    }

    metrics_path = OUTPUT_DIR / "metrics.json"
    metrics_path.write_text(json.dumps(metrics, indent=2), encoding="utf-8")

    print(f"\nSaved: {cls_tif}")
    print(f"Saved: {isli_tif}")
    print(f"Saved: {gj_out} ({len(summary_rows)} patches >= 0.5 ha)")
    print(f"Saved: {csv_out}")
    print(f"Saved: {metrics_path}")
    print(f"K-Means compact built-up agreement with RF informal class: {km_overlap*100:.1f}%")


if __name__ == "__main__":
    main()
