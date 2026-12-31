"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  EyeOff,
  HelpCircle,
  MapPin,
  RotateCcw,
  ShieldCheck,
  User,
  XCircle,
} from "lucide-react";

type LabelValue = "" | "informal" | "not_informal" | "unsure";

interface FieldPoint {
  point: number;
  lat: number;
  lon: number;
  map_link: string;
  label: LabelValue;
  labelled_by: string;
  notes: string;
}

interface SavedEntry {
  label: LabelValue;
  labelled_by: string;
  notes: string;
  updated_at?: string;
}

type SavedMap = Record<string, SavedEntry>;

const STORAGE_LABELS_KEY = "chennai_atlas_gt_labels_v1";
const STORAGE_LABELLER_KEY = "chennai_atlas_gt_labeller_v1";

const LabelPreviewMap = dynamic(() => import("@/components/LabelPreviewMap"), {
  ssr: false,
  loading: () => (
    <div
      style={{
        width: "100%",
        height: "100%",
        minHeight: 300,
        borderRadius: 14,
        background: "var(--tile-bg)",
        display: "grid",
        placeItems: "center",
        color: "var(--muted)",
        fontSize: 12.5,
        fontWeight: 600,
      }}
    >
      Loading interactive satellite map…
    </div>
  ),
});

function csvEscape(value: string | number): string {
  const s = String(value ?? "");
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export default function LabelPage() {
  const [points, setPoints] = useState<FieldPoint[]>([]);
  const [saved, setSaved] = useState<SavedMap>({});
  const [labeller, setLabeller] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);
  const [basemap, setBasemap] = useState<"sat" | "osm">("sat");
  const [mapboxToken, setMapboxToken] = useState("");
  const [maptilerKey, setMaptilerKey] = useState("");
  const [staticImgError, setStaticImgError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [autoAdvance, setAutoAdvance] = useState(true);
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  // Load saved progress from localStorage
  useEffect(() => {
    try {
      const rawLabels = localStorage.getItem(STORAGE_LABELS_KEY);
      if (rawLabels) {
        const parsed = JSON.parse(rawLabels) as SavedMap;
        if (parsed && typeof parsed === "object") setSaved(parsed);
      }
      const rawLabeller = localStorage.getItem(STORAGE_LABELLER_KEY);
      if (rawLabeller) setLabeller(rawLabeller);
    } catch {
      // Ignore corrupt localStorage gracefully
    } finally {
      setHydrated(true);
    }
  }, []);

  // Persist progress & labeller name to localStorage
  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(STORAGE_LABELS_KEY, JSON.stringify(saved));
    } catch {
      // Storage quota or private mode
    }
  }, [saved, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(STORAGE_LABELLER_KEY, labeller);
    } catch {
      // Ignore
    }
  }, [labeller, hydrated]);

  // Fetch blinded field points + public map config
  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const [fpRes, cfgRes] = await Promise.all([
          fetch("/api/field-points", { cache: "no-store" }),
          fetch("/api/public-config", { cache: "no-store" }),
        ]);
        if (!fpRes.ok) throw new Error(`Failed to load field points (HTTP ${fpRes.status})`);
        const fpData = (await fpRes.json()) as { points?: FieldPoint[] };
        if (cancelled) return;
        setPoints(fpData.points ?? []);

        if (cfgRes.ok) {
          const cfg = (await cfgRes.json()) as { mapboxToken?: string; maptilerKey?: string };
          if (!cancelled) {
            setMapboxToken(cfg.mapboxToken ?? "");
            setMaptilerKey(cfg.maptilerKey ?? "");
          }
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "Could not load field points.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, []);

  const activePoint = points[activeIdx] ?? null;

  useEffect(() => {
    setStaticImgError(false);
  }, [activeIdx, mapboxToken]);

  const getEntry = useCallback(
    (p: FieldPoint): SavedEntry => {
      const local = saved[String(p.point)];
      if (local) return local;
      return { label: p.label, labelled_by: p.labelled_by, notes: p.notes };
    },
    [saved]
  );

  const setPointLabel = useCallback(
    (pointNum: number, nextLabel: LabelValue, advanceAfter = false) => {
      const base = points.find((pt) => pt.point === pointNum);
      if (!base) return;
      setSaved((prev) => {
        const existing = prev[String(pointNum)] ?? {
          label: base.label,
          labelled_by: base.labelled_by,
          notes: base.notes,
        };
        return {
          ...prev,
          [String(pointNum)]: {
            ...existing,
            label: nextLabel,
            labelled_by: nextLabel ? labeller.trim() || existing.labelled_by : existing.labelled_by,
            updated_at: new Date().toISOString(),
          },
        };
      });
      if (advanceAfter && autoAdvance) {
        setActiveIdx((idx) => (idx < points.length - 1 ? idx + 1 : idx));
      }
    },
    [points, labeller, autoAdvance]
  );

  const setPointNotes = useCallback(
    (pointNum: number, notes: string) => {
      const base = points.find((pt) => pt.point === pointNum);
      if (!base) return;
      setSaved((prev) => {
        const existing = prev[String(pointNum)] ?? {
          label: base.label,
          labelled_by: base.labelled_by,
          notes: base.notes,
        };
        return {
          ...prev,
          [String(pointNum)]: {
            ...existing,
            notes,
            updated_at: new Date().toISOString(),
          },
        };
      });
    },
    [points]
  );

  // Keyboard shortcuts: 1=informal, 2=not_informal, 3=unsure, Left/Right arrows
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select" || target?.isContentEditable) return;
      if (!activePoint) return;

      if (e.key === "ArrowLeft") {
        e.preventDefault();
        setActiveIdx((i) => Math.max(0, i - 1));
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        setActiveIdx((i) => Math.min(points.length - 1, i + 1));
      } else if (e.key === "1") {
        e.preventDefault();
        setPointLabel(activePoint.point, "informal", true);
      } else if (e.key === "2") {
        e.preventDefault();
        setPointLabel(activePoint.point, "not_informal", true);
      } else if (e.key === "3") {
        e.preventDefault();
        setPointLabel(activePoint.point, "unsure", true);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activePoint, points.length, setPointLabel]);

  const stats = useMemo(() => {
    let informal = 0;
    let notInformal = 0;
    let unsure = 0;
    for (const p of points) {
      const entry = getEntry(p);
      if (entry.label === "informal") informal++;
      else if (entry.label === "not_informal") notInformal++;
      else if (entry.label === "unsure") unsure++;
    }
    const labelled = informal + notInformal + unsure;
    const total = points.length || 60;
    const pct = total > 0 ? Math.round((labelled / total) * 100) : 0;
    return { informal, notInformal, unsure, labelled, total, remaining: Math.max(0, total - labelled), pct };
  }, [points, getEntry]);

  const jumpToNextUnlabelled = () => {
    if (!points.length) return;
    for (let offset = 1; offset <= points.length; offset++) {
      const idx = (activeIdx + offset) % points.length;
      if (!getEntry(points[idx]).label) {
        setActiveIdx(idx);
        return;
      }
    }
  };

  const exportCsv = () => {
    const header = "point,lat,lon,map_link,label,labelled_by,notes";
    const lines = [header];
    for (const p of points) {
      const entry = getEntry(p);
      const effectiveBy = entry.label ? entry.labelled_by || labeller.trim() : entry.labelled_by;
      lines.push(
        [
          p.point,
          p.lat.toFixed(6),
          p.lon.toFixed(6),
          csvEscape(p.map_link),
          csvEscape(entry.label),
          csvEscape(effectiveBy),
          csvEscape(entry.notes),
        ].join(",")
      );
    }
    const blob = new Blob([lines.join("\n") + "\n"], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "field_points.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setExportNotice(`Exported ${stats.labelled}/${stats.total} labelled points to field_points.csv`);
    setTimeout(() => setExportNotice(null), 4000);
  };

  const resetAll = () => {
    if (!window.confirm("Clear all locally saved labels and notes for this session?")) return;
    setSaved({});
    try {
      localStorage.removeItem(STORAGE_LABELS_KEY);
    } catch {
      // Ignore
    }
  };

  const activeEntry = activePoint ? getEntry(activePoint) : { label: "" as LabelValue, labelled_by: "", notes: "" };

  const mapboxStaticUrl =
    activePoint && mapboxToken && !staticImgError
      ? `https://api.mapbox.com/styles/v1/mapbox/satellite-streets-v12/static/pin-s+eea923(${activePoint.lon},${activePoint.lat})/${activePoint.lon},${activePoint.lat},17.5,0/640x400@2x?attribution=false&logo=false&access_token=${encodeURIComponent(mapboxToken)}`
      : null;

  return (
    <div className="page-scroll">
      {/* Header */}
      <div className="page-head">
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <h1>60-Point Blinded Labelling Helper</h1>
            <span
              className="info-chip ok"
              style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 11 }}
              title="No model predictions, ISLI values, or patch IDs are shown here"
            >
              <EyeOff size={12} /> Blinded Review
            </span>
          </div>
          <p>
            Independently label sampled Central Chennai coordinates using high-resolution satellite imagery. Export
            directly into <code>data/ground_truth/field_points.csv</code> for <code>08_validate_ground_truth.py</code>.
          </p>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <button
            type="button"
            onClick={resetAll}
            className="pill-action"
            style={{ boxShadow: "none", border: "1px solid var(--border-strong)", height: 36 }}
            title="Clear local labels"
          >
            <RotateCcw size={14} /> Reset
          </button>
          <button
            type="button"
            onClick={exportCsv}
            disabled={!points.length}
            style={{
              height: 36,
              padding: "0 14px",
              borderRadius: 11,
              border: "none",
              background: "var(--ink)",
              color: "#fff",
              fontFamily: "inherit",
              fontSize: 12.5,
              fontWeight: 700,
              cursor: points.length ? "pointer" : "not-allowed",
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
            }}
          >
            <Download size={14} /> Export CSV
          </button>
        </div>
      </div>

      {exportNotice && (
        <div
          className="card"
          style={{
            padding: "10px 14px",
            background: "var(--teal-soft)",
            borderColor: "#99d6cb",
            color: "var(--teal)",
            fontSize: 12.5,
            fontWeight: 600,
            display: "flex",
            alignItems: "center",
            gap: 8,
          }}
        >
          <ShieldCheck size={16} /> {exportNotice}
        </div>
      )}

      {/* Progress & Labeller Bar */}
      <div
        className="card"
        style={{
          padding: "14px 18px",
          display: "grid",
          gridTemplateColumns: "minmax(0, 1.8fr) minmax(240px, 1fr)",
          gap: 16,
          alignItems: "center",
        }}
      >
        <div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 8, flexWrap: "wrap" }}>
            <span style={{ fontSize: 13.5, fontWeight: 700 }}>
              {stats.labelled} / {stats.total} labelled <span style={{ color: "var(--muted)", fontWeight: 600 }}>({stats.pct}%)</span>
            </span>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              <span className="info-chip ok">Informal: {stats.informal}</span>
              <span className="info-chip danger">Not informal: {stats.notInformal}</span>
              <span className="info-chip warn">Unsure: {stats.unsure}</span>
              <span className="info-chip">Left: {stats.remaining}</span>
            </div>
          </div>
          <div style={{ width: "100%", height: 10, borderRadius: 999, background: "var(--tile-bg)", overflow: "hidden", display: "flex" }}>
            <div style={{ width: `${(stats.informal / stats.total) * 100}%`, background: "var(--teal)", transition: "width 0.2s ease" }} />
            <div style={{ width: `${(stats.notInformal / stats.total) * 100}%`, background: "var(--danger)", transition: "width 0.2s ease" }} />
            <div style={{ width: `${(stats.unsure / stats.total) * 100}%`, background: "var(--amber)", transition: "width 0.2s ease" }} />
          </div>
        </div>

        <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <span style={{ fontSize: 11, fontWeight: 700, color: "var(--muted)", textTransform: "uppercase", letterSpacing: "0.04em", display: "inline-flex", alignItems: "center", gap: 5 }}>
            <User size={12} /> Labelled by (auto-saved)
          </span>
          <input
            type="text"
            value={labeller}
            onChange={(e) => setLabeller(e.target.value)}
            placeholder="Your name or initials"
            style={{
              height: 36,
              borderRadius: 10,
              border: "1px solid var(--border-strong)",
              background: "var(--shell-bg)",
              padding: "0 11px",
              fontFamily: "inherit",
              fontSize: 12.5,
              color: "var(--ink)",
              outline: "none",
            }}
          />
        </label>
      </div>

      {/* Main Content */}
      {loading ? (
        <div className="card" style={{ textAlign: "center", padding: 48, color: "var(--muted)", fontSize: 13 }}>
          Loading 60 field verification points…
        </div>
      ) : error ? (
        <div className="card" style={{ background: "var(--danger-soft)", borderColor: "#f3c3be", color: "var(--danger)", fontSize: 13, fontWeight: 600 }}>
          {error}
        </div>
      ) : activePoint ? (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "minmax(0, 1.55fr) minmax(300px, 1fr)",
            gap: 14,
            alignItems: "start",
          }}
          className="label-main-grid"
        >
          {/* Left: Imagery Previews */}
          <div className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <h2 style={{ marginBottom: 0, fontSize: 18 }}>Point #{activePoint.point}</h2>
                  {activeEntry.label === "informal" && <span className="tier-pill tier-Moderate">Informal</span>}
                  {activeEntry.label === "not_informal" && <span className="tier-pill tier-Critical">Not Informal</span>}
                  {activeEntry.label === "unsure" && <span className="tier-pill tier-High">Unsure</span>}
                  {!activeEntry.label && <span className="info-chip">Unlabelled</span>}
                </div>
                <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 3, display: "inline-flex", alignItems: "center", gap: 5 }}>
                  <MapPin size={12} /> {activePoint.lat.toFixed(6)}, {activePoint.lon.toFixed(6)}
                </div>
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                <div style={{ display: "inline-flex", background: "var(--tile-bg)", padding: 3, borderRadius: 999 }}>
                  <button
                    type="button"
                    onClick={() => setBasemap("sat")}
                    className={`gm-btn ${basemap === "sat" ? "active" : ""}`}
                  >
                    Satellite
                  </button>
                  <button
                    type="button"
                    onClick={() => setBasemap("osm")}
                    className={`gm-btn ${basemap === "osm" ? "active" : ""}`}
                  >
                    Street
                  </button>
                </div>

                <a
                  href={activePoint.map_link}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    height: 34,
                    padding: "0 12px",
                    borderRadius: 999,
                    background: "var(--amber)",
                    color: "var(--ink)",
                    textDecoration: "none",
                    fontSize: 12,
                    fontWeight: 700,
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 5,
                    whiteSpace: "nowrap",
                  }}
                >
                  Open in Google Maps Satellite <ExternalLink size={12} />
                </a>
              </div>
            </div>

            {/* Mapbox Static Preview (when token is configured) + Interactive Leaflet Map */}
            {mapboxStaticUrl ? (
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <div style={{ position: "relative", borderRadius: 14, overflow: "hidden", border: "1px solid var(--border)", height: 340, background: "#e5eae7" }}>
                  <img
                    src={mapboxStaticUrl}
                    alt={`High-res satellite preview for point ${activePoint.point}`}
                    onError={() => setStaticImgError(true)}
                    style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
                  />
                  <span
                    style={{
                      position: "absolute",
                      left: 10,
                      bottom: 10,
                      background: "rgba(17,19,21,0.78)",
                      color: "#fff",
                      fontSize: 10.5,
                      fontWeight: 600,
                      padding: "4px 9px",
                      borderRadius: 999,
                    }}
                  >
                    Mapbox Static Satellite · z17.5
                  </span>
                </div>
                <div style={{ position: "relative", borderRadius: 14, overflow: "hidden", border: "1px solid var(--border)", height: 340 }}>
                  <LabelPreviewMap
                    lat={activePoint.lat}
                    lon={activePoint.lon}
                    point={activePoint.point}
                    basemap={basemap}
                    mapboxToken={mapboxToken}
                    maptilerKey={maptilerKey}
                  />
                  <span
                    style={{
                      position: "absolute",
                      left: 10,
                      bottom: 10,
                      zIndex: 500,
                      background: "rgba(17,19,21,0.78)",
                      color: "#fff",
                      fontSize: 10.5,
                      fontWeight: 600,
                      padding: "4px 9px",
                      borderRadius: 999,
                      pointerEvents: "none",
                    }}
                  >
                    Interactive · 25 m radius ring
                  </span>
                </div>
              </div>
            ) : (
              <div style={{ position: "relative", borderRadius: 14, overflow: "hidden", border: "1px solid var(--border)", height: 380 }}>
                <LabelPreviewMap
                  lat={activePoint.lat}
                  lon={activePoint.lon}
                  point={activePoint.point}
                  basemap={basemap}
                  mapboxToken={mapboxToken}
                  maptilerKey={maptilerKey}
                />
                <span
                  style={{
                    position: "absolute",
                    left: 10,
                    bottom: 10,
                    zIndex: 500,
                    background: "rgba(17,19,21,0.78)",
                    color: "#fff",
                    fontSize: 10.5,
                    fontWeight: 600,
                    padding: "4px 9px",
                    borderRadius: 999,
                    pointerEvents: "none",
                  }}
                >
                  Interactive {basemap === "sat" ? "Satellite (Esri World Imagery)" : "Street (OSM)"} · 25 m ring
                </span>
              </div>
            )}

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap", fontSize: 11.5, color: "var(--muted)" }}>
              <span>Inspect the structures inside the 25 m dashed ring. Open Google Maps for sharpest recent imagery &amp; Street View.</span>
              <span>Shortcuts: <b>1</b> informal · <b>2</b> not informal · <b>3</b> unsure · <b>←/→</b> navigate</span>
            </div>
          </div>

          {/* Right: Labelling Controls */}
          <div className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h2 style={{ marginBottom: 0 }}>Assign Label</h2>
              <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 11.5, fontWeight: 600, color: "var(--ink-soft)", cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={autoAdvance}
                  onChange={(e) => setAutoAdvance(e.target.checked)}
                  style={{ accentColor: "var(--ink)" }}
                />
                Auto-advance
              </label>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <button
                type="button"
                onClick={() => setPointLabel(activePoint.point, "informal", true)}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  padding: "13px 14px",
                  borderRadius: 12,
                  border: activeEntry.label === "informal" ? "2px solid var(--teal)" : "1px solid var(--border-strong)",
                  background: activeEntry.label === "informal" ? "var(--teal-soft)" : "#fff",
                  color: activeEntry.label === "informal" ? "var(--teal)" : "var(--ink)",
                  fontFamily: "inherit",
                  fontSize: 13.5,
                  fontWeight: 700,
                  cursor: "pointer",
                  textAlign: "left",
                }}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: 9 }}>
                  <CheckCircle2 size={18} /> Informal Settlement
                </span>
                <kbd style={{ fontSize: 11, fontWeight: 800, padding: "2px 7px", borderRadius: 6, background: "rgba(17,19,21,0.06)" }}>1</kbd>
              </button>

              <button
                type="button"
                onClick={() => setPointLabel(activePoint.point, "not_informal", true)}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  padding: "13px 14px",
                  borderRadius: 12,
                  border: activeEntry.label === "not_informal" ? "2px solid var(--danger)" : "1px solid var(--border-strong)",
                  background: activeEntry.label === "not_informal" ? "var(--danger-soft)" : "#fff",
                  color: activeEntry.label === "not_informal" ? "var(--danger)" : "var(--ink)",
                  fontFamily: "inherit",
                  fontSize: 13.5,
                  fontWeight: 700,
                  cursor: "pointer",
                  textAlign: "left",
                }}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: 9 }}>
                  <XCircle size={18} /> Not Informal (Formal / Other)
                </span>
                <kbd style={{ fontSize: 11, fontWeight: 800, padding: "2px 7px", borderRadius: 6, background: "rgba(17,19,21,0.06)" }}>2</kbd>
              </button>

              <button
                type="button"
                onClick={() => setPointLabel(activePoint.point, "unsure", true)}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  padding: "13px 14px",
                  borderRadius: 12,
                  border: activeEntry.label === "unsure" ? "2px solid var(--amber-deep)" : "1px solid var(--border-strong)",
                  background: activeEntry.label === "unsure" ? "var(--amber-soft)" : "#fff",
                  color: activeEntry.label === "unsure" ? "var(--amber-deep)" : "var(--ink)",
                  fontFamily: "inherit",
                  fontSize: 13.5,
                  fontWeight: 700,
                  cursor: "pointer",
                  textAlign: "left",
                }}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: 9 }}>
                  <HelpCircle size={18} /> Unsure / Unclear
                </span>
                <kbd style={{ fontSize: 11, fontWeight: 800, padding: "2px 7px", borderRadius: 6, background: "rgba(17,19,21,0.06)" }}>3</kbd>
              </button>
            </div>

            {activeEntry.label && (
              <button
                type="button"
                onClick={() => setPointLabel(activePoint.point, "", false)}
                style={{
                  alignSelf: "flex-start",
                  background: "none",
                  border: "none",
                  color: "var(--muted)",
                  fontSize: 11.5,
                  fontWeight: 600,
                  cursor: "pointer",
                  textDecoration: "underline",
                  padding: 0,
                }}
              >
                Clear label for Point #{activePoint.point}
              </button>
            )}

            <label style={{ display: "flex", flexDirection: "column", gap: 5 }}>
              <span style={{ fontSize: 11.5, fontWeight: 700, color: "var(--ink-soft)" }}>Notes (optional)</span>
              <textarea
                rows={3}
                value={activeEntry.notes}
                onChange={(e) => setPointNotes(activePoint.point, e.target.value)}
                placeholder="e.g., dense tin roofs along canal bank, commercial market, apartment block…"
                style={{
                  borderRadius: 12,
                  border: "1px solid var(--border-strong)",
                  background: "var(--shell-bg)",
                  padding: "10px 12px",
                  fontFamily: "inherit",
                  fontSize: 12.5,
                  color: "var(--ink)",
                  resize: "vertical",
                  outline: "none",
                }}
              />
            </label>

            {/* Prev / Next Navigation */}
            <div style={{ display: "flex", gap: 8, paddingTop: 4, borderTop: "1px solid var(--border)" }}>
              <button
                type="button"
                disabled={activeIdx === 0}
                onClick={() => setActiveIdx((i) => Math.max(0, i - 1))}
                style={{
                  flex: 1,
                  height: 38,
                  borderRadius: 10,
                  border: "1px solid var(--border-strong)",
                  background: "#fff",
                  color: activeIdx === 0 ? "var(--muted)" : "var(--ink)",
                  fontFamily: "inherit",
                  fontSize: 12.5,
                  fontWeight: 700,
                  cursor: activeIdx === 0 ? "not-allowed" : "pointer",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 5,
                }}
              >
                <ChevronLeft size={15} /> Prev
              </button>
              <button
                type="button"
                disabled={activeIdx >= points.length - 1}
                onClick={() => setActiveIdx((i) => Math.min(points.length - 1, i + 1))}
                style={{
                  flex: 1,
                  height: 38,
                  borderRadius: 10,
                  border: "none",
                  background: activeIdx >= points.length - 1 ? "var(--tile-bg)" : "var(--ink)",
                  color: activeIdx >= points.length - 1 ? "var(--muted)" : "#fff",
                  fontFamily: "inherit",
                  fontSize: 12.5,
                  fontWeight: 700,
                  cursor: activeIdx >= points.length - 1 ? "not-allowed" : "pointer",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 5,
                }}
              >
                Next <ChevronRight size={15} />
              </button>
            </div>

            {stats.remaining > 0 && (
              <button
                type="button"
                onClick={jumpToNextUnlabelled}
                style={{
                  height: 32,
                  borderRadius: 9,
                  border: "1px solid var(--border)",
                  background: "var(--tile-bg)",
                  color: "var(--ink-soft)",
                  fontFamily: "inherit",
                  fontSize: 11.5,
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                Jump to next unlabelled point →
              </button>
            )}

            <div
              style={{
                background: "var(--shell-bg)",
                borderRadius: 12,
                padding: "9px 11px",
                fontSize: 11,
                color: "var(--ink-soft)",
                lineHeight: 1.45,
                border: "1px solid var(--border)",
              }}
            >
              <b>Blinded protocol:</b> Model predictions, ISLI scores, and patch IDs are intentionally hidden to prevent
              confirmation bias. Progress auto-saves in your browser.
            </div>
          </div>
        </div>
      ) : null}

      {/* Quick Jump Grid */}
      {points.length > 0 && (
        <div className="card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10, flexWrap: "wrap", gap: 8 }}>
            <h2 style={{ marginBottom: 0 }}>Quick Jump Grid ({points.length} Points)</h2>
            <div style={{ display: "flex", gap: 10, fontSize: 11, fontWeight: 600, color: "var(--muted)", flexWrap: "wrap" }}>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                <span style={{ width: 10, height: 10, borderRadius: 3, background: "var(--teal-soft)", border: "1px solid var(--teal)" }} /> Informal
              </span>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                <span style={{ width: 10, height: 10, borderRadius: 3, background: "var(--danger-soft)", border: "1px solid var(--danger)" }} /> Not informal
              </span>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                <span style={{ width: 10, height: 10, borderRadius: 3, background: "var(--amber-soft)", border: "1px solid var(--amber-deep)" }} /> Unsure
              </span>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                <span style={{ width: 10, height: 10, borderRadius: 3, background: "var(--tile-bg)", border: "1px solid var(--border-strong)" }} /> Unlabelled
              </span>
            </div>
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(40px, 1fr))",
              gap: 6,
            }}
          >
            {points.map((p, idx) => {
              const entry = getEntry(p);
              const isCurrent = idx === activeIdx;
              let bg = "var(--tile-bg)";
              let color = "var(--ink-soft)";
              let border = "1px solid var(--border)";
              if (entry.label === "informal") {
                bg = "var(--teal-soft)";
                color = "var(--teal)";
                border = "1px solid #9ad3c8";
              } else if (entry.label === "not_informal") {
                bg = "var(--danger-soft)";
                color = "var(--danger)";
                border = "1px solid #f0bbb6";
              } else if (entry.label === "unsure") {
                bg = "var(--amber-soft)";
                color = "var(--amber-deep)";
                border = "1px solid #eed08a";
              }
              return (
                <button
                  key={p.point}
                  type="button"
                  onClick={() => setActiveIdx(idx)}
                  aria-label={`Jump to point ${p.point}${entry.label ? ` (${entry.label})` : " (unlabelled)"}`}
                  style={{
                    height: 34,
                    borderRadius: 9,
                    background: bg,
                    color,
                    border: isCurrent ? "2px solid var(--ink)" : border,
                    boxShadow: isCurrent ? "0 0 0 2px rgba(17,19,21,0.14)" : "none",
                    fontFamily: "inherit",
                    fontSize: 12,
                    fontWeight: isCurrent ? 800 : 700,
                    cursor: "pointer",
                    transition: "transform 0.1s ease",
                  }}
                >
                  {p.point}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <style jsx>{`
        @media (max-width: 980px) {
          .label-main-grid {
            grid-template-columns: 1fr !important;
          }
        }
      `}</style>
    </div>
  );
}
