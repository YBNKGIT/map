"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { OfficialSlumFeature, PatchFeature } from "@/lib/types";

export default function PatchesPage() {
  const router = useRouter();
  const [features, setFeatures] = useState<PatchFeature[]>([]);
  const [slums, setSlums] = useState<OfficialSlumFeature[]>([]);
  const [roadMap, setRoadMap] = useState<Record<string, any>>({});
  const [trendMap, setTrendMap] = useState<Record<string, any>>({});
  const [ideamapsMap, setIdeamapsMap] = useState<Record<string, any>>({});
  const [connMap, setConnMap] = useState<Record<string, any>>({});
  const [q, setQ] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [tier, setTier] = useState("ALL");
  const [sort, setSort] = useState("priority");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/official-slums")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((d) => setSlums(d.features || []))
      .catch(() => setError("Failed to load official slum areas."));
    fetch("/outputs/osm_road_regularity.json")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d?.patches) return;
        const m: Record<string, any> = {};
        for (const p of d.patches) m[p.patch_id] = p;
        setRoadMap(m);
      })
      .catch(() => {});
    fetch("/outputs/trend_3yr.json")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d?.patches) return;
        const m: Record<string, any> = {};
        for (const p of d.patches) m[p.patch_id] = p;
        setTrendMap(m);
      })
      .catch(() => {});
    fetch("/outputs/ideamaps_deprivation_score.json")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const rows = d?.rank_deltas_all_35 || d?.patches;
        if (!Array.isArray(rows)) return;
        const m: Record<string, any> = {};
        for (const p of rows) m[p.patch_id] = p;
        setIdeamapsMap(m);
      })
      .catch(() => {});
    fetch("/outputs/street_connectivity.json")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!Array.isArray(d?.patches)) return;
        const m: Record<string, any> = {};
        for (const p of d.patches) m[p.patch_id] = p;
        setConnMap(m);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(q), 200);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    const url = `/api/patches?tier=${encodeURIComponent(tier)}&q=${encodeURIComponent(debouncedQ)}&sort=${encodeURIComponent(sort)}`;
    fetch(url, { signal: controller.signal })
      .then(async (r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((d) => setFeatures(d.features || []))
      .catch((err) => {
        if (err.name !== "AbortError") setError("Failed to load patches.");
      })
      .finally(() => setLoading(false));
    return () => controller.abort();
  }, [tier, debouncedQ, sort]);

  return (
    <div className="page-scroll">
      <div className="page-head">
        <div>
          <h1>Official Slum Areas ({slums.length})</h1>
          <p>From the official boundary list (OpenCity, undated) • Distances to the nearest place mapped in OpenStreetMap • Red means none within 500 m</p>
        </div>
      </div>
      <div className="card table-wrap">
        <table className="clean-table">
          <thead>
            <tr>
              <th>Name</th><th>Ward</th><th>Area (ha)</th><th>Water</th><th>School</th><th>Hospital</th><th>Transit</th><th>Toilet</th><th>Found by Model</th>
            </tr>
          </thead>
          <tbody>
            {slums.map(({ properties: s }) => (
              <tr key={s.slum_id}>
                <td><b>{s.name}</b></td>
                <td>{s.ward ?? "—"}</td>
                <td>{s.area_ha.toFixed(2)}</td>
                <td>{s.dist_water_m} m</td>
                {["school", "hospital", "transit", "toilet"].map((k) => {
                  const d = s.nearest_service_m?.[k];
                  const missing = s.missing_services_500m?.includes(k);
                  return <td key={k} style={missing ? { color: "var(--danger)", fontWeight: 700 } : undefined}>{d == null ? "—" : `${d} m`}</td>;
                })}
                <td>{s.found_by_model_pct.toFixed(0)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="page-head">
        <div>
          <h1>Dense Built-Up Areas Found by the Model (35)</h1>
          <p>Server-filtered via <code>/api/patches</code> • Click or press Enter on any row to inspect it on the map • IDEAMAPS scores &amp; OSM Last-Mile distances are physical screening proxies only</p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Filter by ID or street..."
            aria-label="Filter patches by ID or street"
            className="pill-action"
            style={{ minWidth: 200 }}
          />
          <select value={tier} onChange={(e) => setTier(e.target.value)} aria-label="Filter by priority tier" className="pill-select">
            <option value="ALL">All Tiers</option>
            <option value="Critical">Critical (3)</option>
            <option value="High">High (4)</option>
            <option value="Moderate">Moderate (28)</option>
          </select>
          <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort patches" className="pill-select">
            <option value="priority">Sort: Priority ↓</option>
            <option value="area">Sort: Area ↓</option>
            <option value="water">Sort: Water Dist ↑</option>
            <option value="persist">Sort: Persistence ↓</option>
          </select>
        </div>
      </div>

      {error && <div style={{ color: "var(--danger)", fontSize: 12.5, fontWeight: 600 }}>{error}</div>}

      <div className="card table-wrap">
        <table className="clean-table">
          <thead>
            <tr>
              <th>Patch</th><th>Nearest Locality</th><th>Tier</th><th>Priority</th>
              <th>IDEAMAPS (Δ)</th><th>Confounder Flag</th><th>Last-Mile (p90 m)</th>
              <th>Area (ha)</th><th>Elev (m)</th><th>Flood Risk</th><th>Commercial Poly</th><th>Road Layout</th><th>3-Yr ΔNDBI</th><th>Persistence</th><th>In Official Slum</th>
            </tr>
          </thead>
          <tbody>
            {!loading && features.length === 0 ? (
              <tr><td colSpan={15} style={{ textAlign: "center", color: "var(--muted)", padding: 20 }}>No matching patches found.</td></tr>
            ) : (
              features.map((f) => {
                const p = f.properties;
                const rr = roadMap[p.patch_id];
                const tr = trendMap[p.patch_id];
                const im = ideamapsMap[p.patch_id];
                const sc = connMap[p.patch_id];
                const imDelta: number | undefined = typeof im?.rank_delta === "number" ? im.rank_delta : undefined;
                const imDeltaText = imDelta == null ? "—" : imDelta > 0 ? `+${imDelta}` : imDelta < 0 ? `−${Math.abs(imDelta)}` : "0";
                const confTier: string | undefined = im?.commercial_confounder_tier;
                const confLabel = confTier === "strong_commercial_confounder"
                  ? "Strong confounder"
                  : confTier === "minor_edge_overlap"
                  ? "Minor edge"
                  : confTier === "mixed_edge_no_overlap"
                  ? "Mixed edge"
                  : confTier === "residential_candidate_clear"
                  ? "Clear residential"
                  : "—";
                const confChipClass = confTier === "strong_commercial_confounder"
                  ? "info-chip danger"
                  : confTier === "minor_edge_overlap"
                  ? "info-chip warn"
                  : confTier === "residential_candidate_clear"
                  ? "info-chip ok"
                  : "info-chip";
                const lmTier: string | undefined = sc?.last_mile_access_tier;
                const lmShort = lmTier === "Constrained / Deep Block"
                  ? "Constrained"
                  : lmTier === "Moderate Access"
                  ? "Moderate"
                  : lmTier === "Well-Connected"
                  ? "Well-conn."
                  : null;
                const commRisk = rr?.commercial_context?.commercial_edge_risk;
                const commLabel = commRisk === "high_commercial_overlap"
                  ? "High overlap"
                  : commRisk === "mixed_commercial_edge"
                  ? "Mixed edge"
                  : commRisk === "residential_candidate"
                  ? "Residential"
                  : (p.landuse_check ?? "—");
                const regClass = rr?.road_regularity?.regularity_class;
                const hNorm = rr?.road_regularity?.orientation_entropy_norm;
                const regLabel = regClass === "organic_irregular"
                  ? `Organic (${hNorm?.toFixed(2)})`
                  : regClass === "planned_grid"
                  ? `Grid (${hNorm?.toFixed(2)})`
                  : regClass === "semi_regular"
                  ? `Semi (${hNorm?.toFixed(2)})`
                  : "—";
                const dndbi = tr?.dndbi_2024_2026;
                const go = () => router.push(`/?patch=${p.patch_id}`);
                return (
                  <tr
                    key={p.patch_id}
                    className="clickable"
                    tabIndex={0}
                    role="link"
                    aria-label={`Inspect ${p.patch_id} ${p.nearest_locality} on map`}
                    onClick={go}
                    onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } }}
                  >
                    <td><b>{p.patch_id}</b></td>
                    <td>{p.nearest_locality}</td>
                    <td><span className={`tier-pill tier-${p.priority_tier}`}>{p.priority_tier}</span></td>
                    <td><b>{p.priority_score.toFixed(1)}</b></td>
                    <td
                      title={im ? `IDEAMAPS ${im.ideamaps_triage_index.toFixed(1)} • Rank #${im.old_rank}→#${im.new_rank} • ${im.triage_tier}` : undefined}
                    >
                      {im ? (
                        <>
                          <b>{im.ideamaps_triage_index.toFixed(1)}</b>{" "}
                          <span style={{ fontSize: 11, color: "var(--muted)" }}>#{im.new_rank}</span>{" "}
                          <span style={{ fontSize: 11, fontWeight: 700, color: imDelta != null && imDelta > 0 ? "var(--teal)" : imDelta != null && imDelta <= -10 ? "var(--danger)" : "var(--ink-soft)" }}>
                            ({imDeltaText})
                          </span>
                        </>
                      ) : "—"}
                    </td>
                    <td title={im ? `${im.commercial_confounder_tier} • ${im.triage_tier}` : undefined}>
                      {confTier ? <span className={confChipClass}>{confLabel}</span> : "—"}
                    </td>
                    <td
                      title={sc ? `${sc.last_mile_access_tier} • Score ${sc.last_mile_constraint_score.toFixed(1)} • Dead-end ${sc.dead_end_ratio.toFixed(3)} • OSM completeness caveat` : undefined}
                      style={lmTier === "Constrained / Deep Block" ? { color: "var(--danger)", fontWeight: 700 } : undefined}
                    >
                      {sc ? `${sc.p90_bldg_to_road_m.toFixed(1)} m${lmShort ? ` · ${lmShort}` : ""}` : "—"}
                    </td>
                    <td>{p.area_ha.toFixed(2)}</td>
                    <td>{p.elevation_m ?? "—"}</td>
                    <td>{p.flood_risk_level ?? "—"}</td>
                    <td>{commLabel}</td>
                    <td style={regClass === "organic_irregular" ? { color: "#b45309", fontWeight: 700 } : undefined}>{regLabel}</td>
                    <td style={typeof dndbi === "number" && dndbi >= 0.02 ? { color: "var(--danger)", fontWeight: 700 } : undefined}>{typeof dndbi === "number" ? `${dndbi >= 0 ? "+" : ""}${dndbi.toFixed(3)}` : "—"}</td>
                    <td>{tr?.persistence_3yr_pct != null ? `${tr.persistence_3yr_pct.toFixed(1)}%` : `${p.persistence_pct.toFixed(1)}%`}</td>
                    <td>{p.official_match_pct == null ? "—" : p.official_match_pct >= 50 ? <span className="tier-pill tier-Critical">{p.official_match_pct.toFixed(0)}% match</span> : `${p.official_match_pct.toFixed(0)}%`}</td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
