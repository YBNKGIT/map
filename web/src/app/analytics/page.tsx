"use client";

import { useEffect, useRef, useState } from "react";
import Chart from "chart.js/auto";

export default function AnalyticsPage() {
  const [bundle, setBundle] = useState<any>(null);
  const [error, setError] = useState("");
  const [lightboxSrc, setLightboxSrc] = useState<string | null>(null);
  const gapsRef = useRef<HTMLCanvasElement>(null);
  const areaRef = useRef<HTMLCanvasElement>(null);
  const floodRef = useRef<HTMLCanvasElement>(null);
  const featRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setLightboxSrc(null); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    fetch("/api/metrics")
      .then(async (r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then(setBundle)
      .catch((err) => setError(err.message || "Failed to load metrics."));
  }, []);

  useEffect(() => {
    if (!bundle) return;
    const { metrics: M, enrichment: ENR, v3 } = bundle;
    const instances: Chart[] = [];

    if (gapsRef.current) {
      const g = v3.patches_missing_service_within_500m;
      instances.push(
        new Chart(gapsRef.current, {
          type: "bar",
          data: {
            labels: ["Public Toilets", "Hospitals", "Schools", "Transit"],
            datasets: [{ data: [g.toilet, g.hospital, g.school, g.transit], backgroundColor: ["#dc4c3e", "#eea923", "#2563eb", "#0f766e"], borderRadius: 8 }],
          },
          options: { plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, max: 35 } } },
        })
      );
    }
    if (areaRef.current) {
      const ca = M.class_areas;
      instances.push(
        new Chart(areaRef.current, {
          type: "doughnut",
          data: {
            labels: ca.map((c: any) => `${c.class_name} (${c.area_sq_km.toFixed(2)} km²)`),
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

    return () => instances.forEach((c) => c.destroy());
  }, [bundle]);

  if (error) return <div className="page-scroll" style={{ color: "var(--danger)" }}>Error loading analytics: {error}</div>;
  if (!bundle) return <div className="page-scroll">Loading analytics from /api/metrics…</div>;

  const { metrics: M, enrichment: ENR, v3 } = bundle;
  const names = ["Water", "Veg/Open", "Formal", "Informal"];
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
        <div className="card"><div className="kpi-tile-lbl">Mapped Patches</div><div style={{ fontSize: 26, fontWeight: 800 }}>{M.mapped_informal_patches_ge_0_5ha}</div></div>
        <div className="card"><div className="kpi-tile-lbl">Holdout Accuracy</div><div style={{ fontSize: 26, fontWeight: 800 }}>{(M.validation.overall_accuracy * 100).toFixed(1)}%</div></div>
        <div className="card"><div className="kpi-tile-lbl">Flood Risk (&lt;300m)</div><div style={{ fontSize: 26, fontWeight: 800 }}>{ENR.riparian_exposure.within_300m.pct_of_informal}%</div></div>
      </div>

      <div className="timeline-row">
        {["2024", "2025", "2026"].map((yr) => {
          const scene = v3.scenes_3yr[yr] || {};
          const cloud = scene.tile_cloud_cover_pct ?? scene.cloud_pct ?? "—";
          return (
            <div key={yr} className="card">
              <div style={{ fontSize: 11, fontWeight: 800, color: "var(--amber-deep)" }}>
                {yr} SENTINEL-2{yr === "2024" ? " (METADATA)" : ""}
              </div>
              <div style={{ fontSize: 18, fontWeight: 800, marginTop: 2 }}>{scene.date || "—"}</div>
              <div style={{ fontSize: 11.5, color: "var(--muted)", marginTop: 3 }}>
                {scene.scene_id || "STAC"} • Cloud {cloud}%
              </div>
            </div>
          );
        })}
      </div>

      <div className="charts-grid">
        <div className="card"><h2>Unmapped OSM Services (&lt; 500 m)</h2><canvas ref={gapsRef} height={190} /></div>
        <div className="card"><h2>Commercial Check &amp; Elevation Risk</h2>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <div className="r-box"><div className="k">Min / Mean Elev.</div><div className="v">{v3.elevation_summary_m.min}m / {v3.elevation_summary_m.mean}m</div></div>
            <div className="r-box"><div className="k">Low-Lying (≤7m)</div><div className="v">{v3.elevation_summary_m.patches_low_lying_le_7m}</div></div>
            <div className="r-box"><div className="k">Commercial Edge</div><div className="v">{v3.commercial_check.patches_mixed_commercial_edge} flagged</div></div>
            <div className="r-box"><div className="k">Densifying (2025→26)</div><div className="v">{v3.trend_summary.densifying_patches} patches</div></div>
          </div>
        </div>
        <div className="card"><h2>Land Cover Breakdown</h2><canvas ref={areaRef} height={190} /></div>
        <div className="card"><h2>Riparian Flood-Risk Exposure</h2><canvas ref={floodRef} height={190} /></div>
        <div className="card"><h2>Top 10 Predictive Features</h2><canvas ref={featRef} height={200} /></div>
        <div className="card">
          <h2>400 m Spatially-Blocked Confusion Matrix</h2>
          <table className="cm-table">
            <thead><tr><th>Ref \ Pred</th>{names.map((n) => <th key={n}>{n}</th>)}</tr></thead>
            <tbody>
              {M.validation.confusion_matrix.map((row: number[], i: number) => {
                const sum = row.reduce((a, b) => a + b, 0) || 1;
                return (
                  <tr key={i}>
                    <th>{names[i]}</th>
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
