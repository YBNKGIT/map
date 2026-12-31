"use client";

import { useEffect, useState } from "react";
import type { PatchFeature } from "@/lib/types";

interface Props {
  patch: PatchFeature | null;
  open: boolean;
  onClose: () => void;
}

interface VisionResult {
  satUrl?: string;
  provider?: string;
  fallback?: boolean;
  analysis?: string;
  estimatedClass?: string;
  isli?: number;
  commercialMarkers?: number;
  floodRisk?: string;
  note?: string;
  error?: string;
}

export default function VisionModal({ patch, open, onClose }: Props) {
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<VisionResult | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open || !patch) return;
    const controller = new AbortController();
    setLoading(true);
    setResult(null);
    fetch("/api/vision", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ patchId: patch.properties.patch_id }),
      signal: controller.signal,
    })
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
        return d as VisionResult;
      })
      .then((d) => setResult(d))
      .catch((err) => {
        if (err.name !== "AbortError") {
          setResult({ error: err.message || "Failed to call /api/vision" });
        }
      })
      .finally(() => setLoading(false));
    return () => controller.abort();
  }, [open, patch]);

  if (!open || !patch) return null;
  const p = patch.properties;

  return (
    <div className="modal-backdrop no-print" onClick={onClose}>
      <div
        className="modal-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={`AI Vision Check for ${p.patch_id}`}
        style={{ width: "min(620px, 100%)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-hdr">
          <div>
            <h2>AI Vision Check • {p.patch_id}</h2>
            <p style={{ fontSize: 12, color: "var(--muted)" }}>
              {p.nearest_locality} ({p.area_ha.toFixed(2)} ha) — Automated screening from one satellite image
            </p>
          </div>
          <button type="button" className="pill-action" onClick={onClose} aria-label="Close AI Vision modal">Close</button>
        </div>

        <div className="callout-note" style={{ marginBottom: 14 }}>
          <strong>Not proof.</strong> AI can misread satellite images and may give different answers for the same place. Confirm on the ground or with official records before calling any area informal.
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1.15fr", gap: 14, alignItems: "start" }}>
          <div>
            {result?.satUrl ? (
              <img
                src={result.satUrl}
                alt={`${p.patch_id} satellite preview`}
                style={{ width: "100%", height: 200, objectFit: "cover", borderRadius: 12, border: "1px solid var(--border)" }}
              />
            ) : (
              <div style={{ width: "100%", height: 200, borderRadius: 12, background: "#e6ece9" }} />
            )}
            <div style={{ fontSize: 10.5, color: "var(--muted)", marginTop: 6 }}>
              {result?.provider && result.provider !== "offline"
                ? `Server-side Vision: ${result.provider.toUpperCase()} (keys hidden in .env.local)`
                : "Local heuristic estimate (add AI key in web/.env.local)"}
            </div>
          </div>

          <div className="r-card" style={{ minHeight: 200 }}>
            {loading && <div>Analyzing satellite image on server…</div>}
            {!loading && result?.error && (
              <div style={{ color: "var(--danger)", fontSize: 12.5 }}>
                <b>Vision check failed:</b> {result.error}
              </div>
            )}
            {!loading && !result?.error && result?.analysis && (
              <>
                <h3>AI Suggestion (Unverified)</h3>
                <div style={{ whiteSpace: "pre-line", lineHeight: 1.5 }}>{result.analysis}</div>
              </>
            )}
            {!loading && !result?.error && !result?.analysis && result && (
              <>
                <h3>Rule-Based Guess (Unverified)</h3>
                <div style={{ fontSize: 15, fontWeight: 800, marginBottom: 6 }}>{result.estimatedClass}</div>
                <div className="r-row"><span>Mean ISLI</span><b>{result.isli?.toFixed(3)}</b></div>
                <div className="r-row"><span>Commercial Markers (250m)</span><b>{result.commercialMarkers}</b></div>
                <div className="r-row"><span>Flood Risk</span><b>{result.floodRisk}</b></div>
                <p style={{ fontSize: 10.5, color: "var(--muted)", marginTop: 8 }}>
                  {result.note
                    ? `Live Vision unavailable (${result.note}) — showing local estimate.`
                    : "Update GEMINI_API_KEY, OPENAI_API_KEY or GROQ_API_KEY in web/.env.local for live satellite Vision AI."}
                </p>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
