# How to Install & Run Chennai Urban Atlas on Your PC

This guide helps anyone clone, run, and optionally customize the **Chennai Urban Atlas (Informal Neighbourhoods Dashboard)** on Windows, macOS, or Linux.

> **Good news:** The dashboard **works immediately with zero API keys** using free built-in maps and saved data. API keys are only optional upgrades.

---

## 1. Prerequisites

- **Git** — to clone the repository (`https://git-scm.com/downloads`)
- **Python 3** — to run a simple local web server (`https://www.python.org/downloads/`)
- **Any modern browser** — Chrome, Edge, Firefox, or Safari

*(Check if you already have them installed by running `git --version` and `python --version` in your terminal.)*

---

## 2. Download (Clone) the Project

Open PowerShell (Windows) or Terminal (macOS/Linux) and run:

```bash
git clone https://github.com/YBNKGIT/map.git
cd map
```

---

## 3. Run the Dynamic Next.js Website (Recommended)

Requires **Node.js 18+**. Inside the cloned `map` folder:

```bash
cd web
npm install
npm run dev
```

Open **`http://127.0.0.1:3000`** in your browser.

*(If `registry.npmjs.org` is blocked on your network, install with: `npm install --registry=https://registry.npmmirror.com`.)*

### Optional API Keys for Next.js (`web/.env.local`)
Copy `web/.env.example` → `web/.env.local` and fill in only what you want:
```env
NEXT_PUBLIC_MAPBOX_TOKEN=   # Optional sharper Mapbox tiles
NEXT_PUBLIC_MAPTILER_KEY=   # Optional MapTiler alternative
GEMINI_API_KEY=             # Server-only secret (never sent to browser)
OPENAI_API_KEY=             # Server-only secret (never sent to browser)
GROQ_API_KEY=               # Server-only secret (never sent to browser)
OPENWEATHER_KEY=            # Optional (falls back to free Open-Meteo weather)
```

*(It works out of the box with zero API keys too: free `CARTO Positron` map, free live Chennai weather from Open-Meteo, offline chatbot & AI Vision estimates, server-saved bookmarks, and field verification notes.)*

---

## 3b. Alternative: Run the Static Backup (`backup/index.html`)

Start a tiny local web server inside the `map` folder:

```bash
python -m http.server 8765 --bind 127.0.0.1
```

Then open this link in your browser:

**`http://127.0.0.1:8765/backup/index.html`**

*(Press `Ctrl + C` in the terminal whenever you want to stop the server.)*

---

## 4. What Works Out of the Box (Zero API Keys)

- Clean light street map (**CARTO Positron**) with all **35 mapped patches**
- **6 satellite/index overlays** (`Classified`, `ISLI`, `NDVI`, `ΔNDBI Change`, `2025 Baseline`, `2026 True Color`)
- **Before/After Swipe Curtain** and **6-Stop Guided Tour**
- **292 real civic amenities** (Schools, Hospitals, Transit Stops, Public Toilets)
- **Flood risk, DEM elevation, commercial/market check, and 3-year timeline**
- **1-Page Printable Summary Report** for any neighbourhood
- **Analytics & Maps**, **All 35 Patches Directory**, and **CSV Export**
- **Built-in offline Chatbot** & **local AI Vision estimate**

---

## 5. Optional: Add Your Own API Keys (Never Committed to GitHub)

If you want sharper **Mapbox / MapTiler / Google Maps** tiles or live **Gemini / OpenAI** responses in the Chatbot and `AI Vision` button:

1. Copy **`config.local.example.js`** to **`config.local.js`**:
   - **Windows (PowerShell):**
     ```powershell
     Copy-Item config.local.example.js config.local.js
     ```
   - **macOS / Linux:**
     ```bash
     cp config.local.example.js config.local.js
     ```
2. Open **`config.local.js`** in any editor and paste your key(s) into the matching line(s):
   ```js
   window.LOCAL_MAP_CONFIG = {
     MAPBOX_TOKEN: "",       // Optional: Mapbox public token (starts with pk.)
     MAPTILER_KEY: "",       // Optional: MapTiler API key
     GOOGLE_MAPS_KEY: "",    // Optional: Google Maps JS API key
     GEMINI_API_KEY: "",     // Optional: Google Gemini API key
     OPENAI_API_KEY: "",     // Optional: OpenAI API key
     OPENWEATHER_KEY: ""     // Optional: Live Chennai weather temperature
   };
   ```
3. Save the file and **refresh** `http://127.0.0.1:8765/backup/index.html`.

> **Security tip:** `config.local.js` is already listed in `.gitignore`, so your private keys will **never** be uploaded if you commit or push changes.

---

## 6. Optional: Re-Run the Python Analysis Pipeline

You do **not** need to run Python scripts just to view the dashboard—all processed data is already included in `data/`, `demo/`, and `outputs/`.

If you want to reproduce the data pipeline yourself:

```bash
python -m venv .venv
# Windows:
.venv\Scripts\activate
# macOS / Linux:
source .venv/bin/activate

pip install numpy scipy scikit-learn rasterio shapely pyproj pandas matplotlib folium requests pillow

python 01_fetch_sentinel2.py
python 01b_fetch_baseline_s2.py
python 02_fetch_osm.py
python 03_analyze_and_classify.py
python 04_generate_outputs.py
python 05_build_demo_assets.py
python 06_enrich_analysis.py
python 07_enrich_v3.py
```

---

## 7. Quick Troubleshooting

- **Satellite crop preview looks blank when opening `backup/index.html` by double-clicking:** Use the local server (`python -m http.server 8765`) instead of opening it as a `file://` URL.
- **Port `8765` already in use:** Use another port, e.g., `python -m http.server 8080 --bind 127.0.0.1` and open `http://127.0.0.1:8080/backup/index.html`.
- **Live AI shows local estimate instead:** Check that your Gemini/OpenAI key in `config.local.js` has active quota/billing enabled.
- **Project history & details:** See [`report.md`](report.md) and [`README.md`](README.md).
