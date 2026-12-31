"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { OfficialSlumFeature, PatchFeature } from "@/lib/types";

export default function PatchesPage() {
  const router = useRouter();
  const [features, setFeatures] = useState<PatchFeature[]>([]);
  const [slums, setSlums] = useState<OfficialSlumFeature[]>([]);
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
          <p>Server-filtered via <code>/api/patches</code> • Click or press Enter on any row to inspect it on the map</p>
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
              <th>Area (ha)</th><th>Elev (m)</th><th>Flood Risk</th><th>Commercial Check</th><th>Persistence</th><th>In Official Slum</th>
            </tr>
          </thead>
          <tbody>
            {!loading && features.length === 0 ? (
              <tr><td colSpan={10} style={{ textAlign: "center", color: "var(--muted)", padding: 20 }}>No matching patches found.</td></tr>
            ) : (
              features.map((f) => {
                const p = f.properties;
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
                    <td>{p.area_ha.toFixed(2)}</td>
                    <td>{p.elevation_m ?? "—"}</td>
                    <td>{p.flood_risk_level ?? "—"}</td>
                    <td>{p.landuse_check ?? "—"}</td>
                    <td>{p.persistence_pct.toFixed(1)}%</td>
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
