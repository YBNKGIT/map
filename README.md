# Identification of Informal Neighbourhoods in Chennai City

> **What this shows:** 30 official slum areas in Central Chennai with their distance to water and services, next to 35 **dense built-up areas** found by a satellite model. The dense areas are not confirmed informal settlements: only `INF-34` and `INF-28` mostly match the official list. File and class names below keep the original "informal" wording.

**VIT Mapathon — Geospatial Mapping Challenge (Problem Statement 2)**  
*"Identify and map informal neighbourhoods in Chennai City using openly available satellite imagery. The analysis should cover a minimum study area of 10 sq. km."*

> **Main app:** the Next.js app in [`web/`](web/) (`cd web`, `npm ci`, `npm run dev`, then open http://127.0.0.1:3000).  
> **3-Minute Judge Walkthrough:** See [`DEMO_SCRIPT.md`](DEMO_SCRIPT.md).  
> **Static backup (no longer updated):** open [`backup/index.html`](backup/index.html) in any browser, or on GitHub Pages at `https://ybnkgit.github.io/map/backup/`.

### Multi-Temporal & Civic Risk Highlights (v2)
- **1-Year Persistence (`2025-02-13` → `2026-03-05`):** **`88.6%`** of identified informal pixels remain spectrally persistent (mean ΔNDBI `+0.0200`).
- **Riparian Flood-Risk Exposure:** **`12.0%`** within 100 m, **`33.4%`** within 200 m, and **`51.2%`** (`1.333 km²`) within 300 m of the Cooum River & Buckingham Canal.
- **Civic Intervention Priority Tiers (0–100):** **3 Critical** (`INF-05` 79.5, `INF-02` 72.0, `INF-01` 70.1), **4 High**, **28 Moderate**.
- **Interactive Features:** Before/After Swipe Curtain, 6-Stop Guided Judge Tour, OSM Waterway & Rail Corridors, Priority Tier filtering & sorting, Riparian Flood Chart, CSV export, and Print/PDF Report mode.

---

## Summary of Results

| Metric | Value |
|---|---|
| **Study Area (AOI)** | Central Chennai — Cooum River & Buckingham Canal Corridor |
| **Bounding Box (WGS84)** | `[80.2495, 13.0500, 80.2865, 13.0862]` |
| **Projection & Resolution** | `EPSG:32644` (UTM Zone 44N), `10 m × 10 m` (`402 × 402 px`) |
| **Total Study Area** | **16.16 sq. km** (exceeds 10 sq. km minimum requirement) |
| **Satellite Imagery** | Sentinel-2C L2A (`S2C_44PMV_20260305_0_L2A`, 2026-03-05, **0.01% cloud cover**, **99.99% valid AOI pixels**) |
| **Auxiliary Open Data** | OpenStreetMap (3,198 context features + 8,545 building footprints) |
| **Mapped Informal Patches (≥ 0.5 ha)** | **35 patches** totaling **2.464 sq. km** (total informal class: **2.605 sq. km / 16.12%**) |
| **Spatial Holdout Accuracy (RF)** | **Overall Accuracy = 91.53%**, **Cohen's Kappa (κ) = 0.867** |
| **Informal class only (same holdout)** | **Precision = 68.9%**, recall = 92.2% |
| **Independent check (official slum boundaries, OpenCity)** | **Fails: 1.2% precision, 12.7% recall.** Random guessing within built-up land gives 1.8% precision |
| **Unsupervised K-Means Agreement** | **82.5%** overlap with high-density built-up cluster |

---

## Official Slum Areas (do not depend on the model)

- **22 of 30** are within 100 m of a waterway or water body.
- **20 of 29** have no public toilet mapped in OpenStreetMap within 500 m (6 have no school, 4 no hospital). One area is centred outside the study area, where services were not collected.
- "None mapped" may mean missing from OpenStreetMap, so check on the ground. Areas near the edge may have services just outside the study area.
- Data: [`outputs/official_slums.geojson`](outputs/official_slums.geojson), from OpenCity's Chennai slum boundaries (undated).

## Land Cover Area Breakdown

| Class | Pixels (10 m) | Area (sq. km) | % of Study Area |
|---|---:|---:|---:|
| Water Bodies | 3,761 | 0.376 | 2.33% |
| Vegetation & Open Space | 62,627 | 6.263 | 38.75% |
| Formal Urban / Planned Built-up | 69,166 | 6.917 | 42.80% |
| **Informal Neighbourhood (High Likelihood)** | **26,050** | **2.605** | **16.12%** |

---

## Largest Identified Informal Neighbourhood Patches

| Patch ID | Nearest OSM Locality | Area (ha) | Area (km²) | Mean ISLI | Mean NDVI | Min Dist. Water (m) | Centroid (Lat, Lon) |
|---|---|---:|---:|---:|---:|---:|---|
| `INF-01` | Thanappa Mudali Street (Triplicane / Royapettah) | 78.89 | 0.7889 | 0.703 | 0.098 | 0.0 | `13.05807, 80.27129` |
| `INF-02` | Ayya Mudali Street (Chintadripet / Cooum Bend) | 38.64 | 0.3864 | 0.751 | 0.097 | 0.0 | `13.07423, 80.26971` |
| `INF-03` | Adithanar Road (Pudupet / Cooum Corridor) | 18.53 | 0.1853 | 0.765 | 0.107 | 40.0 | `13.07010, 80.26554` |
| `INF-04` | Perianna Maistry Street (Park Town / Central) | 14.94 | 0.1494 | 0.688 | 0.103 | 85.4 | `13.08302, 80.26848` |
| `INF-05` | Naniappa Street (Buckingham Canal / George Town edge) | 12.68 | 0.1268 | 0.859 | 0.094 | 0.0 | `13.08499, 80.27768` |
| `INF-06` | Poosala Gangu Reddy Street | 10.45 | 0.1045 | 0.716 | 0.117 | 140.0 | `13.07496, 80.25501` |
| `INF-07` | Aziz Muluk 3rd Street | 10.04 | 0.1004 | 0.724 | 0.110 | 240.0 | `13.05644, 80.25358` |
| `INF-08` | Thakker Street | 7.77 | 0.0777 | 0.758 | 0.095 | 14.1 | `13.08523, 80.25615` |

Full table of all 35 patches: [`outputs/informal_neighbourhoods_summary.csv`](outputs/informal_neighbourhoods_summary.csv).

---

## Maps & Visual Outputs

### 1. Satellite Composite & Identified Informal Neighbourhoods
![Informal Neighbourhoods Map](outputs/informal_neighbourhoods_map.png)

### 2. Spectral Indices & Informal Settlement Likelihood Index (ISLI)
![Spectral Indices and ISLI](outputs/spectral_indices_and_isli.png)

### 3. Validation Dashboard & Feature Importances
![Validation and Stats](outputs/validation_and_stats.png)

Interactive web map: open [`outputs/interactive_map.html`](outputs/interactive_map.html) in any browser.

---

## Methodology

1. **Open Satellite Data Acquisition (`01_fetch_sentinel2.py`)**:
   - Queries **AWS Earth Search STAC API** (`sentinel-2-l2a`) with zero API keys required.
   - Reads only the AOI window via HTTP range requests from Cloud-Optimized GeoTIFFs (COGs): `Blue (B02)`, `Green (B03)`, `Red (B04)`, `NIR (B08)`, `SWIR1 (B11)`, `SWIR2 (B12)`, and `SCL`.
   - Applies dynamic offset verification (AWS Earth Search COGs are already baseline offset-corrected).
2. **OpenStreetMap Morphology & Context (`02_fetch_osm.py`)**:
   - Downloads waterways (Cooum River, Buckingham Canal), railways/MRTS, roads, parks, and 8,545 building footprints via Overpass API.
   - Computes Euclidean distances to waterways/railways, road density, building count density (buildings/ha), building footprint fraction, and mean building footprint area in ~110 m moving windows.
3. **Feature Engineering & Classification (`03_analyze_and_classify.py`)**:
   - Spectral indices: `NDVI`, `NDWI`, `MNDWI`, `NDBI`, `UI`, `BSI`, `Brightness`.
   - Spatial texture: `3×3` and `7×7` local standard deviations (NIR, Red) and Sobel edge density.
   - Composite **Informal Settlement Likelihood Index (ISLI)** combining high `NDBI`, low `NDVI`, high fine-scale texture, high `BSI`, high building count density, small mean building area, and corridor proximity.
   - Trains a balanced **Random Forest** classifier (`n_estimators=200`) validated with a **400 m spatially-blocked checkerboard holdout (~25% test pixels)** to prevent spatial leakage.
   - Cross-checks built-up separation against unsupervised **K-Means (k=2)** clustering.
   - Polygonizes and filters patches ≥ `0.5 ha` into GeoJSON and CSV deliverables.

---

## Limitations & Responsible Interpretation

- **Weak-supervision validation:** Because official municipal slum boundary polygons are not bundled with open satellite imagery, the reported **91.53% OA / κ = 0.867** measures generalization against a multi-criteria spectral + OSM-morphology reference. Field verification or comparison against Greater Chennai Corporation (GCC) / TNUHDB records is recommended before policy or planning decisions.
- **The map does not match official slum boundaries.** Of 0.253 km² of official slum area in the study area, the map finds 12.7%, and only 1.2% of what it marks is inside those boundaries. The ISLI score cannot separate official slum pixels from other built-up pixels (AUC 0.49, where 0.5 is chance). Treat the output as a map of dense built-up areas, not of informal settlements. The boundary file has no date, may be older than the 2026 image, and may omit unlisted settlements. Details: [`outputs/ground_truth_validation.json`](outputs/ground_truth_validation.json).
- **Informal precision is 68.9%:** about 3 in 10 pixels marked informal do not match even the project's own reference. The 91.53% overall figure is lifted by easy classes such as vegetation.
- **The informal area is set by a cut-off, not measured:** the reference labels the top 22% of built-up pixels by ISLI score as informal. A different cut-off would give a different total.
- **Likely, not confirmed:** every patch needs field verification. Do not use this map alone to label, clear or penalise any community.
- **10 m resolution:** Sentinel-2 captures neighbourhood-scale built-up density and texture well, but cannot resolve individual alley widths or roofing materials like sub-meter imagery.
- **Beach sand:** Dry sandy shoreline along Marina Beach (southeast corner of the AOI) is non-vegetated/non-water and falls into the gray non-informal class.

---

## Reproducing the Pipeline

```bash
python -m venv .venv
.venv/Scripts/pip install numpy scipy scikit-learn rasterio shapely pyproj pandas matplotlib folium requests pillow

.venv/Scripts/python 01_fetch_sentinel2.py
.venv/Scripts/python 02_fetch_osm.py
.venv/Scripts/python 03_analyze_and_classify.py
.venv/Scripts/python 04_generate_outputs.py
```

### Checks and tests

```bash
.venv/Scripts/python 08_validate_ground_truth.py   # compare the map with independent ground truth
.venv/Scripts/python -m pytest tests               # Python tests
cd web && npm test                                 # web app tests
```

## Project Structure

```text
├── config.py                                  # AOI, CRS, STAC & class configuration
├── 01_fetch_sentinel2.py                      # Cloud-free Sentinel-2 L2A COG fetcher
├── 02_fetch_osm.py                            # OpenStreetMap context & buildings fetcher
├── 03_analyze_and_classify.py                 # Spectral/texture/morphology, ISLI, RF & polygonization
├── 04_generate_outputs.py                     # Cartographic PNGs, validation charts & Folium HTML
├── data/
│   ├── sentinel2_chennai_aoi.tif              # 6-band 10m Sentinel-2 L2A GeoTIFF
│   ├── sentinel2_chennai_scl.tif              # Scene Classification Layer
│   ├── sentinel2_metadata.json                # Scene ID, date, cloud cover, CRS metadata
│   ├── osm_context.geojson                    # 3,198 OSM waterways, roads, railways, parks
│   └── osm_buildings.geojson                  # 8,545 OSM building footprints
└── outputs/
    ├── informal_neighbourhoods_map.png        # Side-by-side presentation map
    ├── spectral_indices_and_isli.png          # 4-panel FCC, NDVI, NDBI, ISLI figure
    ├── validation_and_stats.png               # Confusion matrix, feature importance, area chart
    ├── interactive_map.html                   # Interactive web map (OpenStreetMap + Esri + overlays)
    ├── informal_neighbourhoods.geojson        # 35 mapped informal patches (>= 0.5 ha)
    ├── informal_neighbourhoods_summary.csv    # Summary table of all 35 patches
    ├── classification_map.tif                 # Classified 4-class GeoTIFF (EPSG:32644)
    ├── isli_index.tif                         # Continuous ISLI raster (0..1)
    ├── spectral_indices.tif                   # NDVI, NDBI, MNDWI raster stack
    └── metrics.json                           # Full validation & area statistics
```
