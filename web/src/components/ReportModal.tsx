"use client";

import { useEffect, useState } from "react";
import type { FieldNote, PatchFeature } from "@/lib/types";

interface Props {
  patch: PatchFeature | null;
  mapboxToken: string;
  open: boolean;
  onClose: () => void;
}

export default function ReportModal({ patch, mapboxToken, open, onClose }: Props) {
  const [notes, setNotes] = useState<FieldNote[]>([]);
  const [noteText, setNoteText] = useState("");
  const [status, setStatus] = useState<"unverified" | "confirmed" | "needs_review">("confirmed");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !patch) return;
    fetch(`/api/notes?patchId=${encodeURIComponent(patch.properties.patch_id)}`)
      .then((r) => r.json())
      .then((d) => setNotes(d.notes || []))
      .catch(() => setNotes([]));
  }, [open, patch]);

  if (!open || !patch) return null;
  const p = patch.properties;
  const ns = p.nearest_service_m || {};
  const w5 = p.services_within_500m || {};
  const labels: Record<string, string> = {
    school: "Schools / Colleges",
    hospital: "Hospitals / Clinics",
    transit: "Bus / Metro / Rail",
    toilet: "Public Toilets",
  };
  const zoom = p.area_ha > 30 ? 14.5 : p.area_ha > 10 ? 15.2 : 15.8;
  const pinColor = p.priority_tier === "Critical" ? "dc4c3e" : "eea923";
  const satUrl = mapboxToken
    ? `https://api.mapbox.com/styles/v1/mapbox/satellite-streets-v12/static/pin-s+${pinColor}(${p.centroid_lon},${p.centroid_lat})/${p.centroid_lon},${p.centroid_lat},${zoom},0/420x240@2x?attribution=false&logo=false&access_token=${encodeURIComponent(mapboxToken)}`
    : "/demo/overlay_truecolor.png";

  async function saveNote(e: React.FormEvent) {
    e.preventDefault();
    if (!noteText.trim() || saving) return;
    setSaving(true);
    try {
      const res = await fetch("/api/notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ patchId: p.patch_id, text: noteText.trim(), verifiedStatus: status }),
      });
      const d = await res.json();
      setNotes(d.notes || []);
      setNoteText("");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="modal-hdr">
          <div>
            <h2>{p.patch_id} • {p.nearest_locality}</h2>
            <p style={{ fontSize: 12, color: "var(--muted)" }}>
              Central Chennai Informal Neighbourhood Report • Priority: {p.priority_tier} ({p.priority_score.toFixed(1)}/100)
            </p>
          </div>
          <div style={{ display: "flex", gap: 8 }} className="no-print">
            <button className="pill-action active" onClick={() => window.print()}>Print / Save PDF</button>
            <button className="pill-action" onClick={onClose}>Close</button>
          </div>
        </div>

        <div className="r-grid4">
          <div className="r-box"><div className="k">Area</div><div className="v">{p.area_ha.toFixed(2)} ha</div></div>
          <div className="r-box"><div className="k">Flood Risk</div><div className="v">{p.flood_risk_level || "Moderate"}</div></div>
          <div className="r-box"><div className="k">Elevation</div><div className="v">{p.elevation_m != null ? `${p.elevation_m} m` : "—"}</div></div>
          <div className="r-box"><div className="k">1-Yr Persistence</div><div className="v">{p.persistence_pct.toFixed(1)}%</div></div>
        </div>

        <div className="r-cols">
          <div className="r-card">
            <h3>Nearby Civic Services &amp; Gaps (500 m)</h3>
            {Object.keys(labels).map((k) => {
              const cnt = w5[k] ?? 0;
              const dist = ns[k] != null ? `${ns[k]} m` : "—";
              return (
                <div key={k} className="r-row">
                  <span><b>{labels[k]}</b> ({dist})</span>
                  <span className={`tier-pill ${cnt === 0 ? "tier-Critical" : "tier-Moderate"}`}>
                    {cnt === 0 ? "Missing (>500m)" : `${cnt} within 500m`}
                  </span>
                </div>
              );
            })}
          </div>
          <div className="r-card">
            <h3>Flood, Elevation &amp; Verification</h3>
            <div className="r-row"><span>&lt; 100 m from Waterway</span><b>{p.pct_within_100m_water.toFixed(1)}%</b></div>
            <div className="r-row"><span>Min Dist. to Water</span><b>{p.min_dist_water_m} m</b></div>
            <div className="r-row"><span>Growth Trend</span><b>{p.growth_trend || "Stable"}</b></div>
            <div className="r-row"><span>OSM Commercial Check</span><b>{p.landuse_check || "Residential"}</b></div>
            <div className="r-row"><span>Coordinates</span><b>{p.centroid_lat.toFixed(4)}, {p.centroid_lon.toFixed(4)}</b></div>
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 14 }}>
          <img src={satUrl} alt="2026 satellite" style={{ width: "100%", height: 170, objectFit: "cover", borderRadius: 12, border: "1px solid var(--border)" }} />
          <img src="/demo/overlay_baseline.png" alt="2025 baseline" style={{ width: "100%", height: 170, objectFit: "cover", borderRadius: 12, border: "1px solid var(--border)" }} />
        </div>

        <div className="r-card no-print">
          <h3>Field Verification Notes (Saved on Backend Server)</h3>
          <form onSubmit={saveNote} style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
            <input
              value={noteText}
              onChange={(e) => setNoteText(e.target.value)}
              placeholder="Add field verification note (e.g. confirmed residential, check drainage)..."
              style={{ flex: "1 1 260px", padding: "7px 10px", borderRadius: 10, border: "1px solid var(--border-strong)", fontFamily: "inherit", fontSize: 12 }}
            />
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as any)}
              className="pill-select"
              style={{ height: 34 }}
            >
              <option value="confirmed">Confirmed Informal</option>
              <option value="needs_review">Needs Review</option>
              <option value="unverified">Unverified</option>
            </select>
            <button type="submit" className="pill-action active" style={{ height: 34 }}>
              {saving ? "Saving…" : "Save Note"}
            </button>
          </form>
          {notes.length === 0 ? (
            <div style={{ fontSize: 11.5, color: "var(--muted)" }}>No field notes saved for {p.patch_id} yet.</div>
          ) : (
            notes.map((n) => (
              <div key={n.id} className="r-row" style={{ flexDirection: "column", gap: 2 }}>
                <div style={{ display: "flex", justifyContent: "space-between", width: "100%" }}>
                  <b>{n.text}</b>
                  <span className={`tier-pill ${n.verifiedStatus === "confirmed" ? "tier-Moderate" : "tier-High"}`}>
                    {n.verifiedStatus.replace("_", " ")}
                  </span>
                </div>
                <span style={{ fontSize: 10.5, color: "var(--muted)" }}>
                  {n.author} • {new Date(n.createdAt).toLocaleString()}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
