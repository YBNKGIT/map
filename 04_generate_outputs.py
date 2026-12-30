"""Generate publication-quality cartographic maps (PNG), interactive Folium map (HTML),
and diagnostic charts for Problem Statement 2.
"""

import json
from pathlib import Path

import folium
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import matplotlib.patches as mpatches
from matplotlib.colors import ListedColormap
import numpy as np
import pandas as pd
import rasterio
from rasterio.warp import transform_bounds
from shapely.geometry import shape

from config import (
    AOI_BBOX_WGS84,
    AOI_NAME,
    CLASS_COLORS,
    CLASSES,
    DATA_DIR,
    OUTPUT_DIR,
    TARGET_CRS,
)


def stretch_rgb(r, g, b, p_low=2, p_high=98):
    rgb = np.stack([r, g, b], axis=-1).astype(np.float32)
    out = np.zeros_like(rgb)
    for c in range(3):
        lo, hi = np.nanpercentile(rgb[..., c], [p_low, p_high])
        if hi - lo > 1e-6:
            out[..., c] = np.clip((rgb[..., c] - lo) / (hi - lo), 0.0, 1.0)
    return out


def add_scale_bar(ax, bounds, length_m=1000, label="1 km"):
    xmin, ymin, xmax, ymax = bounds
    x0 = xmin + (xmax - xmin) * 0.05
    y0 = ymin + (ymax - ymin) * 0.05
    ax.plot([x0, x0 + length_m], [y0, y0], color="white", lw=5, solid_capstyle="butt")
    ax.plot([x0, x0 + length_m], [y0, y0], color="black", lw=2.5, solid_capstyle="butt")
    ax.text(
        x0 + length_m / 2,
        y0 + (ymax - ymin) * 0.018,
        label,
        color="black",
        fontsize=8.5,
        fontweight="bold",
        ha="center",
        va="bottom",
        bbox=dict(boxstyle="round,pad=0.15", facecolor="white", alpha=0.8, edgecolor="none"),
    )


def add_north_arrow(ax, bounds):
    xmin, ymin, xmax, ymax = bounds
    x = xmax - (xmax - xmin) * 0.06
    y_top = ymax - (ymax - ymin) * 0.06
    y_bot = y_top - (ymax - ymin) * 0.07
    ax.annotate(
        "N",
        xy=(x, y_top),
        xytext=(x, y_bot),
        ha="center",
        va="center",
        fontsize=11,
        fontweight="bold",
        color="black",
        bbox=dict(boxstyle="circle,pad=0.2", facecolor="white", alpha=0.85, edgecolor="black", lw=0.8),
        arrowprops=dict(arrowstyle="-|>", color="black", lw=1.8),
    )


def main():
    meta = json.loads((DATA_DIR / "sentinel2_metadata.json").read_text(encoding="utf-8"))
    metrics = json.loads((OUTPUT_DIR / "metrics.json").read_text(encoding="utf-8"))
    df_patches = pd.read_csv(OUTPUT_DIR / "informal_neighbourhoods_summary.csv")

    with rasterio.open(DATA_DIR / "sentinel2_chennai_aoi.tif") as src:
        s2 = src.read()  # blue, green, red, nir, swir16, swir22
        b = src.bounds
        extent = [b.left, b.right, b.bottom, b.top]
        bounds_tuple = (b.left, b.bottom, b.right, b.top)

    with rasterio.open(OUTPUT_DIR / "classification_map.tif") as src:
        cls_map = src.read(1)

    with rasterio.open(OUTPUT_DIR / "isli_index.tif") as src:
        isli = src.read(1)

    with rasterio.open(OUTPUT_DIR / "spectral_indices.tif") as src:
        ndvi, ndbi, mndwi = src.read()

    blue, green, red, nir, swir16, swir22 = s2
    true_color = stretch_rgb(red, green, blue)
    false_color = stretch_rgb(nir, red, green)

    cmap_cls = ListedColormap([CLASS_COLORS[i] for i in range(4)])

    # ---------------------------------------------------------
    # 1. Main Presentation Map (True Color + Classified Map)
    # ---------------------------------------------------------
    fig, axes = plt.subplots(1, 2, figsize=(15, 7.6), dpi=200)
    fig.patch.set_facecolor("white")

    # Left: True Color Satellite Image
    ax = axes[0]
    ax.imshow(true_color, extent=extent, origin="upper")
    ax.set_title("A. Sentinel-2 True Color Composite (10 m)", fontsize=12, fontweight="bold", pad=8)
    ax.set_xlabel("Easting (m, UTM Zone 44N)")
    ax.set_ylabel("Northing (m, UTM Zone 44N)")
    ax.ticklabel_format(style="plain", useOffset=False)
    add_scale_bar(ax, bounds_tuple)
    add_north_arrow(ax, bounds_tuple)
    ax.grid(color="white", alpha=0.25, linestyle="--", linewidth=0.5)

    # Right: Classified Informal Neighbourhoods Map
    ax = axes[1]
    ax.imshow(cls_map, cmap=cmap_cls, vmin=0, vmax=3, extent=extent, origin="upper", interpolation="nearest")
    ax.set_title("B. Identified Informal Neighbourhoods & Land Cover", fontsize=12, fontweight="bold", pad=8)
    ax.set_xlabel("Easting (m, UTM Zone 44N)")
    ax.set_ylabel("")
    ax.ticklabel_format(style="plain", useOffset=False)
    ax.set_yticklabels([])
    add_scale_bar(ax, bounds_tuple)
    add_north_arrow(ax, bounds_tuple)
    ax.grid(color="white", alpha=0.25, linestyle="--", linewidth=0.5)

    # Label top 8 largest informal patches on the classified map
    import pyproj
    tf_wgs_to_utm = pyproj.Transformer.from_crs("EPSG:4326", TARGET_CRS, always_xy=True).transform
    for _, row in df_patches.head(8).iterrows():
        px, py = tf_wgs_to_utm(row["centroid_lon"], row["centroid_lat"])
        ax.text(
            px, py, row["patch_id"],
            fontsize=6.5, fontweight="bold", color="white",
            ha="center", va="center",
            bbox=dict(boxstyle="round,pad=0.12", facecolor="#7f0000", alpha=0.82, edgecolor="white", lw=0.4),
        )

    # Legend below figure
    legend_handles = [
        mpatches.Patch(
            color=CLASS_COLORS[c["class_id"]],
            label=f"{c['class_name']}  ({c['area_sq_km']:.2f} km² | {c['pct_of_aoi']:.1f}%)",
        )
        for c in metrics["class_areas"]
    ]
    fig.legend(
        handles=legend_handles,
        loc="lower center",
        ncol=2,
        frameon=True,
        facecolor="#f8f9fa",
        edgecolor="#cccccc",
        fontsize=9.5,
        bbox_to_anchor=(0.5, 0.015),
    )

    scene_date = meta["datetime"][:10]
    fig.suptitle(
        f"Identification of Informal Neighbourhoods — {AOI_NAME}\n"
        f"Study Area: {metrics['study_area_sq_km']:.2f} km² (Min Required: 10 km²)  |  "
        f"Sentinel-2 L2A ({scene_date}, Cloud: {meta['tile_cloud_cover_pct']:.1f}%)  |  "
        f"RF Holdout OA: {metrics['validation']['overall_accuracy']*100:.1f}%, κ = {metrics['validation']['cohens_kappa']:.2f}",
        fontsize=12.5,
        fontweight="bold",
        y=0.975,
    )
    plt.tight_layout(rect=[0, 0.09, 1, 0.92])
    main_map_path = OUTPUT_DIR / "informal_neighbourhoods_map.png"
    fig.savefig(main_map_path, dpi=200)
    plt.close(fig)

    # ---------------------------------------------------------
    # 2. Spectral Indices & ISLI 4-Panel Analytical Map
    # ---------------------------------------------------------
    fig, axes = plt.subplots(2, 2, figsize=(13, 11.5), dpi=180)
    panels = [
        (false_color, "A. False Color Composite (NIR-Red-Green)", None, None, None),
        (ndvi, "B. NDVI (Vegetation Index)", "RdYlGn", -0.1, 0.65),
        (ndbi, "C. NDBI (Built-up Index)", "RdYlBu_r", -0.3, 0.35),
        (isli, "D. Informal Settlement Likelihood Index (ISLI)", "YlOrRd", 0.0, 1.0),
    ]
    for ax, (arr, title, cmap, vmin, vmax) in zip(axes.flat, panels):
        if cmap is None:
            ax.imshow(arr, extent=extent, origin="upper")
        else:
            im = ax.imshow(arr, cmap=cmap, vmin=vmin, vmax=vmax, extent=extent, origin="upper")
            cb = fig.colorbar(im, ax=ax, fraction=0.042, pad=0.02)
            cb.ax.tick_params(labelsize=8)
        ax.set_title(title, fontsize=11, fontweight="bold", pad=6)
        ax.tick_params(labelsize=7.5)
        ax.ticklabel_format(style="plain", useOffset=False)
        add_scale_bar(ax, bounds_tuple)

    fig.suptitle(
        f"Spectral Indices & Informal Settlement Likelihood — Central Chennai ({scene_date})",
        fontsize=13,
        fontweight="bold",
        y=0.985,
    )
    plt.tight_layout(rect=[0, 0, 1, 0.96])
    idx_map_path = OUTPUT_DIR / "spectral_indices_and_isli.png"
    fig.savefig(idx_map_path, dpi=180)
    plt.close(fig)

    # ---------------------------------------------------------
    # 3. Validation Dashboard (Confusion Matrix + Feature Importances + Area Breakdown)
    # ---------------------------------------------------------
    fig, axes = plt.subplots(1, 3, figsize=(16.5, 5.4), dpi=180)

    # Confusion Matrix (row-normalized %)
    cm = np.array(metrics["validation"]["confusion_matrix"], dtype=float)
    cm_pct = cm / np.maximum(cm.sum(axis=1, keepdims=True), 1.0) * 100.0
    short_names = ["Water", "Veg/Open", "Formal", "Informal"]
    ax = axes[0]
    im = ax.imshow(cm_pct, cmap="Blues", vmin=0, vmax=100)
    for i in range(4):
        for j in range(4):
            val = cm_pct[i, j]
            ax.text(
                j, i, f"{val:.1f}%",
                ha="center", va="center",
                color="white" if val > 55 else "black",
                fontsize=8.5, fontweight="bold",
            )
    ax.set_xticks(range(4))
    ax.set_yticks(range(4))
    ax.set_xticklabels(short_names, rotation=25, ha="right", fontsize=8.5)
    ax.set_yticklabels(short_names, fontsize=8.5)
    ax.set_xlabel("Predicted Class")
    ax.set_ylabel("Reference Class")
    ax.set_title(
        f"Spatial Holdout Confusion Matrix\nOA = {metrics['validation']['overall_accuracy']*100:.1f}% | κ = {metrics['validation']['cohens_kappa']:.3f}",
        fontsize=10.5, fontweight="bold",
    )

    # Feature Importances
    fi = metrics["top_feature_importances"][:10][::-1]
    ax = axes[1]
    ax.barh([x["feature"] for x in fi], [x["importance"] for x in fi], color="#2b6cb0")
    ax.set_xlabel("Random Forest Gini Importance")
    ax.set_title("Top 10 Predictive Features", fontsize=10.5, fontweight="bold")
    ax.grid(axis="x", alpha=0.3)

    # Area Breakdown Bar Chart
    ca = metrics["class_areas"]
    ax = axes[2]
    bars = ax.barh(
        [short_names[c["class_id"]] for c in ca],
        [c["area_sq_km"] for c in ca],
        color=[CLASS_COLORS[c["class_id"]] for c in ca],
    )
    for bar, c in zip(bars, ca):
        ax.text(
            bar.get_width() + 0.12, bar.get_y() + bar.get_height() / 2,
            f"{c['area_sq_km']:.2f} km² ({c['pct_of_aoi']:.1f}%)",
            va="center", fontsize=8.5,
        )
    ax.set_xlim(0, max(c["area_sq_km"] for c in ca) * 1.42)
    ax.set_xlabel("Area (sq. km)")
    ax.set_title(f"Land Cover Area Breakdown\nTotal AOI = {metrics['study_area_sq_km']:.2f} km²", fontsize=10.5, fontweight="bold")
    ax.grid(axis="x", alpha=0.3)

    plt.tight_layout()
    val_path = OUTPUT_DIR / "validation_and_stats.png"
    fig.savefig(val_path, dpi=180)
    plt.close(fig)

    # ---------------------------------------------------------
    # 4. Interactive Folium Web Map
    # ---------------------------------------------------------
    west, south, east, north = AOI_BBOX_WGS84
    center_lat = (south + north) / 2
    center_lon = (west + east) / 2

    m = folium.Map(location=[center_lat, center_lon], zoom_start=14, tiles="CartoDB positron")
    folium.TileLayer(
        tiles="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
        attr="Esri World Imagery",
        name="High-Res Basemap (Validation Reference Only)",
        overlay=False,
    ).add_to(m)

    # AOI Boundary
    folium.Rectangle(
        bounds=[[south, west], [north, east]],
        color="#111111",
        weight=2.5,
        fill=False,
        tooltip=f"Study Area AOI ({metrics['study_area_sq_km']:.2f} sq. km)",
    ).add_to(m)

    # Overlay rasterized informal likelihood heatmap image in WGS84
    rgba = np.zeros((*cls_map.shape, 4), dtype=np.uint8)
    for cid, hex_col in CLASS_COLORS.items():
        if cid == 2:
            continue  # leave formal built-up transparent so basemap shows cleanly
        r_c = int(hex_col[1:3], 16)
        g_c = int(hex_col[3:5], 16)
        b_c = int(hex_col[5:7], 16)
        mask = cls_map == cid
        rgba[mask] = [r_c, g_c, b_c, 155 if cid == 3 else 110]

    # Overlay bounds in WGS84
    w_latlon = transform_bounds(TARGET_CRS, "EPSG:4326", *bounds_tuple)
    folium.raster_layers.ImageOverlay(
        image=rgba,
        bounds=[[w_latlon[1], w_latlon[0]], [w_latlon[3], w_latlon[2]]],
        name="Classified Informal / Green / Water (Sentinel-2)",
        opacity=0.8,
        interactive=False,
    ).add_to(m)

    # GeoJSON polygons with rich popups
    gj_data = json.loads((OUTPUT_DIR / "informal_neighbourhoods.geojson").read_text(encoding="utf-8"))
    folium.GeoJson(
        gj_data,
        name="Mapped Informal Patches (≥ 0.5 ha)",
        style_function=lambda x: {
            "fillColor": "#e31a1c",
            "color": "#7f0000",
            "weight": 1.4,
            "fillOpacity": 0.25,
        },
        highlight_function=lambda x: {"weight": 3, "fillOpacity": 0.45},
        tooltip=folium.GeoJsonTooltip(
            fields=["patch_id", "nearest_locality", "area_ha", "mean_isli", "mean_ndvi", "min_dist_water_m"],
            aliases=["ID:", "Nearest Locality:", "Area (ha):", "Mean ISLI:", "Mean NDVI:", "Dist to Water (m):"],
            localize=True,
        ),
    ).add_to(m)

    folium.LayerControl(collapsed=False).add_to(m)
    html_path = OUTPUT_DIR / "interactive_map.html"
    m.save(str(html_path))

    print(f"Saved: {main_map_path}")
    print(f"Saved: {idx_map_path}")
    print(f"Saved: {val_path}")
    print(f"Saved: {html_path}")


if __name__ == "__main__":
    main()
