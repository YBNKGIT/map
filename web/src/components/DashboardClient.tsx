"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Droplets, Eye, Heart, MessageCircle, Search, SlidersHorizontal, Thermometer } from "lucide-react";
import type { AmenityFeature, PatchFeature, PublicConfig } from "@/lib/types";
import ChatDrawer from "./ChatDrawer";
import VisionModal from "./VisionModal";
import ReportModal from "./ReportModal";

const ChennaiMap = dynamic(() => import("./ChennaiMap"), { ssr: false });

const TOUR_STOPS = [
  { id: "INF-02", title: "Chintadripet Riverbend (Critical • 72.0)", desc: "38.64 ha dense loop hugging the Cooum River directly (0 m min distance).", lat: 13.07423, lon: 80.26971, zoom: 14.5 },
  { id: "INF-05", title: "Naniappa Street (#1 Priority • 79.5)", desc: "Buckingham Canal corridor: 12.68 ha, ISLI 0.859, commercial edge check.", lat: 13.08499, lon: 80.27768, zoom: 15 },
  { id: "INF-01", title: "Triplicane Core (Largest • 78.89 ha)", desc: "Largest contiguous high-density patch (4.88% of AOI).", lat: 13.05807, lon: 80.27129, zoom: 14.5 },
  { id: "INF-03", title: "Adithanar Road (High • 64.6)", desc: "18.53 ha patch, missing public toilet within 500 m (742 m).", lat: 13.0701, lon: 80.26554, zoom: 15 },
  { id: "INF-08", title: "Thakker Street (High • 62.5)", desc: "7.77 ha patch with 26.1% within 100 m of water.", lat: 13.08523, lon: 80.25615, zoom: 15 },
  { id: "", title: "Control Zone • Island Grounds & Chepauk", desc: "Open green spaces cleanly separated with low false positives.", lat: 13.069, lon: 80.281, zoom: 14.5 },
];

export default function DashboardClient() {
  const params = useSearchParams();
  const [config, setConfig] = useState<PublicConfig>({ mapboxToken: "", maptilerKey: "", hasAI: false, aiProvider: "offline", hasWeatherKey: false });
  const [patches, setPatches] = useState<PatchFeature[]>([]);
  const [corridors, setCorridors] = useState<any>(null);
  const [amenities, setAmenities] = useState<AmenityFeature[]>([]);
  const [metricsBundle, setMetricsBundle] = useState<any>(null);
  const [bookmarks, setBookmarks] = useState<string[]>([]);
  const [weather, setWeather] = useState<{ tempC: number | null; source: string }>({ tempC: null, source: "" });

  const [tier, setTier] = useState("ALL");
  const [overlay, setOverlay] = useState("none");
  const [basemap, setBasemap] = useState<"light" | "osm" | "sat">("light");
  const [corridorMode, setCorridorMode] = useState("none");
  const [amenityFilter, setAmenityFilter] = useState("none");
  const [opacity, setOpacity] = useState(0.55);
  const [swipeOn, setSwipeOn] = useState(false);

  const [selectedId, setSelectedId] = useState(params.get("patch") || "INF-02");
  const [searchQ, setSearchQ] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [gaugeMode, setGaugeMode] = useState<"persist" | "flood" | "accuracy">("persist");
  const [chatOpen, setChatOpen] = useState(false);
  const [visionOpen, setVisionOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [tourIdx, setTourIdx] = useState<number>(params.get("tour") === "1" ? 0 : -1);

  useEffect(() => {
    Promise.all([
      fetch("/api/public-config").then((r) => r.json()),
      fetch("/api/patches").then((r) => r.json()),
      fetch("/api/corridors").then((r) => r.json()),
      fetch("/api/amenities").then((r) => r.json()),
      fetch("/api/metrics").then((r) => r.json()),
      fetch("/api/bookmarks").then((r) => r.json()),
      fetch("/api/weather").then((r) => r.json()),
    ]).then(([cfg, pat, cor, am, met, bm, wx]) => {
      setConfig(cfg);
      setPatches(pat.features || []);
      setCorridors(cor);
      setAmenities(am.features || []);
      setMetricsBundle(met);
      setBookmarks(bm.bookmarks || []);
      if (wx && wx.tempC != null) setWeather(wx);
    });
  }, []);

  // Re-fetch filtered patches from backend API when tier changes
  useEffect(() => {
    fetch(`/api/patches?tier=${encodeURIComponent(tier)}`)
      .then((r) => r.json())
      .then((d) => setPatches(d.features || []));
  }, [tier]);

  const selectedPatch = useMemo(
    () => patches.find((f) => f.properties.patch_id === selectedId) || null,
    [patches, selectedId]
  );

  const searchMatches = useMemo(() => {
    const q = searchQ.trim().toLowerCase();
    if (!q) return [];
    return patches
      .filter(
        (f) =>
          f.properties.patch_id.toLowerCase().includes(q) ||
          f.properties.nearest_locality.toLowerCase().includes(q)
      )
      .slice(0, 8);
  }, [patches, searchQ]);

  async function toggleBookmark(pid: string) {
    const res = await fetch("/api/bookmarks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ patchId: pid }),
    });
    const d = await res.json();
    setBookmarks(d.bookmarks || []);
  }

  // Gauge data
  const gaugeInfo = useMemo(() => {
    if (gaugeMode === "flood") {
      const pct = metricsBundle?.enrichment?.riparian_exposure?.within_300m?.pct_of_informal ?? 51.2;
      return { title: "Flood Exposure", pct, lbl: "Within 300 m Water", sub: "1.333 km² near Cooum River & Buckingham Canal." };
    }
    if (gaugeMode === "accuracy") {
      const pct = (metricsBundle?.metrics?.validation?.overall_accuracy ?? 0.9153) * 100;
      return { title: "Model Accuracy", pct, lbl: "Overall Accuracy", sub: "Cohen's κ = 0.867 • 400 m spatially-blocked holdout." };
    }
    return { title: "Persistence", pct: 88.6, lbl: "Persistent Pixels", sub: "88.6% persistent across 2025–2026 in 16.16 km² corridor." };
  }, [gaugeMode, metricsBundle]);

  const arcLen = 276.46;
  const arcOffset = arcLen * (1 - Math.max(0, Math.min(100, gaugeInfo.pct)) / 100);

  const p = selectedPatch?.properties;
  const satPreviewUrl = useMemo(() => {
    if (!p) return "/demo/overlay_truecolor.png";
    if (overlay && ["isli", "ndvi", "dndbi", "baseline"].includes(overlay)) return `/demo/overlay_${overlay}.png`;
    if (config.mapboxToken) {
      const zoom = p.area_ha > 30 ? 14.5 : p.area_ha > 10 ? 15.2 : 15.8;
      const pinColor = p.priority_tier === "Critical" ? "dc4c3e" : "eea923";
      return `https://api.mapbox.com/styles/v1/mapbox/satellite-streets-v12/static/pin-s+${pinColor}(${p.centroid_lon},${p.centroid_lat})/${p.centroid_lon},${p.centroid_lat},${zoom},0/420x300@2x?attribution=false&logo=false&access_token=${encodeURIComponent(config.mapboxToken)}`;
    }
    return "/demo/overlay_truecolor.png";
  }, [p, overlay, config.mapboxToken]);

  const providerLabel = config.mapboxToken
    ? "Mapbox High-DPI"
    : config.maptilerKey
      ? "MapTiler High-DPI"
      : "CARTO Positron @2x";

  const activeTour = tourIdx >= 0 ? TOUR_STOPS[tourIdx] : null;

  return (
    <div className="dashboard-view">
      <div className="map-stage">
        {corridors && (
          <ChennaiMap
            patches={patches}
            selectedId={selectedId}
            onSelect={setSelectedId}
            bounds={corridors.bounds}
            aoiBbox={corridors.aoiBbox}
            waterways={corridors.waterways}
            railways={corridors.railways}
            amenities={amenities}
            amenityFilter={amenityFilter}
            basemap={basemap}
            overlay={overlay}
            opacity={opacity}
            corridors={corridorMode}
            swipeOn={swipeOn}
            mapboxToken={config.mapboxToken}
            maptilerKey={config.maptilerKey}
            tourTarget={activeTour ? { lat: activeTour.lat, lon: activeTour.lon, zoom: activeTour.zoom } : null}
          />
        )}

        <div className="map-topbar">
          <div className="search-shell">
            <div className="search-box">
              <Search size={15} color="#848e8a" />
              <input
                value={searchQ}
                onChange={(e) => { setSearchQ(e.target.value); setSearchOpen(true); }}
                onFocus={() => setSearchOpen(true)}
                placeholder="Search neighbourhood ID or street..."
              />
            </div>
            {searchOpen && searchMatches.length > 0 && (
              <div className="search-results">
                {searchMatches.map((f) => (
                  <button
                    key={f.properties.patch_id}
                    className="sr-item"
                    onClick={() => {
                      setSelectedId(f.properties.patch_id);
                      setSearchQ(f.properties.patch_id);
                      setSearchOpen(false);
                    }}
                  >
                    <div>
                      <strong>{f.properties.patch_id}</strong>
                      <span style={{ display: "block", fontSize: 11, color: "var(--muted)" }}>
                        {f.properties.nearest_locality}
                      </span>
                    </div>
                    <span className={`tier-pill tier-${f.properties.priority_tier}`}>
                      {f.properties.priority_score.toFixed(1)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="filter-pills">
            <select className="pill-select" value={tier} onChange={(e) => setTier(e.target.value)}>
              <option value="ALL">Tier: All (35)</option>
              <option value="Critical">Critical (3)</option>
              <option value="High">High (4)</option>
              <option value="Moderate">Moderate (28)</option>
            </select>
            <select className="pill-select" value={overlay} onChange={(e) => setOverlay(e.target.value)}>
              <option value="none">Show: Clean Map</option>
              <option value="classified">Show: Classified</option>
              <option value="isli">Show: ISLI Index</option>
              <option value="ndvi">Show: NDVI</option>
              <option value="dndbi">Show: ΔNDBI Change</option>
              <option value="baseline">Show: 2025 Baseline</option>
              <option value="truecolor">Show: 2026 True Color</option>
            </select>
            <select className="pill-select" value={basemap} onChange={(e) => setBasemap(e.target.value as any)}>
              <option value="light">Map: Light Clean</option>
              <option value="osm">Map: Streets</option>
              <option value="sat">Map: Satellite</option>
            </select>
            <select className="pill-select" value={corridorMode} onChange={(e) => setCorridorMode(e.target.value)}>
              <option value="none">Corridors: Off</option>
              <option value="water">Waterways Only</option>
              <option value="rail">Rail / MRTS Only</option>
              <option value="both">All Corridors</option>
            </select>
            <select className="pill-select" value={amenityFilter} onChange={(e) => setAmenityFilter(e.target.value)}>
              <option value="none">Services: Off</option>
              <option value="all">Services: All (292)</option>
              <option value="school">Schools (62)</option>
              <option value="hospital">Hospitals (99)</option>
              <option value="transit">Transit (119)</option>
              <option value="toilet">Toilets (12)</option>
            </select>
            <button className={`pill-action ${swipeOn ? "active" : ""}`} onClick={() => setSwipeOn((v) => !v)}>
              <SlidersHorizontal size={13} /> Swipe
            </button>
          </div>
        </div>

        <div className="map-bottom-left">
          <div className="mini-legend">
            <span className="leg-item"><span className="leg-dot" style={{ background: "#dc4c3e" }} />Critical (3)</span>
            <span className="leg-item"><span className="leg-dot" style={{ background: "#eea923" }} />High / Mod</span>
            <span style={{ borderLeft: "1px solid var(--border)", paddingLeft: 8, color: "var(--ink-soft)" }}>
              {providerLabel}{weather.tempC != null ? ` • ${weather.tempC}°C` : ""}
            </span>
          </div>
          <div className="opacity-chip" style={{ opacity: overlay === "none" ? 0.5 : 1 }}>
            <span>Overlay</span>
            <input type="range" min={0} max={1} step={0.05} value={opacity} onChange={(e) => setOpacity(parseFloat(e.target.value))} />
            <span>{Math.round(opacity * 100)}%</span>
          </div>
        </div>

        <button className="map-fab" onClick={() => setChatOpen((v) => !v)} title="Ask AI Assistant" aria-label="Ask AI Assistant">
          <MessageCircle size={19} />
        </button>

        {activeTour && (
          <div className="tour-bar">
            <div>
              <div style={{ fontSize: 10, fontWeight: 700, color: "#f6bc46", textTransform: "uppercase" }}>
                Guided Tour • Stop {tourIdx + 1} / {TOUR_STOPS.length}
              </div>
              <div style={{ fontSize: 13, fontWeight: 700 }}>{activeTour.title}</div>
              <div style={{ fontSize: 11.5, color: "#c9d1cd" }}>{activeTour.desc}</div>
            </div>
            <div style={{ display: "flex", gap: 5 }}>
              <button
                className="pill-action"
                style={{ height: 30, background: "rgba(255,255,255,0.12)", color: "#fff" }}
                onClick={() => {
                  const next = (tourIdx - 1 + TOUR_STOPS.length) % TOUR_STOPS.length;
                  setTourIdx(next);
                  if (TOUR_STOPS[next].id) setSelectedId(TOUR_STOPS[next].id);
                }}
              >
                ←
              </button>
              <button
                className="pill-action"
                style={{ height: 30, background: "var(--amber)", color: "var(--ink)" }}
                onClick={() => {
                  const next = (tourIdx + 1) % TOUR_STOPS.length;
                  setTourIdx(next);
                  if (TOUR_STOPS[next].id) setSelectedId(TOUR_STOPS[next].id);
                }}
              >
                Next →
              </button>
              <button
                className="pill-action"
                style={{ height: 30, background: "rgba(255,255,255,0.12)", color: "#fff" }}
                onClick={() => setTourIdx(-1)}
              >
                ✕
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="bottom-bento">
        <section className="location-card">
          <div className="loc-left">
            <div className="loc-header">
              <div style={{ minWidth: 0 }}>
                <div className="loc-title-row">
                  <span className="loc-title">{p?.nearest_locality || "Select a neighbourhood"}</span>
                  {p && <span className={`tier-pill tier-${p.priority_tier}`}>{p.priority_tier}</span>}
                </div>
                <div className="loc-sub">
                  {p ? `${p.patch_id} • Central Chennai (${p.area_ha.toFixed(2)} ha • ${p.pct_of_aoi.toFixed(2)}% of AOI)` : "Click any pin on the map"}
                </div>
                <div className="loc-meta-line">
                  <span>{p ? `${p.centroid_lat.toFixed(4)}°N, ${p.centroid_lon.toFixed(4)}°E` : "—"}</span>
                  <span style={{ color: "var(--muted)", fontWeight: 500 }}>05 Mar 2026</span>
                </div>
                {p && (
                  <div className="loc-chips">
                    <span className={`info-chip ${p.elevation_m != null && p.elevation_m <= 7 ? "danger" : ""}`}>
                      Elev {p.elevation_m ?? "—"}m
                    </span>
                    <span className={`info-chip ${p.flood_risk_level === "High" ? "danger" : p.flood_risk_level === "Moderate" ? "warn" : "ok"}`}>
                      Flood: {p.flood_risk_level || "Moderate"}
                    </span>
                    <span className={`info-chip ${(p.landuse_check || "").includes("Commercial") ? "warn" : "ok"}`}>
                      {(p.landuse_check || "").includes("Commercial") ? "Commercial Edge" : "Residential"}
                    </span>
                    <button className="report-btn amber" onClick={() => setVisionOpen(true)}>AI Vision</button>
                    <button className="report-btn" onClick={() => setReportOpen(true)}>1-Page Report</button>
                  </div>
                )}
              </div>
              {p && (
                <button
                  className={`fav-btn ${bookmarks.includes(p.patch_id) ? "saved" : ""}`}
                  onClick={() => toggleBookmark(p.patch_id)}
                  title="Save bookmark to server"
                >
                  <Heart size={16} fill={bookmarks.includes(p.patch_id) ? "#eea923" : "none"} />
                </button>
              )}
            </div>

            <div className="kpi-tiles">
              <div className="kpi-tile">
                <div className="kpi-tile-icon"><Droplets size={14} /></div>
                <div>
                  <div className="kpi-tile-lbl">&lt; 100m Water</div>
                  <div className="kpi-tile-val">{p ? `${p.pct_within_100m_water.toFixed(1)}%` : "—"}</div>
                </div>
              </div>
              <div className="kpi-tile">
                <div className="kpi-tile-icon"><Eye size={14} /></div>
                <div>
                  <div className="kpi-tile-lbl">1-Yr Persistence</div>
                  <div className="kpi-tile-val">{p ? `${p.persistence_pct.toFixed(1)}%` : "—"}</div>
                </div>
              </div>
              <div className="kpi-tile">
                <div className="kpi-tile-icon"><Thermometer size={14} /></div>
                <div>
                  <div className="kpi-tile-lbl">Mean NDVI</div>
                  <div className="kpi-tile-val">{p ? p.mean_ndvi.toFixed(3) : "—"}</div>
                </div>
              </div>
            </div>
          </div>

          <div className="loc-preview">
            <img src={satPreviewUrl} alt={p?.patch_id || "Chennai satellite"} />
            <div className="preview-overlay-bar">
              <span className="preview-tag">
                {config.mapboxToken && !["isli", "ndvi", "dndbi", "baseline"].includes(overlay) ? "Mapbox Satellite @2x" : "Sentinel-2 10m"}
              </span>
              {p && (
                <a
                  className="preview-link"
                  href={`https://www.google.com/maps?q=${p.centroid_lat},${p.centroid_lon}&t=k&z=18`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Satellite ↗
                </a>
              )}
            </div>
          </div>
        </section>

        <section className="gauge-card">
          <div>
            <div className="gauge-header">
              <div>
                <div className="gauge-title">{gaugeInfo.title}</div>
                <div className="gauge-sub">{gaugeInfo.sub}</div>
              </div>
              <div className="tier-avatars">
                <button className="tier-av av-crit" onClick={() => setTier(tier === "Critical" ? "ALL" : "Critical")} title="3 Critical">3</button>
                <button className="tier-av av-high" onClick={() => setTier(tier === "High" ? "ALL" : "High")} title="4 High">4</button>
                <button className="tier-av av-mod" onClick={() => setTier(tier === "Moderate" ? "ALL" : "Moderate")} title="28 Moderate">28</button>
              </div>
            </div>
            <div className="gauge-mode-tabs">
              <button className={`gm-btn ${gaugeMode === "persist" ? "active" : ""}`} onClick={() => setGaugeMode("persist")}>Persistence</button>
              <button className={`gm-btn ${gaugeMode === "flood" ? "active" : ""}`} onClick={() => setGaugeMode("flood")}>Flood 300m</button>
              <button className={`gm-btn ${gaugeMode === "accuracy" ? "active" : ""}`} onClick={() => setGaugeMode("accuracy")}>Accuracy</button>
            </div>
          </div>
          <div className="gauge-svg-wrap">
            <svg viewBox="0 0 220 120" aria-hidden="true">
              <path d="M 22 106 A 88 88 0 0 1 198 106" fill="none" stroke="#ecefed" strokeWidth="18" strokeLinecap="round" />
              <path
                className="gauge-arc-fill"
                d="M 22 106 A 88 88 0 0 1 198 106"
                fill="none"
                stroke="#eea923"
                strokeWidth="18"
                strokeLinecap="round"
                strokeDasharray={arcLen}
                strokeDashoffset={arcOffset}
              />
            </svg>
            <div className="gauge-center">
              <div className="gauge-num">{gaugeInfo.pct.toFixed(1)}%</div>
              <div className="gauge-lbl">{gaugeInfo.lbl}</div>
            </div>
          </div>
        </section>
      </div>

      <ChatDrawer open={chatOpen} aiProvider={config.aiProvider} onClose={() => setChatOpen(false)} />
      <VisionModal patch={selectedPatch} open={visionOpen} onClose={() => setVisionOpen(false)} />
      <ReportModal patch={selectedPatch} mapboxToken={config.mapboxToken} open={reportOpen} onClose={() => setReportOpen(false)} />
    </div>
  );
}
