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
8. **Documentation & Instructions**
   - Created `report.md` and pushed commit `b959e7e` to `origin/main` (47 tracked files; `config.local.js` excluded).
   - Added beginner-friendly `instructions.md` and pushed commit `ea9d1d0` to `origin/main`.
9. **Playwright MCP Full End-to-End Test Pass & Fixes (2026-12-30)**
   - Tested live app at `http://127.0.0.1:8765/index.html` using **Playwright MCP (Google Chrome)** across desktop (`1440×900`, `1366×680`, `1280×580`, `1093×540`) and mobile (`390×844`) viewports.
   - Fixed laptop scrolling, locked zoom to Chennai, centered `INF-02`, responsive flex-viewport fitting, and all 6 initial UI/UX issues.
10. **Dynamic Full-Stack Next.js 15 App Built in `web/` (2026-12-30)**
    - Preserved the static `index.html` backup at the repo root.
    - Built full-stack **Next.js 15.5.31 (App Router + TypeScript)** app inside `web/` (installed via `registry.npmmirror.com`).
    - Added **11 server-side API routes** keeping secret keys (`GEMINI_API_KEY`, `OPENAI_API_KEY`, `OPENWEATHER_KEY`) strictly in server-only `web/.env.local` (gitignored):
      - `GET /api/public-config` (verified NO secret key leak)
      - `GET /api/patches?tier=&q=&sort=` & `GET /api/patches/[id]`
      - `GET /api/amenities?category=` & `GET /api/corridors` & `GET /api/metrics`
      - `GET/POST /api/bookmarks` (server JSON persistence in `web/data/bookmarks.json`)
      - `GET/POST/DELETE /api/notes` (field-verification notes persisted in `web/data/notes.json`)
      - `GET /api/weather` (OpenWeatherMap or free live Open-Meteo Chennai weather → verified `29°C`)
      - `POST /api/chat` & `POST /api/vision` (server-side Gemini/OpenAI with offline fallback)
    - Built **4 routes**: `/` (Map Dashboard), `/analytics` (Chart.js + 3-yr timeline + confusion matrix), `/patches` (server-filtered 35-patch directory), `/method` (API docs + downloads), plus `src/app/icon.svg`.
    - Verified `npm run build` (**0 errors, 0 warnings**), all 16 routes/APIs (`HTTP 200`), Bookmark & Field Note CRUD (`add/read/delete`), `/api/chat` & `/api/vision` (`HTTP 200`), and visual `next_home_1366.png` (`exactFit: true`, `Mapbox High-DPI • 29°C`).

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

**Latest Run Date:** 2026-12-30 (Post-Swarm Audit & Full Bug-Fix Pass)  
**Target:** `http://127.0.0.1:3000` (Next.js 15.5.31 production build)  
**Viewports Verified:** `1366×680`, `1280×580`, `1093×540`, `1440×900`

### Swarm Audit & Bug-Fix Pass (2026-12-30)

A full read-only audit swarm (`api-tester`, `ui-auditor`, `code-auditor`, `stack-advisor`, `verifier`) checked all 11 API routes, all UI buttons/controls, TypeScript health, Python pipeline scripts, asset sync, git/secret hygiene, and stack fit. Every code bug found was then fixed, rebuilt (`npm run lint` + `npm run build`: **0 errors, 0 warnings**, `18/18` routes incl. `/icon.svg`), and re-verified live!

#### Backend, Security & Data Fixes
- **Atomic JSON writes & no silent wipe** (`web/src/lib/data.ts`): Added temp-file + `renameSync` writes, strict array/object parse guards, in-memory read-only asset caching, `isValidPatchId()` validation, `parseJsonObject()` (prevents literal JSON `null` → HTTP `500`), same-origin CSRF check (`403`), `Content-Type: application/json` enforcement (`415`), and in-memory sliding-window rate limiting (`429`).
- **All 4 POST routes hardened** (`/api/bookmarks`, `/api/notes`, `/api/chat`, `/api/vision`): Literal JSON `null` now returns **`400`** (was `500`); cross-origin `POST` returns **`403`**; `text/plain` returns **`415`**; unknown `patchId` (`INF-999`) returns **`404`**; empty `POST /api/vision` `{}` returns **`400`** (was `404`); `DELETE /api/notes` returns **`404`** on missing IDs and removes empty patch keys (reset `web/data/notes.json` to `{}`).
- **Query, weather & chat fixes**: Case-insensitive `tier` / `category`, `.trim()` on `/api/patches/[id]`, strict `verifiedStatus` validation, whitespace `author` defaults to `"Field Reviewer"`, `AbortSignal.timeout` on all outbound fetches, real WMO weather condition labels in `/api/weather` (returns `"Clear"`, `28°C` via Open-Meteo), fixed `offlineChatAnswer` `.slice(0, 5)` truncation so **all 7 densifying patches** (`INF-31`, `INF-34` included) are returned dynamically from `v3_metrics.json`.
- **Security headers** (`web/next.config.mjs`): Added `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: strict-origin-when-cross-origin`, and `Permissions-Policy`.
- **Icon rebuild**: Rebuilt `web/.next` so `/icon.svg` returns **`HTTP 200`** (**0 console errors, 0 warnings** on load).

#### UI, Accessibility & Print Fixes
- **`Verify Retail` badge fix** (`DashboardClient.tsx`, root `index.html`): All 10 `"Verify (Nearby Market/Retail)"` patches now display amber **`Verify Retail`** instead of green `"Residential"`.
- **Query-param re-navigation fixed** (`DashboardClient.tsx`, `Sidebar.tsx`): Clicking Guided Tour (`/?tour=`), brand/`CH` reset (`/?reset=`), or `/patches` rows (`/?patch=INF-XX`) while already on `/` now works cleanly via `useEffect`.
- **Tier filter blanking fixed**: Filtering out the currently selected patch auto-selects the first visible patch so the Location card & callout never go blank.
- **Field Note delete UI & error handling** (`ReportModal.tsx`): Added reviewer name input, trash delete button (`DELETE /api/notes`), `!res.ok`/`.catch()` error banner, and only clears input on successful save; added cropped 2025 baseline comparison.
- **Modals, drawers & keyboard UX**: Added `Escape` close, click-outside close (search dropdown), `role="dialog"`, `aria-modal`, `aria-label` across `ChatDrawer`, `VisionModal`, `ReportModal`, `DashboardClient`, and `ChennaiMap`; non-truncated chat chips, auto-scroll, disabled-while-loading; swipe handle `role="slider"` + arrow-key support; `Overlay` opacity updates in place without recreating `ImageOverlay`; keyboard-accessible `/patches` rows + debounced/abortable search; `/analytics` error state, gallery lightbox, CM pixel counts, safe cloud fallback; `/method` lists all 11 API routes; fixed `@media print` CSS for clean 1-page PDF printing.

#### Python, Repo & Hygiene Fixes
- Added **`requirements.txt`** and **`sync_web_assets.py`** at repo root; updated `web/package.json` `"lint": "tsc --noEmit"`; added `web/tsconfig.tsbuildinfo` to `.gitignore`.
- Fixed `07_enrich_v3.py` to import `config.py` constants, abort instead of wiping `civic_amenities.geojson` if Overpass returns empty, align `elev <= 7.0` flood threshold (`INF-33` updated to `"Moderate"` in both v3 GeoJSONs), read 2026 metadata dynamically, and mark 2024 scene as `metadata_only: true`.
- Fixed stale `config.py` comment (`16.06` → `16.16 sq. km`) and root `index.html` v3 download links + removed undocumented `mt1.google.com` tiles.

#### Verified Post-Fix Results (Live)
| Check | Result |
|---|---|
| `npm run lint` (`tsc --noEmit`) & `npm run build` | **PASS** (0 errors, 0 warnings, `18/18` routes incl. `/icon.svg`) |
| `GET /icon.svg` + 4 security headers | **PASS** (`HTTP 200`, all 4 headers present) |
| `null` JSON body on 4 POST routes | **PASS** (all return `400`, zero `500`s) |
| CSRF `Origin` / `text/plain` / unknown `INF-999` / `vision {}` | **PASS** (`403` / `415` / `404` / `400`) |
| Note CRUD + empty-key cleanup (API & live UI) | **PASS** (create → render → delete → `notes.json = {}`, `bookmarks.json = []`) |
| `tier=critical` / `INF-02%20` / `INF-33` / `SCHOOL` | **PASS** (`3` / `200` / `Moderate` / `62`) |
| Densifying chat answer (`INF-31`, `INF-34`) | **PASS** (all 7 returned) |
| Live Playwright UI (`1366×680`) | **PASS** (`0` console errors, `0` warnings, `exactFit: true`, `Verify Retail`, Guided Tour, ReportModal save/delete, `Escape` close, `28°C` live) |

#### Technical Stack Verdict (From Swarm `stack-advisor`)
- **Keep as-is:** Next.js 15 + React 19 + TypeScript + Vanilla CSS, Leaflet 1.9.4 + Mapbox/CARTO tiles, Chart.js 4.4.4, Next.js API routes, offline Python (`rasterio`, `scikit-learn` RF + K-Means) + AWS STAC COGs, inline 35-patch chat context.
- **Recommended before public Vercel deploy:** Migrate `web/data/{bookmarks,notes}.json` from filesystem writes to **Upstash Redis / Turso** (or **Supabase Postgres + PostGIS** for multi-user auth & spatial queries), add URL-referrer restrictions on `NEXT_PUBLIC_MAPBOX_TOKEN`, and replace the Gemini key when ready (or add `OPENAI_API_KEY`).
- **Skip / overkill:** Rewriting to Vite/Tailwind/Recharts/ECharts, adding FastAPI/Docker/GDAL (only needed for live user-drawn AOI retraining), MapLibre 3D buildings (unless rendering all 8,545 footprints), GEE (unless scaling city-wide), PyTorch/U-Net/SAM, LangChain/RAG.

#### Known Remaining External Items (Non-Code)
- **Gemini API key (`web/.env.local`):** Currently returns **`HTTP 401`** (previously `403` in earlier static test) — left untouched per user request until they replace the key; `/api/chat` and `/api/vision` gracefully fall back to verified local data/heuristics with zero browser console errors.
- **Serverless DB for Vercel:** Local JSON files work cleanly for local runs; swap `web/src/lib/data.ts` persistence to Upstash/Turso/Supabase before deploying to Vercel.
- **2024 Sentinel-2 raster bands:** Currently `metadata_only` (`sentinel2_2024_meta.json`); actual raster-band diffing is measured across `2025 → 2026`.

---

### Previous Test Run History (Static `index.html`, 2026-12-30)

**Target:** `http://127.0.0.1:8765/index.html` (pre-Next.js Playwright MCP E2E run)

### Test Matrix

| # | Area / Feature | Initial Result | Post-Fix Result | Details |
|---|---|---|---|---|
| 1 | Initial load & network assets | **24 / 24 HTTP 200**, 1 console error (`404 /favicon.ico`) | **PASS (0 errors, 0 warnings)** | Mapbox High-DPI tiles, Static `@2x` satellite preview, Google Fonts, Leaflet, Chart.js, `demo_data.js`, and all 6 overlays loaded cleanly. Added inline SVG favicon. |
| 2 | Desktop layout & callout placement (`1440×900`) | **FAIL** (`calloutOverlapsTopbar: true`, `INF-05` callout at `y=37..96` hit topbar bottom `y=88`) | **PASS** (`calloutY.top=183`, `topbarBottom=88`) | Adjusted `fitAOI()` padding (`paddingTopLeft: [30, 125], paddingBottomRight: [30, 36]`) so northern pins sit cleanly below the filter bar. |
| 3 | Priority Tier filter (`ALL` / `Critical` / `High`) | **FAIL** (orphaned `INF-05` callout remained visible when filtered to `High`) | **PASS** (`highDots=4`, `calloutCount=0`) | `updateCallout(visibleFeatures)` now hides the callout if the selected patch is filtered out. |
| 4 | Raster Overlays (`ISLI`, `Clean Map`) | **PASS** | **PASS** | Overlay switched cleanly; crop preview tag switched `Mapbox Satellite @2x` ↔ `ISLI Crop`. |
| 5 | Civic Amenities layer (`Public Toilets`) | **PASS** | **PASS** | Rendered 12 toilet markers + 3 Critical polygons (`15` vector layers total). |
| 6 | Swipe Curtain (`#btn-swipe`) | **FAIL** (`#swipe-right-tag` at `x=1309..1390` overlapped Zoom control at `x=1358..1392`) | **PASS** (`swipeR.right=1348`, `zoom.x=1358`, `10px` gap) | Moved `#swipe-right-tag` to `right: 58px; top: 64px;`. Clip path verified (`polygon(652px ...)`). |
| 7 | Search dropdown (`"Adithanar"` → `INF-03`) | **PASS** | **PASS** | Filtered live results, selected `INF-03`, updated Location card & callout. |
| 8 | Bookmark heart (`localStorage`) | **PASS** | **PASS** | Toggled `saved` state and persisted `["INF-03"]` in `localStorage` (cleaned up after test). |
| 9 | Arc Gauge mode tabs | **PASS** | **PASS** | Switched cleanly: `Persistence (88.6%)` → `Flood Exposure (51.2%)` → `Model Accuracy (91.5%)`. |
| 10 | `1-Page Report` modal | **PASS** | **PASS** | Opened `INF-03 • Adithanar Road`, verified KPIs, missing toilets (`742 m • MISSING (>500M)`), commercial check (`Predominantly Residential`), closed via `Escape`. |
| 11 | `AI Vision` Check modal | **PASS (fallback)** | **PASS (improved copy)** | Expected Gemini `403` (billing required on current key) triggered graceful local heuristic (`Informal Residential Neighbourhood • 78%`). Updated fallback message so it tells users with a key set to check quota/billing rather than telling them to add a key. |
| 12 | Project Assistant Chatbot | **PASS (fallback)** | **PASS** | Quick prompt *"Missing toilets"* returned exact dataset counts (`30` toilets, `6` hospitals, `3` schools, `3` transit) after Gemini `403` fallback; closed via `Escape`. |
| 13 | 6-Stop Guided Tour (`#btn-tour-nav`) | **PASS** | **PASS** | Opened tour bar, stepped Next, and closed cleanly. |
| 14 | Analytics & Maps view | **PASS** | **PASS** | All 4 Chart.js charts rendered (`gapsChart`, `areaChart`, `floodChart`, `featChart`), 3 high-res gallery PNGs loaded (`3000×1520`, `2340×2070`, `2970×972`), 3-year timeline (`3` cards), confusion matrix (`5` rows), Top 5 table (`5` rows), v3 summary boxes (`5`). |
| 15 | All 35 Patches directory | **PASS** | **PASS** | Rendered all `35` rows; clicking `INF-02` jumped back to Map view and updated card title to `Ayya Mudali Street`. |
| 16 | Method & Downloads view | **PASS** | **PASS** | All `6` local download links verified (`enriched.geojson`, `enriched.csv`, `enrichment_metrics.json`, `classification_map.tif`, `isli_index.tif`, `temporal_persistence.png`). |
| 17 | Mobile layout (`390×844`) | **FAIL** (`.location-card` & `.gauge-card` rendered `410px` wide inside `374px` shell, clipped right edge) | **PASS** (`shellW=374`, `locW=352`, `gaugeW=352`) | Fixed CSS grid tracks (`minmax(0, 1fr)`), added `min-width: 0` on cards/tiles, constrained `.map-bottom-left`, and added mobile media-query rules for report/timeline grids. |

### Bugs Found & Fixed (6/6 Resolved)
1. **Desktop callout overlapped top filter bar on load** → Fixed via `fitAOI()` top padding (`125px`).
2. **Swipe right tag overlapped Leaflet zoom control** → Moved `#swipe-right-tag` to `right: 58px`.
3. **Orphaned dark callout when tier filter hid selected patch** → Passed `visibleFeatures` to `updateCallout()`.
4. **Mobile `390×844` card width clipping (`410px` in `374px` shell)** → Fixed grid `minmax(0, 1fr)` and `min-width: 0` across shell/bento/tiles.
5. **Missing `/favicon.ico` (`404` console error)** → Added inline SVG data-URI favicon.
6. **Misleading `AI Vision` fallback message when a key is already configured** → Updated message to guide quota/billing check when key is set.

### Round 2 Visual Inspection & Scrolling Fix (2026-12-30)
After visually inspecting a real laptop screenshot (`1366×680`) and Playwright full-page screenshots (`verified_laptop.png` → `verified_laptop_v2.png` → `verified_final.png`), caught and fixed **5 additional real UX bugs**:
1. **Page could not scroll down on laptop screens (`1366×680`)** — `html, body { height: 100%; }` + `.app-shell/.workspace { overflow: hidden; }` locked vertical scroll and cut off the bottom cards. Fixed with natural scrolling (`html, body { min-height: 100%; overflow-y: auto; }`, `overflow: visible` on `.app-shell/.workspace`, sticky `.sidebar`, `height: clamp(390px, 56vh, 520px)` on `.map-stage`). Verified `afterScrollY=59`, `locFullyVisibleAfterScroll=true`, `gaugeFullyVisibleAfterScroll=true`.
2. **Mouse wheel zoomed map out to all of South India (`zoom ≈ 7`)** — Because scrolling down didn't scroll the page, Leaflet captured the wheel and zoomed out across Bengaluru/Goa/Sri Lanka. Fixed with `minZoom: 12`, `maxBounds: [[12.96, 80.14], [13.18, 80.36]]`, and `scrollWheelZoom: false` (wheel now smoothly scrolls the page; `+` / `−` / double-click zoom the map). Verified `map.setZoom(3)` stays clamped inside Chennai.
3. **`Swipe` button slightly clipped on `1366px` topbar** — Tightened filter pill padding, shortened `Priority Tier: All (35)` → `Tier: All (35)`, and narrowed search shell. Verified all pills fit on one row unclipped.
4. **Initial zoom (`13`) clustered dots too tightly on the right** — Changed to `zoomSnap: 0.25` and `setView([13.0715, 80.2680], 13.75)` so Central Chennai fills the map frame cleanly.
5. **Initial selected patch (`INF-05`) pushed dark callout against north topbar** — Changed default `selectedId` to **`INF-02` (Chintadripet Bend, #2 Critical `72.0`, `38.64 ha`)** so the dark 3-segment callout floats cleanly in the center of the map; removed `margin-left: auto` from `.report-btn` so all 5 Location card chips stay on one clean row.

6. **Fit-to-single-screen laptop sizing (`1366×680`)** — Tuned outer padding (`12px`), `.map-stage` (`clamp(310px, calc(100vh - 312px), 520px)`), and bottom card heights (`202px` min) so the entire Map Dashboard fits cleanly on one laptop screen with zero scrollbar while remaining naturally scrollable on smaller screens and secondary tabs.

7. **Responsive flex-viewport fitting for all desktop/laptop heights** — Replaced fixed height calculation with desktop flex layout (`#map-view.active { height: calc(100vh - 26px); overflow: hidden; }`, `.map-stage { flex: 1 1 0; min-height: 240px; }`, compact rules for `max-height: 650px`) and auto-adjusted map framing on short viewports (`map.getSize().y < 360`). Verified `exactFit: true` (zero scrollbars) at **`1093×540`**, **`1280×580`**, **`1366×680`**, and **`1440×900`**, plus clean callout placement visually in `verified_1280x580_clean.png`.

### Remaining External Item (Non-Code)
- Live **Gemini API** calls return `HTTP 403 PERMISSION_DENIED` on the user's current local key because the Google project requires billing to be enabled (or an OpenAI key added in `config.local.js`). Offline fallback works cleanly for both Chatbot and `AI Vision`.



---

## 8. Open-Data Accuracy Upgrades, `/label` Helper & UI Integration (2026-12-31, `297dd4e`+)

### Added Data & Scripts
- **`01c_fetch_2024_s2.py` & `09_trend_3yr.py` → `outputs/trend_3yr.json`**
  - Downloaded actual **2024 Sentinel-2 L2A raster** (`data/sentinel2_chennai_2024.tif`, `S2B_44PMV_20240330_0_L2A`, **`99.94%` valid**, exact `402×402 EPSG:32644` grid).
  - Measured 3-year informal-class trend (`2024 → 2025 → 2026`, `26,050 px`): NDBI `0.1323 → 0.1240 → 0.1440` (`ΔNDBI +0.0117`), NDVI `0.1132 → 0.1234 → 0.1014` (`ΔNDVI -0.0118`), **3-year persistence `84.45%`** (`93.79%` 24→25, `88.63%` 25→26).
  - Top densifying patches (2024→2026): `INF-22` Chennakulanthia St (`+0.0365`), `INF-25` Buddi Begum St (`+0.0270`, *Steadily Densifying*), `INF-33` Gandhi Irwin Rd (`+0.0263`, *Steadily Densifying*).
- **`09_enrich_osm_context.py` → `outputs/osm_commercial_polygons.geojson` & `outputs/osm_road_regularity.json`**
  - Pulled **225 commercial/retail/marketplace polygons** + **12 point markers** and **14,020 road segments (`388.21 km`)** from Overpass API.
  - **Key scientific insight:** `17/35` patches have `high_commercial_overlap`, `16/35` `mixed_commercial_edge`, and only `2/35` `residential_candidate` (`INF-16`, `INF-34`). All **3 Critical patches (`INF-01`, `INF-02`, `INF-05`)** are both `high_commercial_overlap` AND `planned_grid` (`H_norm` `0.40–0.61`), explaining weak-supervision false positives against OpenCity boundaries. Meanwhile `INF-22` (`0.856`) and `INF-25` (`0.832`) are both organic-irregular roads AND top densifying.
- **`10_check_stac_flood.py` → `outputs/stac_flood_dem_inventory.json`**
  - Verified **`cop-dem-glo-30` (30 m COG)** availability (`1` tile) and **`sentinel-1-grd`** (`VV`/`VH`) scenes across 2015 Chennai floods (`5` scenes incl. `2015-12-06`), 2024 dry (`6`), 2024 NE monsoon (`8`), 2025 dry (`8`), and 2025 NE monsoon (`10`).
- **Blinded 60-Point Labelling Helper (`/label` & `GET /api/field-points`)**
  - Added `web/src/app/label/page.tsx`, `web/src/app/api/field-points/route.ts`, `web/src/components/LabelPreviewMap.tsx`, `web/tests/field-points.test.ts` (strictly blinded, keyboard shortcuts `1`/`2`/`3`, `localStorage` autosave, `08_validate_ground_truth.py`-compatible CSV export).
- **Dashboard UI Integration**
  - Wired `trend_3yr.json`, `osm_road_regularity.json`, and `stac_flood_dem_inventory.json` into **`/analytics`** (Chart.js 3-yr line chart + OSM summary + measured 2024 card), **`/patches`** (Commercial Poly, Road Layout + `H_norm`, 3-Yr ΔNDBI columns), and **`/method`** (all 13 API routes, Sentinel-1/DEM STAC card, 4 new downloads).
  - Silenced Turbopack static-analysis warning in `web/src/app/api/field-points/route.ts` with `/*turbopackIgnore: true*/`.

---

## 9. Global Benchmark Upgrades, `/field-kit` & UI Integration (2026-12-31)

### Added Scripts, Outputs & Field Kit Module
- **`11_ideamaps_deprivation.py` → `outputs/ideamaps_deprivation_score.json`** (`151,991` B, sha256 `c584f4343f95`, byte-matched in `web/public/outputs/`):
  - **IDEAMAPS 4-Domain Physical Deprivation & Triage Index (0–100)**: D1 Built-Form & Morphology (`0.30`: `mean_isli` + road `orientation_entropy_norm`), D2 Environmental Hazard screening proxies (`0.30`: water proximity/300 m decay, inverse DEM elevation, `2024→2026 dNDBI`; NOT flood probability), D3 OSM-Mapped Civic Access Gap (`0.25`: fixed walk-shed caps — school `800 m`, hospital `1000 m`, transit `800 m`, toilet `1500 m`; only 12 toilets mapped in AOI), D4 Residential Confidence (`0.15` + `commercial_confounder_flag` for `ovl_m2 >= 2500` or `polygon_count_overlap >= 5`).
  - **Scores & rank shift**: min `31.0`, p25 `38.6`, median `43.9`, mean `44.5`, p75 `48.5`, max `61.7`. Spearman rank correlation vs legacy `priority_score`: **`0.2298`** (vs raw 3-domain physical **`0.5276`**).
  - **Triage tiers**: `Tier 1 - Priority Field Triage`: **`5`** • `Tier 2 - Secondary Field Triage`: **`10`** • `Tier 3 - Lower Triage / Monitor`: **`9`** • `Verify Land-Use First (Commercial Confounder)`: **`11`**. Confounder tiers: `strong_commercial_confounder`: **`11`**, `minor_edge_overlap`: **`6`**, `mixed_edge_no_overlap`: **`16`**, `residential_candidate_clear`: **`2`**.
  - **Key directional discoveries (KML NOT used as input)**: Both `≥50%` OpenCity/TNUHDB-overlap patches jump upward — **`INF-34`** Besant Rd (`100.0%` overlap) **`#24→#9 (+15, 48.6)`** and **`INF-28`** Chennai Metro Line 2 (`75.6%`) **`#16→#6 (+10, 50.6)`** (mean rank `20.0→7.5`, noting KML covers only `0.253 km²`, `F1=0.0225`). Meanwhile top commercial confounders drop sharply: **`INF-02`** Ayya Mudali St (`61,961.5 m²`, `#2→#29, −27`, score `37.5`), **`INF-05`** Naniappa St (`56,110.6 m²`, `#1→#12, −11`, score `47.0`).
  - **Top 5 residential-candidate field-triage patches**: `INF-22` Chennakulanthia St (`61.7`, `#11→#1`, `minor_edge_overlap`), `INF-19` Buckingham Canal (`59.5`, `#7→#2`), `INF-21` P.T. Street (`57.0`, `#13→#3`), `INF-10` South Tank Square St (`55.4`, `#6→#4`), `INF-31` Gopal Doss Rd (`54.2`, `#21→#5`).
  - **Primary caveat**: *Domains of Deprivation physical proxy only — tenure, income, and household sanitation require KYC/community survey.*

- **`12_street_connectivity.py` → `outputs/street_connectivity.json`** (`92,166` B, sha256 `20f0da4baa44`, byte-matched in `web/public/outputs/`, plus cached Overpass graph `data/osm_roads_padded.geojson`, `1,330,079` B):
  - **Million Neighborhoods Last-Mile Street-Block Connectivity (`EPSG:32644`)**: Audited **`8,545`** OSM building polygons (median area `186.9 m²`, total `2.706 km²`; `3,789` inside patches, `5,934` associated within 250 m) against a **padded Overpass motorable road graph** (**`3,811`** ways, **`17,847`** edges, **`506.8 km`**; fixes clipping for `10/35` edge patches, max `|Δ dead_end_ratio|` **`0.256`** — e.g. `INF-28` corrected from `0.509` unpadded to **`0.254`** padded). Non-vehicular paths (`435` ways) kept separate as sensitivity check (`p90`: `28.6 m → 27.8 m`).
  - **AOI metrics**: building-to-road median **`13.9 m`**, mean **`16.8 m`**, p90 **`28.6 m`**, max **`138.7 m`**; **`2,092 (24.5%)` >20 m**, **`325 (3.8%)` >40 m**; **`3,244`** intersections (deg≥3), **`747`** dead ends (deg=1), AOI `dead_end_ratio` **`0.1872`**.
  - **Access tiers (35 patches)**: **`Constrained / Deep Block`: `11`** • **`Moderate Access`: `16`** • **`Well-Connected`: `8`**.
  - **Top 5 most constrained patches** (by `last_mile_constraint_score`): `INF-28` Chennai Metro Line 2 (`82.6`, `p90=49.3 m`, `>20m=45.8%`, `>40m=14.6%`, `dead_end=0.254`), `INF-33` Gandhi Irwin Rd (`70.2`, `p90=41.9 m`), `INF-19` Buckingham Canal (`58.6`, `p90=38.9 m`), `INF-23` Halls Rd (`57.8`, `p90=31.3 m`), `INF-29` Casa Major Rd (`52.2`, `p90=30.7 m`).
  - **Caveat**: `osm_completeness_caveat: true` — OSM footprints favor larger mapped structures (median `186.9 m²`), so distances are lower-bound screening proxies for emergency-vehicle, piped-water, and waste access.

- **`13_check_gob_ghsl_open.py` → `outputs/gob_ghsl_inventory.json`** (`78,102` B, sha256 `053110159d62`, byte-matched in `web/public/outputs/`):
  - **Zero multi-GB downloads** (largest metadata probe: `75,976`-byte `score_thresholds_s2_level_4.csv`).
  - **Google Open Buildings v3 + 2.5D Temporal V1**: Exact S2 Level-4 token **`3a5`** (L2 parent `3b`, WKT-verified `True`; `polygons_s2_l4_gzip/3a5_buildings.csv.gz` **`HTTP 200`**, `1,071.5 MB`; `points_s2_l4_gzip` `HTTP 200`, `291.47 MB`; thresholds: 80% `≥0.707` / `9,441,469` bldgs, 85% `≥0.84` / `2,259,881`, 90% `≥0.896` / `326,162`). 2.5D Temporal V1 (`v1/manifests/3b_EPSG_32644_2016..2023_06_30.json`): **`8`** annual manifests (`2016–2023`), latest `2023_06_30` **`HTTP 200`** (`2.73 MB`).
  - **GHSL (EC JRC R2023A)**: Exact Mollweide (`ESRI:54009`) tile **`R8_C26`** (no boundary split). Official JRC/Copernicus HTTP/FTP URLs returned **`302` → `temporary-unavailability-services_en`** maintenance page; AWS Open Data mirror **`s3://jrc-ghsl`** (`eu-central-1`, no auth) served **`10/10` probed COGs at `HTTP 200` with `Accept-Ranges: bytes`** (`1975–2030`, 5-yr epochs for `GHS-BUILT-S` 100 m, `GHS-POP` 100 m, `GHS-SMOD` 1000 m, plus `GHS-BUILT-S` 10 m `E2018`).
  - **OSM Building Footprint Gap Audit**: **`39.7%`** (`10,344 / 26,050 px`) of informal-class 10 m pixels have **zero touching OSM footprint** (`55.0%` across all built-up pixels; `all_touched=True` lower bound). Gap tiers: **`High Value Gap`: `7`** (`INF-19` `77.7`, `INF-31` `76.9`, `INF-30` `69.2`, `INF-21` `52.1`, `INF-33` `50.6`, `INF-17` `50.3`, `INF-28` `45.1`), **`Moderate Gap`: `16`**, **`Well-Mapped in OSM`: `12`**.

- **Know Your City (SDI) + Missing Maps (HOT) Community Field Kit (`/field-kit`)**:
  - Added `web/src/app/field-kit/page.tsx`, `web/src/lib/fieldKit.ts`, `web/tests/field-kit.test.ts` (4 tests), and `Sidebar.tsx` link.
  - Zero fabricated survey data: printable A4 Field Papers-style survey sheet (selector for Blank Settlement or any of the 35 patches), client-side header-only **41-column non-PII KoboToolbox/ODK CSV** (`chennai_kyc_field_survey_template.csv`), blank **RFC 7946 GeoJSON** POI audit template (`chennai_osm_toilet_water_audit_template.geojson`, `features: []`), OSM iD Editor launcher, and 6-pillar **Ethical Mapping & Non-Harm Charter**.

### UI Integration (2026-12-31)
- **`web/src/app/analytics/page.tsx`**: Added 4 dynamic, light-theme cards backed directly by the 3 new JSONs: (1) IDEAMAPS 4-Domain Deprivation & Confounder Triage (4 tier boxes, Spearman correlations, `INF-34`/`INF-28` non-input KML jump, `INF-02`/`INF-05` confounder drop, Top 5 table, caveat), (2) Million Neighborhoods Last-Mile Access (AOI median/p90, `% >20m / >40m`, dead-end ratio, 3 tier boxes, Top 5 constrained table, OSM completeness + padding caveat), (3) Google Open Buildings & GHSL Readiness (S2 `3a5` `HTTP 200`, 2.5D Temporal V1 `2016–2023`, `R8_C26` / `s3://jrc-ghsl` `10/10` COGs, `39.7%` zero-OSM informal pixels & `7` High Value Gap patches), and (4) Global Benchmark Alignment (6 Projects) compact mapping table linking Know Your City / Missing Maps to `/field-kit`.
- **`web/src/app/patches/page.tsx`**: Fetched `ideamaps_deprivation_score.json` & `street_connectivity.json` and added **IDEAMAPS (Δ)**, **Confounder Flag**, and **Last-Mile (p90 m)** columns across all 35 rows inside the existing horizontally scrollable `.table-wrap`.
- **`web/src/app/method/page.tsx`**: Added `/field-kit` reference callout card plus download cards for `ideamaps_deprivation_score.json`, `street_connectivity.json`, and `gob_ghsl_inventory.json`.

### Verification (`web/`, `cmd /c "npm.cmd run lint && npm.cmd test && npm.cmd run build"`)
- **`npm.cmd run lint` (`tsc --noEmit`)**: Exit `0` (**0 errors, 0 warnings**).
- **`npm.cmd test` (`vitest run`)**: **3/3 test files passed, 23/23 tests passed** (`field-kit.test.ts`: 4, `field-points.test.ts`: 1, `api.test.ts`: 18; `278ms`).
- **`npm.cmd run build` (`next build`, Next.js 16.5.3 Turbopack)**: Exit `0` (**0 errors, 0 warnings**; `Compiled successfully in 629ms`, `Finished TypeScript in 2.6s`, `Generating static pages (21/21) in 303ms`).
- **Routes built (`21/21`)**: Static (`/`, `/_not-found`, `/analytics`, `/field-kit`, `/icon.svg`, `/label`, `/method`, `/patches`) and Dynamic (`/api/amenities`, `/api/bookmarks`, `/api/chat`, `/api/corridors`, `/api/field-points`, `/api/metrics`, `/api/notes`, `/api/official-slums`, `/api/patches`, `/api/patches/[id]`, `/api/public-config`, `/api/vision`, `/api/weather`).



---

## 10. UI Cleanup, Public Hygiene & Vercel Housekeeping (2026-12-31, `3e61bf1`–`794bcbe`)

### Changes Completed & Pushed
- **Removed duplicate Vercel project:** Deleted `web` (`web-swart-alpha-70.vercel.app`) and local `web/.vercel` folder after user confirmation; kept `map-web` (`https://map-web-jade.vercel.app`) and unrelated `project-zero`.
- **Hidden internal `/label` tool from public UI (`8c2e70c`):** Removed `/label` links from `Sidebar.tsx`, `/method`, and `/field-kit`. Route `/label` remains live and functional by direct URL for internal team validation.
- **Removed redundant sidebar Print/PDF button (`750137d`):** After restoring the earlier unapproved edit (`f74db06`), removed the sidebar `Print / PDF` button with explicit user approval (`@media print` hides the main map shell so it only printed blank; `1-Page Report` and `/field-kit` retain working print buttons).
- **Removed 6-stop guided tour (`7ba2eb1`):** Removed `TOUR_STOPS`, tour state/effects, `.tour-bar`, `tourTarget` prop in `ChennaiMap.tsx`, and the sidebar Play button.
- **Simplified & then removed `/method` (`3e61bf1`, `f1865ae`, `47e1e92`, `794bcbe`):** Removed developer API table, formula box, STAC scene list, GitHub repository link, download cards, and finally deleted `web/src/app/method/page.tsx` and its sidebar icon completely.

### Current Production State
- **Live URL:** `https://map-web-jade.vercel.app`
- **Active Routes (`20/20` built, 0 errors, 0 warnings, Vitest `23/23`):**
  - Public UI: `/` (Map Dashboard), `/analytics` (Charts, 3-yr trend, OSM entropy, IDEAMAPS, Million Neighborhoods, GOB/GHSL), `/patches` (Official slums + 35 enriched areas), `/field-kit` (Community Field Papers kit & ethics charter)
  - Direct/internal URL: `/label` (60-point blinded labeller)
  - Server APIs: 13 routes (`/api/*`)
