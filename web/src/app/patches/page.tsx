"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { PatchFeature } from "@/lib/types";

export default function PatchesPage() {
  const router = useRouter();
  const [features, setFeatures] = useState<PatchFeature[]>([]);
  const [q, setQ] = useState("");
  const [tier, setTier] = useState("ALL");
  const [sort, setSort] = useState("priority");

  useEffect(() => {
    const url = `/api/patches?tier=${encodeURIComponent(tier)}&q=${encodeURIComponent(q)}&sort=${encodeURIComponent(sort)}`;
    fetch(url)
      .then((r) => r.json())
      .then((d) => setFeatures(d.features || []));
  }, [tier, q, sort]);

  return (
    <div className="page-scroll">
      <div className="page-head">
        <div>
          <h1>All Mapped Neighbourhood Patches</h1>
          <p>Server-filtered via <code>/api/patches</code> • Click any row to open it on the live map</p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Filter by ID or street..."
            className="pill-action"
            style={{ minWidth: 200 }}
          />
          <select value={tier} onChange={(e) => setTier(e.target.value)} className="pill-select">
            <option value="ALL">All Tiers</option>
            <option value="Critical">Critical (3)</option>
            <option value="High">High (4)</option>
            <option value="Moderate">Moderate (28)</option>
          </select>
          <select value={sort} onChange={(e) => setSort(e.target.value)} className="pill-select">
            <option value="priority">Sort: Priority ↓</option>
            <option value="area">Sort: Area ↓</option>
            <option value="water">Sort: Water Dist ↑</option>
            <option value="persist">Sort: Persistence ↓</option>
          </select>
        </div>
      </div>

      <div className="card table-wrap">
        <table className="clean-table">
          <thead>
            <tr>
              <th>Patch</th><th>Nearest Locality</th><th>Tier</th><th>Priority</th>
              <th>Area (ha)</th><th>Elev (m)</th><th>Flood Risk</th><th>Commercial Check</th><th>Persistence</th>
            </tr>
          </thead>
          <tbody>
            {features.map((f) => {
              const p = f.properties;
              return (
                <tr key={p.patch_id} className="clickable" onClick={() => router.push(`/?patch=${p.patch_id}`)}>
                  <td><b>{p.patch_id}</b></td>
                  <td>{p.nearest_locality}</td>
                  <td><span className={`tier-pill tier-${p.priority_tier}`}>{p.priority_tier}</span></td>
                  <td><b>{p.priority_score.toFixed(1)}</b></td>
                  <td>{p.area_ha.toFixed(2)}</td>
                  <td>{p.elevation_m ?? "—"}</td>
                  <td>{p.flood_risk_level ?? "—"}</td>
                  <td>{p.landuse_check ?? "—"}</td>
                  <td>{p.persistence_pct.toFixed(1)}%</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
