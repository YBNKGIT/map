"use client";

import { useEffect, useRef, useState } from "react";
import Chart from "chart.js/auto";
import type { GroundTruth, OfficialSlumFeature } from "@/lib/types";

// The data files keep the original class names; the app shows what the model really detects.
const CLASS_LABELS = ["Water", "Vegetation & open", "Other built-up", "Dense built-up"];

export default function AnalyticsPage() {
  const [bundle, setBundle] = useState<any>(null);
  const [slums, setSlums] = useState<OfficialSlumFeature["properties"][]>([]);
  const [trend3yr, setTrend3yr] = useState<any>(null);
  const [roadReg, setRoadReg] = useState<any>(null);
  const [error, setError] = useState("");
  const [lightboxSrc, setLightboxSrc] = useState<string | null>(null);
  const gapsRef = useRef<HTMLCanvasElement>(null);
  const areaRef = useRef<HTMLCanvasElement>(null);
  const floodRef = useRef<HTMLCanvasElement>(null);
  const featRef = useRef<HTMLCanvasElement>(null);
  const trendRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setLightboxSrc(null); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    const load = async (url: string) => {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    };
    const loadOpt = async (url: string) => {
      try {
        const r = await fetch(url);
        return r.ok ? r.json() : null;
      } catch {
        return null;
      }
    };
    Promise.all([
      load("/api/metrics"),
      load("/api/official-slums"),
      loadOpt("/outputs/trend_3yr.json"),
      loadOpt("/outputs/osm_road_regularity.json"),
    ])
      .then(([m, s, t3, rr]) => {
        setSlums(s.features.map((f: OfficialSlumFeature) => f.properties));
        setTrend3yr(t3);
        setRoadReg(rr);
        setBundle(m);
      })
      .catch((err) => setError(err.message || "Failed to load metrics."));
  }, []);

  useEffect(() => {
    if (!bundle) return;
    const { metrics: M, enrichment: ENR, v3 } = bundle;
    const instances: Chart[] = [];

    if (gapsRef.current) {
      const g = v3.patches_missing_service_within_500m;
      const cats = ["toilet", "hospital", "school", "transit"];
      const checked = slums.filter((s) => s.missing_services_500m);
      const share = (n: number, total: number) => (total ? Math.round((n / total) * 100) : 0);
      instances.push(
        new Chart(gapsRef.current, {
          type: "bar",
          data: {
            labels: ["Public Toilets", "Hospitals", "Schools", "Transit"],
            datasets: [
              { label: `Official slums (${checked.length})`, data: cats.map((c) => share(checked.filter((s) => s.missing_services_500m!.includes(c)).length, checked.length)), backgroundColor: "#be185d", borderRadius: 6 },
              { label: "Dense built-up areas (35)", data: cats.map((c) => share(g[c], 35)), backgroundColor: "#eea923", borderRadius: 6 },
            ],
          },
          options: { plugins: { legend: { position: "bottom" } }, scales: { y: { beginAtZero: true, max: 100, ticks: { callback: (v) => `${v}%` } } } },
        })
      );
    }
    if (areaRef.current) {
      const ca = M.class_areas;
      instances.push(
        new Chart(areaRef.current, {
          type: "doughnut",
          data: {
            labels: ca.map((c: any) => `${CLASS_LABELS[c.class_id]} (${c.area_sq_km.toFixed(2)} km²)`),
            datasets: [{ data: ca.map((c: any) => c.area_sq_km), backgroundColor: ["#0284c7", "#15803d", "#cbd5e1", "#eea923"], borderWidth: 3, borderColor: "#fff" }],
          },
          options: { cutout: "60%", plugins: { legend: { position: "bottom" } } },
        })
      );
    }
    if (floodRef.current) {
      const exp = ENR.riparian_exposure;
      instances.push(
        new Chart(floodRef.current, {
          type: "bar",
          data: {
            labels: ["≤ 50 m", "≤ 100 m", "≤ 200 m", "≤ 300 m"],
            datasets: [{ data: [exp.within_50m.pct_of_informal, exp.within_100m.pct_of_informal, exp.within_200m.pct_of_informal, exp.within_300m.pct_of_informal], backgroundColor: ["#dc4c3e", "#e57a25", "#eea923", "#111315"], borderRadius: 8 }],
          },
          options: { plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, max: 65 } } },
        })
      );
    }
    if (featRef.current) {
      const fi = M.top_feature_importances.slice(0, 10);
      instances.push(
        new Chart(featRef.current, {
          type: "bar",
          data: { labels: fi.map((x: any) => x.feature), datasets: [{ data: fi.map((x: any) => x.importance), backgroundColor: "#111315", borderRadius: 6 }] },
          options: { indexAxis: "y", plugins: { legend: { display: false } } },
        })
      );
    }
    if (trendRef.current && trend3yr?.informal_class_overall) {
      const ov = trend3yr.informal_class_overall;
      instances.push(
        new Chart(trendRef.current, {
          type: "line",
          data: {
            labels: ["2024-03-30", "2025-02-13", "2026-03-05"],
            datasets: [
              { label: "Mean NDBI (Built-up)", data: ov.ndbi_series, borderColor: "#b45309", backgroundColor: "#eea923", tension: 0.25, pointRadius: 5 },
              { label: "Mean NDVI (Vegetation)", data: ov.ndvi_series, borderColor: "#15803d", backgroundColor: "#15803d", tension: 0.25, pointRadius: 5 },
            ],
          },
          options: { plugins: { legend: { position: "bottom" } }, scales: { y: { min: 0.08, max: 0.16 } } },
        })
      );
    }

    return () => instances.forEach((c) => c.destroy());
  }, [bundle, slums, trend3yr]);

  if (error) return <div className="page-scroll" style={{ color: "var(--danger)" }}>Error loading analytics: {error}</div>;
  if (!bundle) return <div className="page-scroll">Loading analytics from /api/metrics…</div>;

  const { metrics: M, v3 } = bundle;
  const gt: GroundTruth | null = bundle.groundTruth ?? null;
  const inf = M.validation.per_class[3];
  const pct = (v: number | null | undefined) => (v == null ? "—" : `${(v * 100).toFixed(1)}%`);
  const gallery = [
    { title: "Side-by-Side Map", src: "/outputs/informal_neighbourhoods_map.png" },
    { title: "Spectral Indices & ISLI", src: "/outputs/spectral_indices_and_isli.png" },
    { title: "Validation Dashboard", src: "/outputs/validation_and_stats.png" },
  ];

  return (
    <div className="page-scroll">
      <div className="page-head">
        <div>
          <h1>Analytics &amp; Validation Maps</h1>
          <p>Loaded dynamically from <code>/api/metrics</code> • Central Chennai ({M.study_area_sq_km} km²)</p>
        </div>
      </div>

      <div className="kpi-row-4">
        <div className="card"><div className="kpi-tile-lbl">Study Area</div><div style={{ fontSize: 26, fontWeight: 800 }}>{M.study_area_sq_km} km²</div></div>
        <div className="card"><div className="kpi-tile-lbl">Official Slum Areas</div><div style={{ fontSize: 26, fontWeight: 800 }}>{slums.length}</div></div>
        <div className="card"><div className="kpi-tile-lbl">Official Slums Within 100 m of Water</div><div style={{ fontSize: 26, fontWeight: 800 }}>{slums.filter((s) => s.dist_water_m <= 100).length} of {slums.length}</div></div>
        <div className="card"><div className="kpi-tile-lbl">Dense Areas Found by Model</div><div style={{ fontSize: 26, fontWeight: 800 }}>{M.mapped_informal_patches_ge_0_5ha}</div></div>
      </div>

      <div className="charts-grid">
        <div className="card">
          <h2>Self-Check: Does the Model Copy Our Rules?</h2>
          <div className="r-row"><span>Overall agreement (all 4 classes)</span><b>{pct(M.validation.overall_accuracy)}</b></div>
          <div className="r-row"><span>Dense class: precision</span><b>{pct(inf.precision)}</b></div>
          <div className="r-row"><span>Dense class: recall</span><b>{pct(inf.recall)}</b></div>
          <p style={{ fontSize: 11.5, color: "var(--muted)", marginTop: 8 }}>
            About {Math.round((1 - inf.precision) * 10)} in 10 pixels marked dense do not match even our own reference. That reference labels the top 22% of built-up pixels by ISLI score, so the total area follows from that cut-off. It is not a measured count.
          </p>
        </div>
        <div className="card">
          <h2>Independent Check: Is the Map Right?</h2>
          {!gt && (
            <p style={{ fontSize: 12.5, lineHeight: 1.6 }}>
              <b>Not done yet.</b> No official boundaries or field visits have been compared with this map, so its real-world accuracy is unknown. Treat every patch as a place to check, not a finding.
            </p>
          )}
          {gt?.boundaries && (
            <>
              <div className="r-row"><span>Compared with</span><b>{gt.boundaries.sources.join(", ")}</b></div>
              <div className="r-row"><span>Mapped area inside those boundaries</span><b>{pct(gt.boundaries.precision)}</b></div>
              <div className="r-row"><span>Same figure for a random guess</span><b>{pct(gt.boundaries.random_guess_precision)}</b></div>
              <div className="r-row"><span>Boundary area the map found</span><b>{pct(gt.boundaries.recall)}</b></div>
              {gt.boundaries.precision != null && gt.boundaries.random_guess_precision != null && gt.boundaries.precision <= gt.boundaries.random_guess_precision && (
                <p style={{ fontSize: 12.5, lineHeight: 1.6, marginTop: 8 }}>
                  <b>The map does no better than random guessing here.</b> It shows dense built-up areas, not confirmed informal settlements. The official list may be older than the satellite image and may miss unlisted settlements, but that is unlikely to explain a gap this large.
                </p>
              )}
            </>
          )}
          {gt?.points && (
            <>
              <div className="r-row"><span>Hand-labelled points</span><b>{gt.points.labelled_points}</b></div>
              <div className="r-row"><span>Mapped points that were informal</span><b>{pct(gt.points.precision)}</b></div>
              {gt.points.precision_ci95 && <div className="r-row"><span>95% range</span><b>{pct(gt.points.precision_ci95[0])} to {pct(gt.points.precision_ci95[1])}</b></div>}
            </>
          )}
          {gt && <p style={{ fontSize: 11.5, color: "var(--muted)", marginTop: 8 }}>Checked on {gt.checked_on}.</p>}
        </div>
      </div>

      <div className="timeline-row">
        {["2024", "2025", "2026"].map((yr) => {
          const scene = trend3yr?.scenes?.[yr] || v3.scenes_3yr[yr] || {};
          const cloud = scene.tile_cloud_cover_pct ?? scene.cloud_pct ?? "—";
          return (
            <div key={yr} className="card">
              <div style={{ fontSize: 11, fontWeight: 800, color: "var(--amber-deep)" }}>
                {yr} SENTINEL-2{trend3yr?.scenes?.[yr] ? " (MEASURED)" : ""}
              </div>
              <div style={{ fontSize: 18, fontWeight: 800, marginTop: 2 }}>{scene.date || "—"}</div>
              <div style={{ fontSize: 11.5, color: "var(--muted)", marginTop: 3 }}>
                {scene.scene_id || "STAC"} • Cloud {typeof cloud === "number" ? cloud.toFixed(2) : cloud}%
              </div>
            </div>
          );
        })}
      </div>

      {trend3yr?.informal_class_overall && (
        <div className="charts-grid">
          <div className="card">
            <h2>3-Year Spectral Trend (2024 → 2026, Measured)</h2>
            <canvas ref={trendRef} height={175} />
            <p style={{ fontSize: 11.5, color: "var(--muted)", marginTop: 8 }}>
              Informal-class mean (26,050 px): ΔNDBI <b>{trend3yr.informal_class_overall.dndbi_2024_2026 >= 0 ? "+" : ""}{trend3yr.informal_class_overall.dndbi_2024_2026.toFixed(4)}</b> • ΔNDVI <b>{trend3yr.informal_class_overall.dndvi_2024_2026.toFixed(4)}</b> • 3-yr persistence <b>{trend3yr.informal_class_overall.persistence_3yr_pct}%</b>.
            </p>
          </div>
          {roadReg?.aoi_summary && (
            <div className="card">
              <h2>OSM Commercial Polygons &amp; Road Regularity</h2>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <div className="r-box"><div className="k">Commercial Polygons</div><div className="v">{roadReg.aoi_summary.commercial_polygons_total} (+{roadReg.aoi_summary.commercial_nodes_total} pts)</div></div>
                <div className="r-box"><div className="k">Road Network (OSM)</div><div className="v">{roadReg.aoi_summary.road_total_length_km} km</div></div>
                <div className="r-box"><div className="k">High Comm. Overlap</div><div className="v">{roadReg.aoi_summary.commercial_edge_risk_counts.high_commercial_overlap} / 35 patches</div></div>
                <div className="r-box"><div className="k">Organic / Planned Grid</div><div className="v">{roadReg.aoi_summary.road_regularity_class_counts.organic_irregular} / {roadReg.aoi_summary.road_regularity_class_counts.planned_grid}</div></div>
              </div>
              <p style={{ fontSize: 11.5, color: "var(--muted)", marginTop: 8 }}>
                Road bearing entropy (median H<sub>norm</sub> = <b>{roadReg.aoi_summary.road_entropy_norm_stats.median.toFixed(3)}</b>): all 3 Critical patches are both <code>high_commercial_overlap</code> and <code>planned_grid</code>, while <code>INF-22</code> &amp; <code>INF-25</code> are both organic-road and top 2024→2026 densifying.
              </p>
            </div>
          )}
        </div>
      )}

      <div className="charts-grid">
        <div className="card"><h2>No Mapped Service Within 500 m</h2><canvas ref={gapsRef} height={190} /></div>
        <div className="card"><h2>Commercial Check &amp; Elevation Risk</h2>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <div className="r-box"><div className="k">Min / Mean Elev.</div><div className="v">{v3.elevation_summary_m.min}m / {v3.elevation_summary_m.mean}m</div></div>
            <div className="r-box"><div className="k">Low-Lying (≤7m)</div><div className="v">{v3.elevation_summary_m.patches_low_lying_le_7m}</div></div>
            <div className="r-box"><div className="k">Commercial Edge</div><div className="v">{v3.commercial_check.patches_mixed_commercial_edge} flagged</div></div>
            <div className="r-box"><div className="k">Densifying (2025→26)</div><div className="v">{v3.trend_summary.densifying_patches} patches</div></div>
          </div>
        </div>
        <div className="card"><h2>Land Cover Breakdown</h2><canvas ref={areaRef} height={190} /></div>
        <div className="card"><h2>Dense Built-Up Land Near Water</h2><canvas ref={floodRef} height={190} /></div>
        <div className="card"><h2>Top 10 Predictive Features</h2><canvas ref={featRef} height={200} /></div>
        <div className="card">
          <h2>400 m Spatially-Blocked Confusion Matrix</h2>
          <table className="cm-table">
            <thead><tr><th>Ref \ Pred</th>{CLASS_LABELS.map((n) => <th key={n}>{n}</th>)}</tr></thead>
            <tbody>
              {M.validation.confusion_matrix.map((row: number[], i: number) => {
                const sum = row.reduce((a, b) => a + b, 0) || 1;
                return (
                  <tr key={i}>
                    <th>{CLASS_LABELS[i]}</th>
                    {row.map((v, j) => {
                      const pct = (v / sum) * 100;
                      const alpha = Math.max(0.08, (pct / 100) * 0.9);
                      return (
                        <td key={j} style={{ background: `rgba(17,19,21,${alpha.toFixed(2)})`, color: pct > 50 ? "#fff" : "#111315" }}>
                          {pct.toFixed(1)}%<br /><span style={{ fontSize: 10, opacity: 0.78 }}>{v}</span>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="gallery-grid">
        {gallery.map((g) => (
          <div key={g.src} className="card">
            <h2>{g.title}</h2>
            <img
              src={g.src}
              alt={g.title}
              style={{ cursor: "zoom-in" }}
              onClick={() => setLightboxSrc(g.src)}
            />
          </div>
        ))}
      </div>

      {lightboxSrc && (
        <div className="modal-backdrop" onClick={() => setLightboxSrc(null)}>
          <img src={lightboxSrc} alt="Enlarged figure" style={{ maxWidth: "94%", maxHeight: "92vh", borderRadius: 12 }} />
        </div>
      )}
    </div>
  );
}
