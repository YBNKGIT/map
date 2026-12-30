"use client";

import { useEffect, useState } from "react";
import type { PatchFeature } from "@/lib/types";

interface Props {
  patch: PatchFeature | null;
  open: boolean;
  onClose: () => void;
}

export default function VisionModal({ patch, open, onClose }: Props) {
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<any>(null);

  useEffect(() => {
    if (!open || !patch) return;
    setLoading(true);
    setResult(null);
    fetch("/api/vision", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ patchId: patch.properties.patch_id }),
    })
      .then((r) => r.json())
      .then((d) => setResult(d))
      .catch(() => setResult({ error: "Failed to call /api/vision" }))
      .finally(() => setLoading(false));
  }, [open, patch]);

  if (!open || !patch) return null;
  const p = patch.properties;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-sheet" style={{ width: "min(620px, 100%)" }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-hdr">
          <div>
            <h2>AI Vision Check • {p.patch_id}</h2>
            <p style={{ fontSize: 12, color: "var(--muted)" }}>
              {p.nearest_locality} ({p.area_ha.toFixed(2)} ha) — Slum vs. Market vs. Planned Apartments
            </p>
          </div>
          <button className="pill-action" onClick={onClose}>Close</button>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1.15fr", gap: 14, alignItems: "start" }}>
          <div>
            {result?.satUrl ? (
              <img
                src={result.satUrl}
                alt={p.patch_id}
                style={{ width: "100%", height: 200, objectFit: "cover", borderRadius: 12, border: "1px solid var(--border)" }}
              />
            ) : (
              <div style={{ width: "100%", height: 200, borderRadius: 12, background: "#e6ece9" }} />
            )}
            <div style={{ fontSize: 10.5, color: "var(--muted)", marginTop: 6 }}>
              {result?.provider && result.provider !== "offline"
                ? `Server-side Vision: ${result.provider.toUpperCase()} (keys hidden in .env.local)`
                : "Local heuristic estimate (add GEMINI_API_KEY or OPENAI_API_KEY in web/.env.local)"}
            </div>
          </div>

          <div className="r-card" style={{ minHeight: 200 }}>
            {loading && <div>Analyzing satellite image on server…</div>}
            {!loading && result?.analysis && (
              <>
                <h3>Live Vision AI Result</h3>
                <div style={{ whiteSpace: "pre-line", lineHeight: 1.5 }}>{result.analysis}</div>
              </>
            )}
            {!loading && !result?.analysis && result && (
              <>
                <h3>Estimated Class</h3>
                <div style={{ fontSize: 15, fontWeight: 800, marginBottom: 6 }}>{result.estimatedClass}</div>
                <div className="r-row"><span>Confidence (local rules)</span><b>{result.confidencePct}%</b></div>
                <div className="r-row"><span>Mean ISLI</span><b>{result.isli?.toFixed(3)}</b></div>
                <div className="r-row"><span>Commercial Markers (250m)</span><b>{result.commercialMarkers}</b></div>
                <div className="r-row"><span>Flood Risk</span><b>{result.floodRisk}</b></div>
                {result.note && (
                  <p style={{ fontSize: 10.5, color: "var(--danger)", marginTop: 8 }}>
                    Live Vision unavailable ({result.note}) — showing local estimate.
                  </p>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
