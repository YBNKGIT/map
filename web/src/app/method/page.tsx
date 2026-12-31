"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

export default function MethodPage() {
  const [stac, setStac] = useState<any>(null);

  useEffect(() => {
    fetch("/outputs/stac_flood_dem_inventory.json")
      .then((r) => (r.ok ? r.json() : null))
      .then(setStac)
      .catch(() => {});
  }, []);

  const downloads = [
    { title: "IDEAMAPS 4-Domain Triage (JSON)", desc: "4-domain deprivation proxy scores (30/30/25/15), commercial-confounder triage tiers & rank deltas across 35 patches.", href: "/outputs/ideamaps_deprivation_score.json" },
    { title: "Million Neighborhoods Last-Mile Access (JSON)", desc: "8,545 OSM buildings vs 3,811 padded motorable ways (506.8 km): p90 distance, dead-end ratio & access tiers.", href: "/outputs/street_connectivity.json" },
    { title: "Google Open Buildings & GHSL Readiness (JSON)", desc: "S2 token 3a5, 2.5D Temporal V1 (2016–2023), GHSL R8_C26 (s3://jrc-ghsl COGs 1975–2030) & OSM footprint gap audit.", href: "/outputs/gob_ghsl_inventory.json" },
    { title: "3-Year Spectral Trend (JSON)", desc: "Measured 2024 → 2025 → 2026 NDVI, NDBI, ΔNDBI & persistence across 35 patches.", href: "/outputs/trend_3yr.json" },
    { title: "OSM Commercial Polygons (GeoJSON)", desc: "225 commercial/retail/marketplace polygons + 12 point markers.", href: "/outputs/osm_commercial_polygons.geojson" },
    { title: "Road Regularity Entropy (JSON)", desc: "14,020 road segments (388.21 km) & bearing entropy per patch.", href: "/outputs/osm_road_regularity.json" },
    { title: "Sentinel-1 & DEM Inventory (JSON)", desc: "AWS Earth Search STAC scenes for 2015/2023/2024/2025 floods + GLO-30 DEM.", href: "/outputs/stac_flood_dem_inventory.json" },
    { title: "Official Slum Areas (GeoJSON)", desc: "30 official areas with distance to water and services (OpenCity boundaries).", href: "/outputs/official_slums.geojson" },
    { title: "Dense Built-Up Areas (GeoJSON)", desc: "35 polygons with civic gaps, elevation, flood risk & commercial checks.", href: "/outputs/informal_neighbourhoods_v3.geojson" },
    { title: "Civic Amenities (GeoJSON)", desc: "292 real OSM schools, hospitals, transit stops & public toilets.", href: "/outputs/civic_amenities.geojson" },
    { title: "Enriched Summary (CSV)", desc: "Spreadsheet-ready priority table.", href: "/outputs/informal_neighbourhoods_enriched.csv" },
    { title: "v3 Metrics (JSON)", desc: "Scene dates, service gap totals & elevation summary.", href: "/outputs/v3_metrics.json" },
    { title: "Classified Raster (GeoTIFF)", desc: "4-class land cover raster (EPSG:32644, 10 m).", href: "/outputs/classification_map.tif" },
    { title: "ISLI Heatmap (GeoTIFF)", desc: "Continuous ISLI raster (0.0 – 1.0).", href: "/outputs/isli_index.tif" },
  ];

  const s1Groups = stac?.sentinel1_searches?.["sentinel-1-grd"] || {};

  return (
    <div className="page-scroll">
      <div className="page-head">
        <div>
          <h1>Methodology, Backend API &amp; Downloads</h1>
          <p>Dynamic Next.js App Router frontend + backend serving the Python geospatial pipeline.</p>
        </div>
      </div>

      <div className="card">
        <h2>Backend API Endpoints (All 13 Server-Side Routes)</h2>
        <div className="r-row"><code>GET /api/public-config</code><span>Safe public map config &amp; AI/weather flags</span></div>
        <div className="r-row"><code>GET /api/patches?tier=&amp;q=&amp;sort=</code><span>Filtered &amp; sorted 35 patches</span></div>
        <div className="r-row"><code>GET /api/patches/[id]</code><span>Single patch + bookmarks + field notes</span></div>
        <div className="r-row"><code>GET /api/amenities?category=</code><span>292 real OSM civic amenities</span></div>
        <div className="r-row"><code>GET /api/official-slums</code><span>Official slum areas with water &amp; service distances</span></div>
        <div className="r-row"><code>GET /api/corridors</code><span>AOI bounds, Cooum River, Canal &amp; rail corridors</span></div>
        <div className="r-row"><code>GET /api/metrics</code><span>Core, enrichment &amp; v3 analytics bundle</span></div>
        <div className="r-row"><code>GET /api/field-points</code><span>Blinded 60-point validation sheet for /label</span></div>
        <div className="r-row"><code>GET/POST /api/bookmarks</code><span>Server-saved patch bookmarks</span></div>
        <div className="r-row"><code>GET/POST/DELETE /api/notes</code><span>Server-saved field verification notes</span></div>
        <div className="r-row"><code>GET /api/weather</code><span>Live Chennai weather (OpenWeather / Open-Meteo)</span></div>
        <div className="r-row"><code>POST /api/chat</code><span>Secure server-side Groq/Gemini/OpenAI chatbot (w/ data fallback)</span></div>
        <div className="r-row"><code>POST /api/vision</code><span>Secure server-side satellite Vision AI (w/ heuristic fallback)</span></div>
      </div>

      {stac && (
        <div className="card">
          <h2>Next-Stage Flood &amp; Elevation Inventory (AWS Earth Search STAC)</h2>
          <p style={{ fontSize: 12.5, color: "var(--muted)", marginBottom: 10 }}>
            Probed <code>{stac.selected_endpoint}</code> • <code>cop-dem-glo-30</code> (30 m COG) available: <b>{stac.integration_recommendation?.cop_dem_glo_30_available ? "Yes (1 tile)" : "No"}</b> • SAR collection: <code>{stac.integration_recommendation?.recommended_sar_collection}</code> (IW VV/VH, matched orbit 92 recommended).
          </p>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 8 }}>
            {Object.entries(s1Groups).map(([label, val]: [string, any]) => (
              <div key={label} className="r-box">
                <div className="k">{label.replace(/_/g, " ")}</div>
                <div className="v">{val?.returned ?? val?.count ?? (val?.scenes?.length ?? 0)} scenes</div>
              </div>
            ))}
          </div>
          <p style={{ fontSize: 11.5, color: "var(--muted)", marginTop: 8 }}>
            Note: Earth Search hosts <code>sentinel-1-grd</code> (not RTC); no Cyclone Michaung 4–8 Dec 2023 peak scene is indexed there (check Microsoft Planetary Computer <code>sentinel-1-rtc</code> or ASF DAAC next).
          </p>
        </div>
      )}

      <div className="formula-box">
{`ISLI = 0.22·NDBI_scaled + 0.16·(1 - NDVI_scaled) + 0.14·Texture_scaled + 0.10·BSI_scaled
     + 0.18·BldgDensity_scaled + 0.10·(1 - BldgMeanArea_scaled) + 0.10·CorridorProximity

Priority_Score (0-100) = 100 × (0.35·ISLI_norm + 0.25·logArea_norm + 0.25·FloodProx_norm + 0.15·Heat_norm)`}
      </div>

      <div className="callout-note" style={{ background: "var(--teal-soft)", borderColor: "#b5dfd7", color: "#0b4f4a" }}>
        <strong>Community Field Kit (<Link href="/field-kit" style={{ color: "var(--teal)", fontWeight: 700 }}>/field-kit</Link>):</strong> Ready-to-print Know Your City (SDI) A4 survey sheet, header-only 41-column non-PII KoboToolbox/ODK CSV template (0 fabricated rows), blank Missing Maps (HOT) OSM toilet/water GeoJSON audit template, OSM iD Editor deep link, and a 6-pillar Ethical Mapping &amp; Non-Harm Charter.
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
