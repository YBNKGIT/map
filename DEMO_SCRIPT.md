# 3-Minute Live Demo Script — Problem Statement 2

**Project:** Identification of Informal Neighbourhoods in Chennai City  
**Event:** VIT Mapathon — Geospatial Mapping Challenge (Problem Statement 2)  
**Repo:** `https://github.com/YBNKGIT/map`

---

## Quick Launch Options
1. **Live Web Demo (GitHub Pages):** Enable Pages in **Repo Settings → Pages → Source: `Deploy from branch` → `main` / `/ (root)`**, then open `https://ybnkgit.github.io/map/backup/`.
2. **Offline / Local Demo (Instant):** Just double-click [`backup/index.html`](backup/index.html) (or run `python -m http.server 8000` in the repo folder and open `http://localhost:8000/backup/`).

---

## 3-Minute Presentation Flow for Judges

### 0:00 – 0:30 | Problem & Study Area
- Point to the header KPIs:
  - Problem Statement 2 requires mapping informal neighbourhoods in Chennai over **≥ 10 sq. km** using **openly available satellite imagery**.
  - We selected a **16.16 sq. km** corridor in **Central Chennai** spanning the **Cooum River** and **Buckingham Canal** (from Egmore/Chintadripet to Triplicane/Chepauk).
  - Real imagery: **Sentinel-2C L2A (`2026-03-05`)**, only **0.01% cloud cover**, **99.99% valid pixels**.

### 0:30 – 1:30 | Interactive Map Walkthrough *(Primary Wow Moment)*
1. Show the default **Classified Map** overlay on OpenStreetMap — highlight the red clusters along the **Cooum River bend (`INF-02`, `INF-03`)**, **Triplicane / Royapettah (`INF-01`)**, and **Buckingham Canal (`INF-05`)**.
2. Switch **Basemap → Satellite (Ref)** and drag the **Opacity Slider** down to `40%` — let judges visually verify how tightly the red polygons align with dense, small-roof urban fabric vs. formal blocks and parks (Island Grounds, Chepauk Stadium).
3. Switch overlay to **ISLI Heatmap** to show the continuous risk score instead of a hard binary cutoff.
4. Click **`INF-02` (Ayya Mudali Street — 38.64 ha)** in the sidebar → zoom in, read out its **ISLI (0.751)**, **low NDVI (0.097)**, and **0 m distance to water**, and click **Inspect on Google Maps** if judges want a live spot-check.
5. Filter by **`≥ 10 ha`** to highlight the 7 largest priority zones immediately.

### 1:30 – 2:15 | Analytics & Rigor
- Open the **Analytics & Maps** tab:
  - **Area Breakdown:** 16.12% (`2.60 km²`) high-likelihood informal, 42.80% formal built-up, 38.75% green/open, 2.33% water.
  - **Top Features:** Show that combining **Sentinel-2 spectral bands (`NDVI`, `NDWI`, `SWIR`)** with **OpenStreetMap building morphology (`Bldg_Density_ha`, `Bldg_Mean_Area_m2`)** drives separation.
  - **Validation:** Highlight the **400 m spatially-blocked checkerboard holdout** (no pixel leakage!): **91.53% OA**, **κ = 0.867**, **92.2% recall and 68.9% precision** on the informal class (measured against our own rules; against official slum boundaries the map gets only 1.2% precision and 12.7% recall, so present it as dense built-up screening), plus **82.5% agreement** with unsupervised K-Means clustering.

### 2:15 – 3:00 | Honest Limitations & Next Steps
- Open **Methodology & Limits**:
  - Be transparent: validation uses a weak-supervision multi-criteria reference because municipal slum boundaries aren't bundled with open satellite imagery.
  - Mention 10 m resolution limits and the dry Marina Beach sand edge case.
  - Next steps: fuse Sentinel-1 SAR texture + validate against official **GCC / TNUHDB** ward records and scale across all of Greater Chennai.
- Show the **Data & Downloads** tab: every GeoJSON, CSV, GeoTIFF raster, and Python script is reproducible from `github.com/YBNKGIT/map`.
