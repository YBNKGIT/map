"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Droplets, Eye, Heart, MessageCircle, Search, SlidersHorizontal, Thermometer } from "lucide-react";
import type { AmenityFeature, OfficialSlumFeature, PatchFeature, PublicConfig } from "@/lib/types";
import ChatDrawer from "./ChatDrawer";
import VisionModal from "./VisionModal";
import ReportModal from "./ReportModal";

const ChennaiMap = dynamic(() => import("./ChennaiMap"), { ssr: false });

const TOUR_STOPS = [
  { id: "INF-02", title: "Chintadripet Riverbend (Critical • 72.0)", desc: "38.64 ha dense loop hugging the Cooum River directly (0 m min distance).", lat: 13.07423, lon: 80.26971, zoom: 14.5 },
  { id: "INF-05", title: "Naniappa Street (#1 Priority • 79.5)", desc: "Buckingham Canal corridor: 12.68 ha, ISLI 0.859, commercial edge check.", lat: 13.08499, lon: 80.27768, zoom: 15 },
  { id: "INF-01", title: "Triplicane Core (Largest • 78.89 ha)", desc: "Largest continuous dense built-up area (4.88% of AOI).", lat: 13.05807, lon: 80.27129, zoom: 14.5 },
  { id: "INF-03", title: "Adithanar Road (High • 64.6)", desc: "18.53 ha patch, no mapped public toilet within 500 m (742 m).", lat: 13.0701, lon: 80.26554, zoom: 15 },
  { id: "INF-08", title: "Thakker Street (High • 62.5)", desc: "7.77 ha patch with 26.1% within 100 m of water.", lat: 13.08523, lon: 80.25615, zoom: 15 },
  { id: "", title: "Official Slums • Gandhi Nagar", desc: "Largest official slum area here (4.34 ha). Our model marked none of it, so the official layer comes first.", lat: 13.07891, lon: 80.27914, zoom: 15.5 },
];

export default function DashboardClient() {
  const params = useSearchParams();
  const tourParam = params.get("tour");
  const patchParam = params.get("patch");
  const resetParam = params.get("reset");

  const [config, setConfig] = useState<PublicConfig>({ mapboxToken: "", maptilerKey: "", hasAI: false, aiProvider: "offline", hasWeatherKey: false });
  const [patches, setPatches] = useState<PatchFeature[]>([]);
  const [corridors, setCorridors] = useState<any>(null);
  const [amenities, setAmenities] = useState<AmenityFeature[]>([]);
  const [officialSlums, setOfficialSlums] = useState<OfficialSlumFeature[]>([]);
  const [showOfficial, setShowOfficial] = useState(true);
  const [metricsBundle, setMetricsBundle] = useState<any>(null);
  const [bookmarks, setBookmarks] = useState<string[]>([]);
  const [weather, setWeather] = useState<{ tempC: number | null; source: string }>({ tempC: null, source: "" });
  const [loadError, setLoadError] = useState("");

  const [tier, setTier] = useState("ALL");
  const [overlay, setOverlay] = useState("none");
  const [basemap, setBasemap] = useState<"light" | "osm" | "sat">("light");
  const [corridorMode, setCorridorMode] = useState("none");
  const [amenityFilter, setAmenityFilter] = useState("none");
  const [opacity, setOpacity] = useState(0.55);
  const [swipeOn, setSwipeOn] = useState(false);

  const [selectedId, setSelectedId] = useState(patchParam || "INF-02");
  const [searchQ, setSearchQ] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [gaugeMode, setGaugeMode] = useState<"persist" | "flood" | "accuracy">("persist");
  const [chatOpen, setChatOpen] = useState(false);
  const [visionOpen, setVisionOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [tourIdx, setTourIdx] = useState<number>(tourParam ? 0 : -1);

  const initialLoadDoneRef = useRef(false);
  const searchShellRef = useRef<HTMLDivElement>(null);

  // Sync URL query params when navigating from sidebar or /patches
  useEffect(() => {
    if (patchParam) {
      setTier("ALL");
      setSelectedId(patchParam.toUpperCase());
    }
  }, [patchParam]);

  useEffect(() => {
    if (tourParam) {
      setTier("ALL");
      setTourIdx(0);
      setSelectedId(TOUR_STOPS[0].id);
    }
  }, [tourParam]);

  useEffect(() => {
    if (resetParam) {
      setTier("ALL");
      setTourIdx(-1);
      setSelectedId("INF-02");
    }
  }, [resetParam]);

  // Close search dropdown on click outside / Escape
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (searchShellRef.current && !searchShellRef.current.contains(e.target as Node)) {
        setSearchOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSearchOpen(false);
        setTourIdx(-1);
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  // Initial bundle fetch
  useEffect(() => {
    const safeJson = async (url: string) => {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`${url} returned HTTP ${r.status}`);
      return r.json();
    };
    Promise.all([
      safeJson("/api/public-config"),
      safeJson("/api/patches"),
      safeJson("/api/corridors"),
      safeJson("/api/amenities"),
      safeJson("/api/metrics"),
      safeJson("/api/bookmarks"),
      safeJson("/api/official-slums"),
      safeJson("/api/weather").catch(() => ({ tempC: null, source: "unavailable" })),
    ])
      .then(([cfg, pat, cor, am, met, bm, off, wx]) => {
        setConfig(cfg);
        setPatches(pat.features || []);
        setCorridors(cor);
        setAmenities(am.features || []);
        setMetricsBundle(met);
        setBookmarks(bm.bookmarks || []);
        setOfficialSlums(off.features || []);
        if (wx && wx.tempC != null) setWeather(wx);
        initialLoadDoneRef.current = true;
      })
      .catch((err) => setLoadError(err.message || "Failed to load dashboard data."));
  }, []);

  // Re-fetch filtered patches from backend API when tier changes (skip duplicate initial fetch)
  useEffect(() => {
    if (!initialLoadDoneRef.current) return;
    const controller = new AbortController();
    fetch(`/api/patches?tier=${encodeURIComponent(tier)}`, { signal: controller.signal })
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((d) => {
        const next: PatchFeature[] = d.features || [];
        setPatches(next);
        // Never leave Location card / callout blank if selectedId is filtered out
        if (next.length > 0 && !next.some((f) => f.properties.patch_id === selectedId)) {
          setSelectedId(next[0].properties.patch_id);
        }
      })
      .catch((err) => {
        if (err.name !== "AbortError") setLoadError("Unable to filter patches right now.");
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
    try {
      const res = await fetch("/api/bookmarks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ patchId: pid }),
      });
      if (!res.ok) return;
      const d = await res.json();
      setBookmarks(d.bookmarks || []);
    } catch {
      // ignore transient bookmark error
    }
  }

  const gaugeInfo = useMemo(() => {
    const persistPct = metricsBundle?.v3?.trend_summary?.persistence_pct ?? metricsBundle?.enrichment?.informal_persistence_pct ?? 88.6;
    const studyKm2 = metricsBundle?.metrics?.study_area_sq_km ?? 16.16;
    if (gaugeMode === "flood") {
      const w300 = metricsBundle?.enrichment?.riparian_exposure?.within_300m;
      const pct = w300?.pct_of_informal ?? 51.2;
      const km2 = w300?.area_sq_km ?? 1.333;
      return { title: "Flood Exposure", pct, lbl: "Within 300 m Water", sub: `${km2} km² near Cooum River & Buckingham Canal.` };
    }
    if (gaugeMode === "accuracy") {
      const val = metricsBundle?.metrics?.validation;
      const pct = (val?.per_class?.[3]?.precision ?? 0.6889) * 100;
      const official = metricsBundle?.groundTruth?.boundaries?.precision;
      return { title: "Model Self-Check", pct, lbl: "Precision vs Own Rules", sub: `Against this project's own rules.${official != null ? ` Against official slum boundaries: ${(official * 100).toFixed(1)}%.` : " Not checked against field data."}` };
    }
    return { title: "Persistence", pct: persistPct, lbl: "Persistent Pixels", sub: `${persistPct}% persistent across 2025–2026 in ${studyKm2} km² corridor.` };
  }, [gaugeMode, metricsBundle]);

  const arcLen = 276.46;
  const arcOffset = arcLen * (1 - Math.max(0, Math.min(100, gaugeInfo.pct)) / 100);

  const p = selectedPatch?.properties;
  const satPreviewUrl = useMemo(() => {
    if (!p) return "/demo/overlay_truecolor.png";
    if (overlay && ["isli", "ndvi", "dndbi", "baseline", "classified"].includes(overlay)) {
      return `/demo/overlay_${overlay}.png`;
    }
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
  const landuseText = p?.landuse_check || "Predominantly Residential";
  const landuseBadge = landuseText.includes("Commercial")
    ? { label: "Commercial Edge", cls: "warn" }
    : landuseText.includes("Verify")
      ? { label: "Verify Retail", cls: "warn" }
      : { label: "Residential", cls: "ok" };

  const tierCounts = metricsBundle?.enrichment?.priority_tier_counts || { Critical: 3, High: 4, Moderate: 28 };

  return (
    <div className="dashboard-view">
      {loadError && (
        <div style={{ background: "var(--danger-soft)", color: "var(--danger)", padding: "8px 12px", borderRadius: 10, fontSize: 12, fontWeight: 600 }}>
          {loadError}
        </div>
      )}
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
            officialSlums={officialSlums}
            showOfficial={showOfficial}
            basemap={basemap}
            overlay={overlay}
            opacity={opacity}
            corridors={corridorMode}
            swipeOn={swipeOn}
            mapboxToken={config.mapboxToken}
            maptilerKey={config.maptilerKey}
            tourTarget={activeTour ? { lat: activeTour.lat, lon: activeTour.lon, zoom: activeTour.zoom } : null}
            resetSignal={resetParam}
          />
        )}

        <div className="map-topbar">
          <div className="search-shell" ref={searchShellRef}>
            <div className="search-box">
              <Search size={15} color="#848e8a" />
              <input
                value={searchQ}
                onChange={(e) => { setSearchQ(e.target.value); setSearchOpen(true); }}
                onFocus={() => setSearchOpen(true)}
                placeholder="Search neighbourhood ID or street..."
                aria-label="Search neighbourhood ID or street"
              />
            </div>
            {searchOpen && searchMatches.length > 0 && (
              <div className="search-results">
                {searchMatches.map((f) => (
                  <button
                    key={f.properties.patch_id}
                    type="button"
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
            <button type="button" className={`pill-action ${showOfficial ? "active" : ""}`} aria-pressed={showOfficial} onClick={() => setShowOfficial((v) => !v)}>
              Official slums
            </button>
            <select className="pill-select" aria-label="Filter by priority tier" value={tier} onChange={(e) => setTier(e.target.value)}>
              <option value="ALL">Tier: All (35)</option>
              <option value="Critical">Critical ({tierCounts.Critical})</option>
              <option value="High">High ({tierCounts.High})</option>
              <option value="Moderate">Moderate ({tierCounts.Moderate})</option>
            </select>
            <select className="pill-select" aria-label="Select raster overlay" value={overlay} onChange={(e) => setOverlay(e.target.value)}>
              <option value="none">Show: Clean Map</option>
              <option value="classified">Show: Classified</option>
              <option value="isli">Show: ISLI Index</option>
              <option value="ndvi">Show: NDVI</option>
              <option value="dndbi">Show: ΔNDBI Change</option>
              <option value="baseline">Show: 2025 Baseline</option>
              <option value="truecolor">Show: 2026 True Color</option>
            </select>
            <select className="pill-select" aria-label="Select basemap style" value={basemap} onChange={(e) => setBasemap(e.target.value as "light" | "osm" | "sat")}>
              <option value="light">Map: Light Clean</option>
              <option value="osm">Map: Streets</option>
              <option value="sat">Map: Satellite</option>
            </select>
            <select className="pill-select" aria-label="Toggle corridors" value={corridorMode} onChange={(e) => setCorridorMode(e.target.value)}>
              <option value="none">Corridors: Off</option>
              <option value="water">Waterways Only</option>
              <option value="rail">Rail / MRTS Only</option>
              <option value="both">All Corridors</option>
            </select>
            <select className="pill-select" aria-label="Toggle civic services" value={amenityFilter} onChange={(e) => setAmenityFilter(e.target.value)}>
              <option value="none">Services: Off</option>
              <option value="all">Services: All (292)</option>
              <option value="school">Schools (62)</option>
              <option value="hospital">Hospitals (99)</option>
              <option value="transit">Transit (119)</option>
              <option value="toilet">Toilets (12)</option>
            </select>
            <button type="button" className={`pill-action ${swipeOn ? "active" : ""}`} onClick={() => setSwipeOn((v) => !v)}>
              <SlidersHorizontal size={13} /> Swipe
            </button>
          </div>
        </div>

        <div className="map-bottom-left">
          <div className="mini-legend">
            <span className="leg-item"><span className="leg-dot" style={{ background: "#be185d", borderRadius: 2 }} />Official slums ({officialSlums.length})</span>
            <span className="leg-item"><span className="leg-dot" style={{ background: "#dc4c3e" }} />Dense: critical ({tierCounts.Critical})</span>
            <span className="leg-item"><span className="leg-dot" style={{ background: "#eea923" }} />Dense: other</span>
            <span style={{ borderLeft: "1px solid var(--border)", paddingLeft: 8, color: "var(--ink-soft)" }}>
              {providerLabel}{weather.tempC != null ? ` • ${weather.tempC}°C` : ""}
            </span>
          </div>
          <div className="opacity-chip" style={{ opacity: overlay === "none" ? 0.5 : 1 }}>
            <span>Overlay</span>
            <input
              type="range"
              aria-label="Overlay opacity"
              min={0}
              max={1}
              step={0.05}
              value={opacity}
              onChange={(e) => setOpacity(parseFloat(e.target.value))}
            />
            <span>{Math.round(opacity * 100)}%</span>
          </div>
        </div>

        <button type="button" className="map-fab" onClick={() => setChatOpen((v) => !v)} title="Ask AI Assistant" aria-label="Ask AI Assistant">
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
                type="button"
                aria-label="Previous tour stop"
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
                type="button"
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
                type="button"
                aria-label="Close guided tour"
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
                  {p ? `Dense built-up area ${p.patch_id} (${p.area_ha.toFixed(2)} ha • ${p.pct_of_aoi.toFixed(2)}% of AOI)` : "Click any pin on the map"}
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
                    <span className={`info-chip ${landuseBadge.cls}`}>
                      {landuseBadge.label}
                    </span>
                    {p.official_match_pct != null && (
                      <span className={`info-chip ${p.official_match_pct >= 50 ? "danger" : ""}`} title="Share of this area inside an official slum boundary">
                        {p.official_match_pct >= 50 ? "Matches" : "In"} official slum: {p.official_match_pct.toFixed(0)}%
                      </span>
                    )}
                    <button type="button" className="report-btn amber" onClick={() => setVisionOpen(true)}>AI Vision</button>
                    <button type="button" className="report-btn" onClick={() => setReportOpen(true)}>1-Page Report</button>
                  </div>
                )}
              </div>
              {p && (
                <button
                  type="button"
                  className={`fav-btn ${bookmarks.includes(p.patch_id) ? "saved" : ""}`}
                  onClick={() => toggleBookmark(p.patch_id)}
                  title="Save bookmark to server"
                  aria-label="Bookmark patch"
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
                {config.mapboxToken && !["isli", "ndvi", "dndbi", "baseline", "classified"].includes(overlay) ? "Mapbox Satellite @2x" : "Sentinel-2 10m"}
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
                <button type="button" className="tier-av av-crit" onClick={() => setTier(tier === "Critical" ? "ALL" : "Critical")} aria-label="Filter 3 Critical patches" title="3 Critical">{tierCounts.Critical}</button>
                <button type="button" className="tier-av av-high" onClick={() => setTier(tier === "High" ? "ALL" : "High")} aria-label="Filter 4 High patches" title="4 High">{tierCounts.High}</button>
                <button type="button" className="tier-av av-mod" onClick={() => setTier(tier === "Moderate" ? "ALL" : "Moderate")} aria-label="Filter 28 Moderate patches" title="28 Moderate">{tierCounts.Moderate}</button>
              </div>
            </div>
            <div className="gauge-mode-tabs">
              <button type="button" className={`gm-btn ${gaugeMode === "persist" ? "active" : ""}`} onClick={() => setGaugeMode("persist")}>Persistence</button>
              <button type="button" className={`gm-btn ${gaugeMode === "flood" ? "active" : ""}`} onClick={() => setGaugeMode("flood")}>Flood 300m</button>
              <button type="button" className={`gm-btn ${gaugeMode === "accuracy" ? "active" : ""}`} onClick={() => setGaugeMode("accuracy")}>Self-check</button>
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
      {corridors && (
        <ReportModal patch={selectedPatch} bounds={corridors.bounds} mapboxToken={config.mapboxToken} open={reportOpen} onClose={() => setReportOpen(false)} />
      )}
    </div>
  );
}
