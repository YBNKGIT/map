export default function MethodPage() {
  const downloads = [
    { title: "Official Slum Areas (GeoJSON)", desc: "30 official areas with distance to water and services (OpenCity boundaries).", href: "/outputs/official_slums.geojson" },
    { title: "Dense Built-Up Areas (GeoJSON)", desc: "35 polygons with civic gaps, elevation, flood risk & commercial checks.", href: "/outputs/informal_neighbourhoods_v3.geojson" },
    { title: "Civic Amenities (GeoJSON)", desc: "292 real OSM schools, hospitals, transit stops & public toilets.", href: "/outputs/civic_amenities.geojson" },
    { title: "Enriched Summary (CSV)", desc: "Spreadsheet-ready priority table.", href: "/outputs/informal_neighbourhoods_enriched.csv" },
    { title: "v3 Metrics (JSON)", desc: "Scene dates, service gap totals & elevation summary.", href: "/outputs/v3_metrics.json" },
    { title: "Classified Raster (GeoTIFF)", desc: "4-class land cover raster (EPSG:32644, 10 m).", href: "/outputs/classification_map.tif" },
    { title: "ISLI Heatmap (GeoTIFF)", desc: "Continuous ISLI raster (0.0 – 1.0).", href: "/outputs/isli_index.tif" },
  ];

  return (
    <div className="page-scroll">
      <div className="page-head">
        <div>
          <h1>Methodology, Backend API &amp; Downloads</h1>
          <p>Dynamic Next.js App Router frontend + backend serving the Python geospatial pipeline.</p>
        </div>
      </div>

      <div className="card">
        <h2>Backend API Endpoints (All 12 Server-Side Routes)</h2>
        <div className="r-row"><code>GET /api/public-config</code><span>Safe public map config &amp; AI/weather flags</span></div>
        <div className="r-row"><code>GET /api/patches?tier=&amp;q=&amp;sort=</code><span>Filtered &amp; sorted 35 patches</span></div>
        <div className="r-row"><code>GET /api/patches/[id]</code><span>Single patch + bookmarks + field notes</span></div>
        <div className="r-row"><code>GET /api/amenities?category=</code><span>292 real OSM civic amenities</span></div>
        <div className="r-row"><code>GET /api/official-slums</code><span>Official slum areas with water &amp; service distances</span></div>
        <div className="r-row"><code>GET /api/corridors</code><span>AOI bounds, Cooum River, Canal &amp; rail corridors</span></div>
        <div className="r-row"><code>GET /api/metrics</code><span>Core, enrichment &amp; v3 analytics bundle</span></div>
        <div className="r-row"><code>GET/POST /api/bookmarks</code><span>Server-saved patch bookmarks</span></div>
        <div className="r-row"><code>GET/POST/DELETE /api/notes</code><span>Server-saved field verification notes</span></div>
        <div className="r-row"><code>GET /api/weather</code><span>Live Chennai weather (OpenWeather / Open-Meteo)</span></div>
        <div className="r-row"><code>POST /api/chat</code><span>Secure server-side Gemini/OpenAI/Groq chatbot (w/ data fallback)</span></div>
        <div className="r-row"><code>POST /api/vision</code><span>Secure server-side satellite Vision AI (w/ heuristic fallback)</span></div>
      </div>

      <div className="formula-box">
{`ISLI = 0.22·NDBI_scaled + 0.16·(1 - NDVI_scaled) + 0.14·Texture_scaled + 0.10·BSI_scaled
     + 0.18·BldgDensity_scaled + 0.10·(1 - BldgMeanArea_scaled) + 0.10·CorridorProximity

Priority_Score (0-100) = 100 × (0.35·ISLI_norm + 0.25·logArea_norm + 0.25·FloodProx_norm + 0.15·Heat_norm)`}
      </div>

      <div className="callout-note">
        <strong>Security &amp; Responsible Use:</strong> Secret AI/weather keys live exclusively in server-side <code>web/.env.local</code> (never exposed to browser JavaScript or GitHub). The model finds <strong>dense built-up areas</strong>. They are not confirmed informal settlements, and most do not match the official slum list. Do not use this map alone to label, clear or penalise any community. Official GCC / TNUHDB records should be used for legal/policy confirmation. Note: <code>"Missing (&lt;500m)"</code> means no mapped facility in OpenStreetMap — verify physically in the field.
      </div>

      <div className="dl-grid">
        {downloads.map((d) => (
          <div key={d.href} className="card">
            <h3 style={{ fontSize: 13.5, fontWeight: 700 }}>{d.title}</h3>
            <p style={{ fontSize: 12, color: "var(--muted)", marginTop: 4 }}>{d.desc}</p>
            <a className="dl-btn" href={d.href} download>Download</a>
          </div>
        ))}
      </div>
    </div>
  );
}
