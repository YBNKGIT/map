# Project Report — Chennai Urban Atlas (Informal Neighbourhoods Dashboard)

> **Purpose:** Persistent engineering log and handoff report for future agents and collaborators. Keep this file updated after every meaningful change, data run, bug fix, or test pass.
>
> **Last Updated:** 2026-12-30  
> **Local Project Path:** `C:\Users\student\.gemini\antigravity\scratch\map`  
> **Remote Repository:** `https://github.com/YBNKGIT/map.git` (branch `main`)  
> **Local Preview URL:** `http://127.0.0.1:8765/index.html` (`python -m http.server 8765 --bind 127.0.0.1`)

---

## 1. Project Overview (Plain English)

This project identifies, maps, ranks, and visualizes **likely informal neighbourhoods** across **16.16 sq. km of Central Chennai** (Cooum River & Buckingham Canal corridor) using open satellite imagery and OpenStreetMap data.

It lets planners, judges, and citizens:
- Explore **35 mapped patches** (≥ 0.5 ha) on a clean high-DPI **Mapbox** map with glowing priority markers.
- Inspect **flood risk, elevation, 1-year persistence, and nearby civic services** (schools, hospitals, transit, public toilets).
- Flag potential **commercial/market false positives** using OSM commercial/retail tags.
- Generate a **1-page printable summary report** for any neighbourhood with before/after satellite imagery.
- Use an **AI Vision Check** (high-res satellite classifier) and a **Plain-English Project Assistant** (chatbot), both supporting Gemini/OpenAI with built-in offline fallbacks.

---

## 2. Technical Stack

- **Frontend (`index.html`, `demo/`):** Single-file HTML5/CSS3/Vanilla JS (zero build step), **Leaflet 1.9.4**, **Chart.js 4.4.4**, **Plus Jakarta Sans** (Google Fonts), Canvas API (satellite crops), `localStorage` (saved bookmarks).
- **Basemaps:** Auto-detected from gitignored `config.local.js` — **Mapbox High-DPI** (`light-v11`, `streets-v12`, `satellite-streets-v12`, Static Images API `@2x`), **MapTiler High-DPI**, **Google Maps**, or free **CARTO Positron `@2x`** fallback.
- **Geospatial & ML Pipeline (Python):** `01_fetch_sentinel2.py`, `01b_fetch_baseline_s2.py`, `02_fetch_osm.py`, `03_analyze_and_classify.py`, `04_generate_outputs.py`, `05_build_demo_assets.py`, `06_enrich_analysis.py`, `07_enrich_v3.py`.
  - Libraries: `numpy`, `scipy`, `scikit-learn` (Random Forest + K-Means), `rasterio`, `shapely`, `pyproj`, `pandas`, `matplotlib`, `pillow`, `folium`, `requests`.
- **Open Data Sources (Zero API Key):**
  - **AWS Earth Search STAC API** (`sentinel-2-l2a` 10 m multispectral imagery)
  - **OpenStreetMap Overpass API** (waterways, rail/MRTS, roads, parks, 8,545 building footprints, 292 civic amenities, 221 commercial/market markers)
  - **Open-Meteo Elevation API** (Copernicus DEM elevation in meters)
- **AI Integrations (Optional, via `config.local.js`):**
  - **Gemini 2.0 Flash** (`GEMINI_API_KEY`) or **OpenAI GPT-4o-mini** (`OPENAI_API_KEY`) for both the chatbot and live `AI Vision` satellite check.
  - **Note:** No custom CNN/U-Net deep learning model has been trained from scratch yet (pixel classification uses Random Forest + K-Means; `AI Vision` uses a pretrained vision LLM with local heuristic fallback).

---

## 3. Core Geospatial & Enrichment Results

### Original Pipeline (`outputs/metrics.json`, `outputs/enrichment_metrics.json`)
| Metric | Value |
|---|---|
| Study Area (AOI) | **16.16 km²** (`EPSG:32644`, 10 m resolution, `402×402 px`) |
| Bounding Box (WGS84) | `[80.2495, 13.0500, 80.2865, 13.0862]` |
| Recent Scene (2026) | `S2C_44PMV_20260305_0_L2A` (`2026-03-05`, **0.01%** cloud) |
| Baseline Scene (2025) | `S2B_44PMV_20250213_0_L2A` (`2025-02-13`, **0.85%** cloud) |
| Mapped Informal Patches (≥ 0.5 ha) | **35 patches** (**2.464 km²**; full informal class **2.605 km² / 16.12%**) |
| Spatial Holdout Validation (RF) | **OA = 91.53%**, **Cohen's κ = 0.8674**, **82.5%** K-Means agreement |
| 1-Year Persistence (2025 → 2026) | **88.6%** (mean ΔNDBI `+0.0200`, mean ΔNDVI `-0.0220`) |
| Riparian Flood Exposure | `≤50 m`: **3.3%** • `≤100 m`: **12.0%** • `≤200 m`: **33.4%** • `≤300 m`: **51.2%** (`1.333 km²`) |
| Priority Tiers (0–100) | **3 Critical** (`INF-05` 79.5, `INF-02` 72.0, `INF-01` 70.1), **4 High**, **28 Moderate** |

### v3 Enrichment (`07_enrich_v3.py` → `outputs/v3_metrics.json`)
| Metric | Value |
|---|---|
| 2024 STAC Baseline Scene | `S2B_44PMV_20240330_0_L2A` (`2024-03-30`, **2.43%** cloud) |
| Real Civic Amenities (OSM) | **292 total** — **62** schools/colleges, **99** hospitals/clinics, **119** transit stops, **12** public toilets |
| Patches Missing Service (≤ 500 m) | **30 / 35** missing public toilets • **6** missing hospitals • **3** missing schools • **3** missing transit |
| DEM Elevation (Open-Meteo) | Min **6.0 m** • Mean **11.4 m** • Max **17.0 m** (**3 patches ≤ 7 m** flagged low-lying) |
| Commercial / Market Check | **221** OSM commercial/retail/market markers → **3 patches** flagged `Mixed / Commercial Edge` |
| Growth Trend (2025 → 2026) | **7 Densifying** • **28 Stable** • **0 Slightly Cooling** |

---

## 4. Complete Chronological History of Changes (2026-12-30)

1. **Cloned Repository Locally**
   - Git was not installed globally on Windows; used temporary portable `MinGit 2.56.1.windows.2` (SHA256 verified) to clone `https://github.com/YBNKGIT/map.git` (at commit `036e445`) into `C:\Users\student\.gemini\antigravity\scratch\map`.
2. **Full UI Redesign of `index.html`**
   - Rebuilt the dashboard to match the user's modern reference UI:
     - Soft sage/teal outer presentation frame + rounded alabaster dashboard shell.
     - Slim left icon sidebar (4 views: Map Dashboard, Analytics & Maps, All 35 Patches, Methodology & Downloads + Guided Tour Play, Export CSV, Print/PDF, Reset AOI).
     - Floating white search bar with live dropdown + compact filter pills across the top of the map.
     - Glowing amber/coral priority markers with a **floating dark 3-segment callout card** (`Priority`, `Area + ID/Tier`, `Mean ISLI`) anchored directly over the selected patch.
     - Bottom split **Location card** (neighbourhood title, tier badge, coordinates, bookmark heart in `localStorage`, 3 gray KPI tiles, and live satellite/overlay preview canvas).
     - Bottom-right **amber semicircle arc gauge card** with tier count badges (`3` / `4` / `28`) and toggles (`Persistence`, `Flood 300m`, `Accuracy`).
     - Added all 6 raster overlays (`Classified`, `ISLI`, `NDVI`, `ΔNDBI Change`, `2025 Baseline`, `2026 True Color`), Before/After Swipe Curtain, OSM corridor toggles, and `Escape` key closing.
3. **Private API Key Configuration & Map Upgrade**
   - Created gitignored `config.local.js` (local private secrets) and tracked `config.local.example.js` (empty template).
   - Updated `.gitignore` to exclude `config.local.js`.
   - Upgraded default map view to clean streets + glowing amber pins (no heavy pixelated raster overlay on initial load; polygon outline shown only on hover/selected patch).
   - User added `MAPBOX_TOKEN` locally in `config.local.js`.
   - Verified HTTP `200` for Mapbox `light-v11`, `streets-v12`, `satellite-streets-v12`, and **Static Images API `@2x`**.
   - Upgraded the bottom Location card preview to show razor-sharp **Mapbox `satellite-streets-v12 @2x`** imagery when not inspecting a scientific raster overlay.
4. **v3 Real-World Enrichment (`07_enrich_v3.py`)**
   - Executed with Python 3.10 (`numpy`, `scipy`, `pandas`, `requests`, `PIL`).
   - Fetched 292 real OSM civic amenities, 221 commercial/market markers, real DEM elevations (Open-Meteo), and best 2024 Sentinel-2 scene (`S2B_44PMV_20240330_0_L2A`).
   - Generated:
     - `outputs/civic_amenities.geojson`
     - `outputs/informal_neighbourhoods_v3.geojson`
     - `outputs/v3_metrics.json`
     - `data/sentinel2_2024_meta.json`
   - Updated `demo/demo_data.js` with `window.DEMO_V3`, `window.DEMO_AMENITIES`, and enriched `window.DEMO_PATCHES`.
5. **v3 UI Features Added to `index.html`**
   - **`Services:`** map dropdown (Off / All 292 / Schools / Hospitals / Transit / Public Toilets).
   - **Location card chips:** Elevation, Flood Risk level, OSM Commercial/Land-use check.
   - **`1-Page Report` modal:** Printable PDF-ready neighbourhood brief with KPIs, 500 m civic service gaps, flood/elevation/commercial checks, and `2026 vs. 2025` imagery.
   - **v3 Analytics cards:** 3-year Sentinel-2 timeline (`2024 → 2025 → 2026`), Civic Service Gaps bar chart, Elevation & Commercial verification summary.
   - **Plain-English Project Assistant (Chatbot):** Bottom-right black chat button, grounded in all 35 patches, supports Gemini/OpenAI via `config.local.js` + smart offline fallback.
   - **`AI Vision` Check modal:** Amber button on the Location card sends the selected patch's high-res Mapbox satellite image to Gemini/OpenAI to distinguish Informal Residential vs. Dense Commercial/Market vs. Planned Apartments (with local heuristic fallback).
6. **Verified Configured Keys & Known Issue**
   - `MAPBOX_TOKEN`: **Active & verified (HTTP 200)**.
   - `GEMINI_API_KEY`: Present in `config.local.js`, **returns HTTP `403 PERMISSION_DENIED`** (*"The Gemini API free tier is not available for this project. To use the Gemini API, please set up billing to upgrade to the paid tier."*). Both Chatbot and AI Vision gracefully fall back to local data/heuristics until billing is enabled or an OpenAI key is added.
7. **Playwright MCP Setup (Network Workaround)**
   - `registry.npmjs.org` was blocked/reset (`ECONNRESET`, HTTP `000`) on this network.
   - Verified `registry.npmmirror.com` returned HTTP `200`.
   - Installed `@playwright/mcp` (`Version 0.0.88`) globally via `--registry=https://registry.npmmirror.com` into `C:\Users\student\AppData\Roaming\npm\playwright-mcp.cmd`.
   - Configured `C:\Users\student\.gemini\config\mcp_config.json` to launch the local binary directly with `--browser chrome` (using installed Google Chrome).
   - Confirmed **all 25 Playwright MCP tools are live and connected** after Antigravity restart.
8. **Current Step — Push to GitHub & Prepare for Playwright Testing**
   - Created this `report.md` file and pushed commit `b959e7e` to `origin/main` (47 tracked files; `config.local.js` excluded).
   - Added beginner-friendly `instructions.md` covering zero-API-key setup, optional `config.local.js` keys, and Python pipeline reproduction.
   - Next: push `instructions.md` + updated `report.md`, wait for user go-ahead, then start local server and run full Playwright E2E test suite & append results below.

---

## 5. Key Repository Files

| Path | Description |
|---|---|
| `index.html` | Complete single-file interactive dashboard (Mapbox, Leaflet, Chart.js, Report Modal, AI Vision, Chatbot) |
| `config.local.example.js` | Safe empty template for local API keys (`MAPBOX_TOKEN`, `MAPTILER_KEY`, `GOOGLE_MAPS_KEY`, `GEMINI_API_KEY`, `OPENAI_API_KEY`, `OPENWEATHER_KEY`) |
| `config.local.js` | **Gitignored** local key file (never commit!) |
| `07_enrich_v3.py` | v3 enrichment script (OSM amenities, commercial check, DEM elevation, 2024 STAC metadata) |
| `demo/demo_data.js` | Pre-bundled browser data (`DEMO_BOUNDS`, `DEMO_METRICS`, `DEMO_ENRICHMENT`, `DEMO_PATCHES`, `DEMO_V3`, `DEMO_AMENITIES`, waterways, railways) |
| `demo/overlay_*.png` | 6 Sentinel-2 overlay PNGs (`truecolor`, `classified`, `isli`, `ndvi`, `baseline`, `dndbi`) |
| `outputs/informal_neighbourhoods_v3.geojson` | All 35 enriched polygons (v3) |
| `outputs/civic_amenities.geojson` | 292 real OSM civic amenities in AOI |
| `outputs/v3_metrics.json` | Summary v3 metrics, elevation grid, gaps, 3-year timeline |
| `data/sentinel2_2024_meta.json` | Best cloud-free 2024 Sentinel-2 scene metadata |
| `report.md` | This persistent project history & test log |

---

## 6. Known Issues & Next Recommended Upgrades

- **Gemini API 403:** Current project key has no free-tier quota enabled; enable billing in Google Cloud / AI Studio or supply `OPENAI_API_KEY` in `config.local.js` to activate live Gemini/OpenAI responses.
- **Official Ground-Truth Verification:** Open-data proxies are used; download official GCC / TNUHDB / HDX Chennai flood polygons to validate boundaries before policy use.
- **Custom Deep Learning Model:** Optional future work — build a PyTorch/U-Net Google Colab notebook once official labeled slum polygons and sub-meter imagery are available.
- **Git Installation:** `git` is not permanently installed in system `PATH` on this Windows machine (only temporary portable MinGit was used). Run `winget install --id Git.Git` if permanent CLI access is desired.

---

## 7. Playwright Test Log

*Pending — awaiting user go-ahead after GitHub push.*
