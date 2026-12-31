"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import Chart from "chart.js/auto";
import type { GroundTruth, OfficialSlumFeature } from "@/lib/types";

// The data files keep the original class names; the app shows what the model really detects.
const CLASS_LABELS = ["Water", "Vegetation & open", "Other built-up", "Dense built-up"];

export default function AnalyticsPage() {
  const [bundle, setBundle] = useState<any>(null);
  const [slums, setSlums] = useState<OfficialSlumFeature["properties"][]>([]);
  const [trend3yr, setTrend3yr] = useState<any>(null);
  const [roadReg, setRoadReg] = useState<any>(null);
  const [ideamaps, setIdeamaps] = useState<any>(null);
  const [connectivity, setConnectivity] = useState<any>(null);
  const [gobGhsl, setGobGhsl] = useState<any>(null);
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
      loadOpt("/outputs/ideamaps_deprivation_score.json"),
      loadOpt("/outputs/street_connectivity.json"),
      loadOpt("/outputs/gob_ghsl_inventory.json"),
    ])
      .then(([m, s, t3, rr, im, sc, gg]) => {
        setSlums(s.features.map((f: OfficialSlumFeature) => f.properties));
        setTrend3yr(t3);
        setRoadReg(rr);
        setIdeamaps(im);
        setConnectivity(sc);
        setGobGhsl(gg);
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
  const fmtDelta = (d: number | null | undefined) => (d == null ? "—" : d > 0 ? `+${d}` : d < 0 ? `−${Math.abs(d)}` : "0");
  const confShort = (tier: string | undefined) =>
    tier === "strong_commercial_confounder"
      ? "Strong confounder"
      : tier === "minor_edge_overlap"
      ? "Minor edge"
      : tier === "mixed_edge_no_overlap"
      ? "Mixed edge"
      : tier === "residential_candidate_clear"
      ? "Clear residential"
      : tier || "—";

  const imSummary = ideamaps?.summary ?? null;
  const imTiers = imSummary?.triage_tier_counts ?? null;
  const imGt = imSummary?.ground_truth_cross_note ?? null;
  const imTop5 = Array.isArray(ideamaps?.top_5_residential_candidate_triage)
    ? ideamaps.top_5_residential_candidate_triage
    : [];
  const imConfoundedHighlight = Array.isArray(ideamaps?.top_commercial_confounded_patches)
    ? ideamaps.top_commercial_confounded_patches.filter((p: any) => p.patch_id === "INF-02" || p.patch_id === "INF-05")
    : [];

  const scAoi = connectivity?.aoi_summary ?? null;
  const scBldg = scAoi?.all_osm_buildings_to_road_m ?? null;
  const scNodes = scAoi?.aoi_road_graph_nodes ?? null;
  const scTiers = scAoi?.patch_tier_counts ?? null;
  const scTop5 = Array.isArray(scAoi?.top_5_most_constrained) ? scAoi.top_5_most_constrained : [];

  const gobV3 = gobGhsl?.google_open_buildings?.dataset_v3 ?? null;
  const gobTile = gobV3?.official_csv_cross_verification?.matching_tiles_by_wkt_intersection?.[0] ?? null;
  const gobTemp = gobGhsl?.google_open_buildings?.dataset_2_5d_temporal ?? null;
  const ghslTile = gobGhsl?.ghsl_jrc?.tile_index ?? null;
  const ghslAws = gobGhsl?.ghsl_jrc?.endpoints?.aws_open_data_mirror ?? null;
  const ghslAwsProbes = ghslAws?.endpoint_probes ? Object.values<any>(ghslAws.endpoint_probes) : [];
  const ghslAwsOkCount = ghslAwsProbes.filter((p) => p?.http_status === 200).length;
  const ghslBuiltEpochs: string[] = Array.isArray(ghslAws?.available_epochs_54009?.ghs_built_s_100m)
    ? ghslAws.available_epochs_54009.ghs_built_s_100m
    : [];
  const ghslEpochRange = ghslBuiltEpochs.length
    ? `${ghslBuiltEpochs[0]}–${ghslBuiltEpochs[ghslBuiltEpochs.length - 1]}`
    : "—";
  const osmGap = gobGhsl?.osm_building_gap_audit ?? null;
  const osmGapRaster = osmGap?.aoi_summary?.raster_coverage_audit ?? null;
  const osmGapTiers = osmGap?.patch_gap_summary?.tier_counts ?? null;
  const osmHighGapPatches = Array.isArray(osmGap?.patches)
    ? osmGap.patches
        .filter((p: any) => p.gap_priority_tier === "High Value Gap")
        .sort((a: any, b: any) => b.gob_value_score - a.gob_value_score)
    : [];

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

      {ideamaps?.summary && (
        <div className="card">
          <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "baseline", gap: 8, marginBottom: 10 }}>
            <h2 style={{ marginBottom: 0 }}>IDEAMAPS 4-Domain Deprivation &amp; Confounder Triage</h2>
            <span style={{ fontSize: 11.5, color: "var(--muted)" }}>
              Weights: D1 Built-Form {Math.round((ideamaps.methodology?.domain_weights?.built_form_morphology ?? 0) * 100)}% • D2 Hazard {Math.round((ideamaps.methodology?.domain_weights?.environmental_hazard ?? 0) * 100)}% • D3 Civic {Math.round((ideamaps.methodology?.domain_weights?.osm_civic_access_gap ?? 0) * 100)}% • D4 Residential {Math.round((ideamaps.methodology?.domain_weights?.residential_confidence ?? 0) * 100)}%
            </span>
          </div>

          <div className="kpi-row-4" style={{ marginBottom: 12 }}>
            <div className="r-box" style={{ background: "var(--danger-soft)" }}>
              <div className="k" style={{ color: "var(--danger)" }}>Tier 1 · Priority Triage</div>
              <div className="v">{imTiers?.["Tier 1 - Priority Field Triage"] ?? "—"} patches</div>
            </div>
            <div className="r-box" style={{ background: "var(--amber-soft)" }}>
              <div className="k" style={{ color: "var(--amber-deep)" }}>Tier 2 · Secondary Triage</div>
              <div className="v">{imTiers?.["Tier 2 - Secondary Field Triage"] ?? "—"} patches</div>
            </div>
            <div className="r-box" style={{ background: "var(--teal-soft)" }}>
              <div className="k" style={{ color: "var(--teal)" }}>Tier 3 · Lower / Monitor</div>
              <div className="v">{imTiers?.["Tier 3 - Lower Triage / Monitor"] ?? "—"} patches</div>
            </div>
            <div className="r-box">
              <div className="k">Verify Land-Use (Confounder)</div>
              <div className="v">{imTiers?.["Verify Land-Use First (Commercial Confounder)"] ?? "—"} patches</div>
            </div>
          </div>

          <div className="charts-grid" style={{ marginBottom: 12 }}>
            <div style={{ border: "1px solid var(--border)", borderRadius: 14, padding: "12px 14px" }}>
              <div className="r-row"><span>Index range (0–100, {imSummary.patch_count} patches)</span><b>{imSummary.ideamaps_score_stats?.min} – {imSummary.ideamaps_score_stats?.max} (med {imSummary.ideamaps_score_stats?.median})</b></div>
              <div className="r-row"><span>Spearman vs legacy priority</span><b>{imSummary.spearman_old_vs_ideamaps?.toFixed(4)}</b></div>
              <div className="r-row"><span>Spearman vs raw 3-domain physical</span><b>{imSummary.spearman_old_vs_raw_physical?.toFixed(4)}</b></div>
              <div className="r-row"><span>Confounder tiers (strong / minor / mixed / clear)</span><b>{imSummary.confounder_tier_counts?.strong_commercial_confounder} / {imSummary.confounder_tier_counts?.minor_edge_overlap} / {imSummary.confounder_tier_counts?.mixed_edge_no_overlap} / {imSummary.confounder_tier_counts?.residential_candidate_clear}</b></div>
            </div>
            <div style={{ border: "1px solid var(--border)", borderRadius: 14, padding: "12px 14px", fontSize: 12, lineHeight: 1.55 }}>
              <div style={{ fontWeight: 700, marginBottom: 4 }}>Directional Rank Shift Check (KML NOT used as input)</div>
              {Array.isArray(imGt?.high_overlap_patches_ge_50pct) && (
                <p style={{ marginBottom: 6 }}>
                  Both ≥50% official-overlap patches rise sharply:{" "}
                  {imGt.high_overlap_patches_ge_50pct.map((p: any, idx: number) => (
                    <span key={p.patch_id}>
                      {idx > 0 ? " and " : ""}
                      <b>{p.patch_id}</b> ({p.official_slum_overlap_pct.toFixed(1)}% overlap): #{p.old_rank}→#{p.new_rank} (<b>{fmtDelta(p.rank_delta)}</b>, score {p.ideamaps_triage_index.toFixed(1)})
                    </span>
                  ))}{" "}
                  (mean rank {imGt.mean_rank_high_overlap_old?.toFixed(1)}→{imGt.mean_rank_high_overlap_new?.toFixed(1)}).
                </p>
              )}
              {imConfoundedHighlight.length > 0 && (
                <p style={{ color: "var(--ink-soft)" }}>
                  Top commercial confounders drop:{" "}
                  {imConfoundedHighlight.map((p: any, idx: number) => (
                    <span key={p.patch_id}>
                      {idx > 0 ? " and " : ""}
                      <b>{p.patch_id}</b> ({p.nearest_locality}, {Math.round(p.approx_overlap_area_m2).toLocaleString()} m²): #{p.old_rank}→#{p.new_rank} (<b>{fmtDelta(p.rank_delta)}</b>)
                    </span>
                  ))}.
                </p>
              )}
            </div>
          </div>

          <h3 style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 6 }}>Top 5 Residential-Candidate Field-Triage Patches</h3>
          <div className="table-wrap" style={{ marginBottom: 10 }}>
            <table className="clean-table">
              <thead>
                <tr>
                  <th>Rank</th><th>Patch</th><th>Nearest Locality</th><th>IDEAMAPS</th><th>Raw Phys</th><th>Old→New (Δ)</th><th>Confounder Tier</th><th>H<sub>norm</sub></th><th>Water ≤100m</th><th>Toilet (OSM)</th>
                </tr>
              </thead>
              <tbody>
                {imTop5.map((p: any) => (
                  <tr key={p.patch_id}>
                    <td><b>#{p.triage_priority_rank}</b></td>
                    <td><b>{p.patch_id}</b></td>
                    <td>{p.nearest_locality}</td>
                    <td><b>{p.ideamaps_triage_index.toFixed(1)}</b></td>
                    <td>{p.physical_deprivation_raw_0_100.toFixed(1)}</td>
                    <td style={{ color: "var(--teal)", fontWeight: 700 }}>#{p.old_rank}→#{p.new_rank} ({fmtDelta(p.rank_delta)})</td>
                    <td>{confShort(p.commercial_confounder_tier)}</td>
                    <td>{p.orientation_entropy_norm?.toFixed(3) ?? "—"}</td>
                    <td>{p.pct_within_100m_water != null ? `${p.pct_within_100m_water.toFixed(1)}%` : "—"}</td>
                    <td>{p.nearest_toilet_m_v3 != null ? `${p.nearest_toilet_m_v3} m` : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="callout-note" style={{ fontSize: 11.5, padding: "10px 13px" }}>
            <strong>Caveat:</strong> {ideamaps.metadata?.primary_caveat}. Environmental hazard inputs are screening proxies (NOT flood probability), and OSM maps only 12 public toilets across the AOI.
          </div>
        </div>
      )}

      {scAoi && (
        <div className="card">
          <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "baseline", gap: 8, marginBottom: 10 }}>
            <h2 style={{ marginBottom: 0 }}>Million Neighborhoods Last-Mile Access</h2>
            <span style={{ fontSize: 11.5, color: "var(--muted)" }}>
              {scAoi.total_osm_buildings?.toLocaleString()} OSM buildings • {connectivity.metadata?.road_sources?.primary_way_count?.toLocaleString()} padded motorable ways ({connectivity.metadata?.road_sources?.primary_total_length_km} km)
            </span>
          </div>

          <div className="kpi-row-4" style={{ marginBottom: 10 }}>
            <div className="r-box"><div className="k">AOI Bldg→Road Median / p90</div><div className="v">{scBldg?.median} m / {scBldg?.p90} m</div></div>
            <div className="r-box"><div className="k">Share &gt;20 m / &gt;40 m</div><div className="v">{scBldg?.pct_gt_20m}% / {scBldg?.pct_gt_40m}%</div></div>
            <div className="r-box"><div className="k">AOI Dead-End Ratio</div><div className="v">{scNodes?.dead_end_ratio_in_aoi?.toFixed(4)}</div></div>
            <div className="r-box"><div className="k">Intersections / Dead Ends</div><div className="v">{scNodes?.intersections_deg3plus_in_aoi?.toLocaleString()} / {scNodes?.dead_ends_deg1_in_aoi?.toLocaleString()}</div></div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 10, marginBottom: 12 }}>
            <div className="r-box" style={{ background: "var(--danger-soft)" }}>
              <div className="k" style={{ color: "var(--danger)" }}>Constrained / Deep Block</div>
              <div className="v">{scTiers?.["Constrained / Deep Block"] ?? "—"} patches</div>
            </div>
            <div className="r-box" style={{ background: "var(--amber-soft)" }}>
              <div className="k" style={{ color: "var(--amber-deep)" }}>Moderate Access</div>
              <div className="v">{scTiers?.["Moderate Access"] ?? "—"} patches</div>
            </div>
            <div className="r-box" style={{ background: "var(--teal-soft)" }}>
              <div className="k" style={{ color: "var(--teal)" }}>Well-Connected</div>
              <div className="v">{scTiers?.["Well-Connected"] ?? "—"} patches</div>
            </div>
          </div>

          <h3 style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 6 }}>Top 5 Most Constrained Patches (by Constraint Score)</h3>
          <div className="table-wrap" style={{ marginBottom: 10 }}>
            <table className="clean-table">
              <thead>
                <tr>
                  <th>Rank</th><th>Patch</th><th>Nearest Locality</th><th>Score</th><th>Bldgs (in-poly)</th><th>Mean / p90 / Max</th><th>&gt;20 m</th><th>&gt;40 m</th><th>Dead-End</th><th>Int./km²</th>
                </tr>
              </thead>
              <tbody>
                {scTop5.map((p: any) => (
                  <tr key={p.patch_id}>
                    <td><b>#{p.constraint_rank}</b></td>
                    <td><b>{p.patch_id}</b></td>
                    <td>{p.nearest_locality}</td>
                    <td><b>{p.last_mile_constraint_score.toFixed(1)}</b></td>
                    <td>{p.buildings_inside_or_250m} ({p.buildings_inside_polygon})</td>
                    <td>{p.mean_bldg_to_road_m} / <b>{p.p90_bldg_to_road_m}</b> / {p.max_bldg_to_road_m} m</td>
                    <td>{p.pct_bldgs_gt_20m_from_road}%</td>
                    <td style={p.pct_bldgs_gt_40m_from_road >= 5 ? { color: "var(--danger)", fontWeight: 700 } : undefined}>{p.pct_bldgs_gt_40m_from_road}%</td>
                    <td>{p.dead_end_ratio.toFixed(3)}</td>
                    <td>{p.intersection_density_per_km2}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p style={{ fontSize: 11.5, color: "var(--muted)", lineHeight: 1.55 }}>
            <b>OSM Completeness &amp; Padding Caveat:</b> {connectivity.metadata?.caveat} Padded Overpass road edges fixed clipping for {scAoi.boundary_padding_audit?.patches_within_250m_of_aoi_edge ?? "—"} edge patches (max |Δ dead-end ratio| {scAoi.boundary_padding_audit?.max_abs_delta_dead_end_ratio_vs_osm_context ?? "—"}; AOI non-vehicular footpath sensitivity shifts p90 from {scBldg?.p90} m to {scAoi.all_osm_buildings_incl_non_vehicular_sensitivity?.p90_m} m).
          </p>
        </div>
      )}

      {gobGhsl && (
        <div className="card">
          <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "baseline", gap: 8, marginBottom: 10 }}>
            <h2 style={{ marginBottom: 0 }}>Google Open Buildings &amp; GHSL Readiness</h2>
            <span style={{ fontSize: 11.5, color: "var(--muted)" }}>
              Large downloads performed: <b>{gobGhsl.metadata?.large_datasets_downloaded ? "Yes" : "No"}</b> (max metadata probe {Math.round((gobGhsl.metadata?.largest_metadata_file_fetched_bytes ?? 0) / 1024)} KB)
            </span>
          </div>

          <div className="charts-grid" style={{ marginBottom: 12 }}>
            <div style={{ border: "1px solid var(--border)", borderRadius: 14, padding: "12px 14px" }}>
              <h3 style={{ fontSize: 13, fontWeight: 700, marginBottom: 6 }}>Google Open Buildings v3 &amp; 2.5D Temporal V1</h3>
              <div className="r-row"><span>S2 Level-4 token (WKT verified)</span><b><code>{gobV3?.primary_s2_l4_token ?? "—"}</code> ({gobV3?.official_csv_cross_verification?.computed_token_matches_official_wkt ? "matched" : "unverified"})</b></div>
              <div className="r-row"><span>Polygons gzip tile HEAD</span><b>HTTP {gobV3?.endpoint_probes?.polygons_s2_l4_gzip_tile?.http_status ?? "—"} ({gobV3?.endpoint_probes?.polygons_s2_l4_gzip_tile?.content_length_mb ?? "—"} MB)</b></div>
              <div className="r-row"><span>Tile {gobV3?.primary_s2_l4_token} count (≥80% / ≥85% prec.)</span><b>{gobTile?.building_count_80_pct_precision?.toLocaleString() ?? "—"} / {gobTile?.building_count_85_pct_precision?.toLocaleString() ?? "—"}</b></div>
              <div className="r-row"><span>2.5D Temporal V1 ({gobTemp?.matching_manifests_count ?? "—"} annual manifests)</span><b>HTTP {gobTemp?.latest_manifest_head?.http_status ?? "—"} ({gobTemp?.temporal_coverage?.match(/\d{4}.\d{4}/)?.[0] ?? gobTemp?.temporal_coverage ?? "—"})</b></div>
            </div>
            <div style={{ border: "1px solid var(--border)", borderRadius: 14, padding: "12px 14px" }}>
              <h3 style={{ fontSize: 13, fontWeight: 700, marginBottom: 6 }}>GHSL (EC JRC R2023A) &amp; OSM Footprint Gap</h3>
              <div className="r-row"><span>Mollweide tile (<code>ESRI:54009</code>)</span><b><code>{ghslTile?.primary_tile_id ?? "—"}</code> (no boundary split)</b></div>
              <div className="r-row"><span>AWS mirror (<code>{ghslAws?.s3_uri ?? "—"}</code>)</span><b>{ghslAwsOkCount}/{ghslAwsProbes.length} COGs HTTP 200 ({ghslEpochRange})</b></div>
              <div className="r-row"><span>JRC official HTTP/FTP status</span><b>302 maintenance (use S3 COGs)</b></div>
              <div className="r-row"><span>Informal-class px w/ 0 touching OSM bldg</span><b>{osmGapRaster?.informal_px_zero_osm_bldg_pct}% ({osmGapRaster?.informal_px_zero_osm_bldg_all_touched?.toLocaleString()}/{osmGapRaster?.informal_class_pixels?.toLocaleString()} px)</b></div>
            </div>
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6, fontSize: 12 }}>
            <b>OSM Footprint Gap Tiers:</b>
            <span className="info-chip danger">High Value Gap: {osmGapTiers?.["High Value Gap"] ?? "—"}</span>
            <span className="info-chip warn">Moderate Gap: {osmGapTiers?.["Moderate Gap"] ?? "—"}</span>
            <span className="info-chip ok">Well-Mapped: {osmGapTiers?.["Well-Mapped in OSM"] ?? "—"}</span>
            <span style={{ color: "var(--muted)", marginLeft: 4 }}>
              ({osmHighGapPatches.map((p: any) => `${p.patch_id} ${p.gob_value_score.toFixed(1)}`).join(", ")})
            </span>
          </div>
          <p style={{ fontSize: 11.5, color: "var(--muted)", marginTop: 8 }}>
            Zero touching OSM footprint across {osmGapRaster?.informal_px_zero_osm_bldg_pct}% of dense-class pixels ({osmGapRaster?.all_built_px_zero_osm_bldg_pct}% of all built pixels) is a conservative lower bound that includes roads/courtyards; cross-check commercial edge risk before attributing missing footprints solely to informal housing.
          </p>
        </div>
      )}

      <div className="card">
        <h2>Global Benchmark Alignment (6 Projects)</h2>
        <div className="table-wrap">
          <table className="clean-table">
            <thead>
              <tr>
                <th>Global Project</th><th>What It Contributes Here</th><th>Artifact / Route</th><th>Status / Key Metric</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td><b>IDEAMAPS Network</b></td>
                <td>Domains-of-Deprivation physical triage &amp; confounder separation</td>
                <td><code>ideamaps_deprivation_score.json</code></td>
                <td>{imTiers ? `${imTiers["Tier 1 - Priority Field Triage"]} Tier 1 • ρ=${imSummary?.spearman_old_vs_ideamaps?.toFixed(3)}` : "35 patches scored"}</td>
              </tr>
              <tr>
                <td><b>Million Neighborhoods</b></td>
                <td>Last-mile street-block access &amp; building-to-road distance</td>
                <td><code>street_connectivity.json</code></td>
                <td>{scBldg ? `p90 ${scBldg.p90} m • ${scTiers?.["Constrained / Deep Block"]} constrained` : "8,545 bldgs audited"}</td>
              </tr>
              <tr>
                <td><b>Know Your City (SDI)</b></td>
                <td>Community-led non-PII enumeration schema &amp; printable A4 sheet</td>
                <td><Link href="/field-kit" style={{ color: "var(--teal)", fontWeight: 700 }}>/field-kit</Link></td>
                <td>Blank 41-col CSV (0 fake rows)</td>
              </tr>
              <tr>
                <td><b>Missing Maps (HOT)</b></td>
                <td>Blank OSM toilet/water field audit GeoJSON, iD link &amp; ethics charter</td>
                <td><Link href="/field-kit" style={{ color: "var(--teal)", fontWeight: 700 }}>/field-kit</Link></td>
                <td>30/35 patches w/o OSM toilet ≤500 m</td>
              </tr>
              <tr>
                <td><b>Google Open Buildings</b></td>
                <td>Missing-footprint &amp; 2.5D height readiness (v3 + Temporal V1)</td>
                <td><code>gob_ghsl_inventory.json</code></td>
                <td>{gobV3 ? `S2 ${gobV3.primary_s2_l4_token} HTTP ${gobV3.endpoint_probes?.polygons_s2_l4_gzip_tile?.http_status} • ${osmGapTiers?.["High Value Gap"] ?? "—"} High Gap` : "Metadata ready"}</td>
              </tr>
              <tr>
                <td><b>GHSL (EC JRC R2023A)</b></td>
                <td>Multi-epoch built-up / pop scaling beyond Central Chennai</td>
                <td><code>gob_ghsl_inventory.json</code></td>
                <td>{ghslTile ? `${ghslTile.primary_tile_id} • ${ghslAwsOkCount}/${ghslAwsProbes.length} S3 COGs (${ghslEpochRange})` : "Tile indexed"}</td>
              </tr>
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
