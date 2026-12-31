"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  BookOpen,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Download,
  ExternalLink,
  FileJson,
  FileSpreadsheet,
  MapPin,
  Printer,
  ShieldCheck,
  Users,
} from "lucide-react";
import type { PatchFeature } from "@/lib/types";
import {
  buildKycCsvTemplate,
  buildOsmAuditGeoJsonString,
  buildOsmIdEditorUrl,
  ETHICAL_CHARTER_PRINCIPLES,
  KYC_SCHEMA_GUIDE,
  OSM_TAG_HINTS,
} from "@/lib/fieldKit";

function triggerDownload(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const CHARTER_TONE_STYLES = {
  teal: { bg: "var(--teal-soft)", border: "#9ed6cb", badgeText: "var(--teal)", accent: "var(--teal)" },
  amber: { bg: "var(--amber-soft)", border: "#f2d694", badgeText: "var(--amber-deep)", accent: "var(--amber-deep)" },
  rose: { bg: "var(--danger-soft)", border: "#f3c0ba", badgeText: "var(--danger)", accent: "var(--danger)" },
  slate: { bg: "#f1f5f9", border: "#cbd5e1", badgeText: "#334155", accent: "#475569" },
} as const;

export default function FieldKitPage() {
  const [patches, setPatches] = useState<PatchFeature[]>([]);
  const [selectedPatchId, setSelectedPatchId] = useState<string>("");
  const [loadingPatches, setLoadingPatches] = useState(true);
  const [patchError, setPatchError] = useState<string | null>(null);
  const [showSchema, setShowSchema] = useState(false);
  const [downloadNotice, setDownloadNotice] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/patches?sort=priority", { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return (await res.json()) as { features?: PatchFeature[] };
      })
      .then((data) => {
        if (cancelled) return;
        const sorted = [...(data.features ?? [])].sort((a, b) =>
          a.properties.patch_id.localeCompare(b.properties.patch_id, undefined, { numeric: true })
        );
        setPatches(sorted);
      })
      .catch((err) => {
        if (!cancelled) setPatchError(err instanceof Error ? err.message : "Could not load patches.");
      })
      .finally(() => {
        if (!cancelled) setLoadingPatches(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const selectedPatch = useMemo(
    () => patches.find((f) => f.properties.patch_id === selectedPatchId)?.properties ?? null,
    [patches, selectedPatchId]
  );

  const osmIdUrl = buildOsmIdEditorUrl(selectedPatch?.centroid_lat, selectedPatch?.centroid_lon);

  const handleDownloadCsv = () => {
    triggerDownload("chennai_kyc_field_survey_template.csv", buildKycCsvTemplate(), "text/csv;charset=utf-8");
    setDownloadNotice(
      `Downloaded chennai_kyc_field_survey_template.csv (${KYC_SCHEMA_GUIDE.length} blank columns, 0 pre-filled rows).`
    );
    setTimeout(() => setDownloadNotice(null), 4500);
  };

  const handleDownloadGeoJson = () => {
    triggerDownload(
      "chennai_osm_toilet_water_audit_template.geojson",
      buildOsmAuditGeoJsonString(),
      "application/geo+json;charset=utf-8"
    );
    setDownloadNotice(
      "Downloaded chennai_osm_toilet_water_audit_template.geojson (blank FeatureCollection, features: [])."
    );
    setTimeout(() => setDownloadNotice(null), 4500);
  };

  const osmToiletCount = selectedPatch?.services_within_500m?.toilet ?? null;
  const osmNearestToilet = selectedPatch?.nearest_service_m?.toilet ?? null;
  const googleMapsUrl = selectedPatch
    ? `https://www.google.com/maps/@${selectedPatch.centroid_lat},${selectedPatch.centroid_lon},18z/data=!3m1!1e3`
    : null;

  return (
    <div className="page-scroll fk-root">
      {/* Page Header (screen only) */}
      <div className="page-head no-print">
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <h1>Community Field Kit &amp; Ethical Charter</h1>
            <span className="info-chip ok" style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
              <Users size={11} /> Know Your City (SDI)
            </span>
            <span className="info-chip" style={{ background: "#f1f5f9", color: "#334155" }}>
              Missing Maps (HOT)
            </span>
            <span className="info-chip warn">Blank Templates · Zero Fake Data</span>
          </div>
          <p>
            Printable Field Papers-style community profiling form, blank KoboToolbox/ODK &amp; OpenStreetMap audit
            templates, and mandatory ethical safeguards for Central Chennai fieldwork.
          </p>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <Link
            href="/label"
            className="pill-action"
            style={{ textDecoration: "none", boxShadow: "none", border: "1px solid var(--border-strong)", height: 38 }}
          >
            <ClipboardCheck size={14} /> 60-Pt Labeller
          </Link>
          <button
            type="button"
            onClick={() => window.print()}
            className="pill-action active"
            style={{ boxShadow: "none", height: 38, padding: "0 14px" }}
          >
            <Printer size={14} /> Print Survey Sheet
          </button>
        </div>
      </div>

      {/* Screen feedback notice */}
      {downloadNotice && (
        <div
          className="card no-print"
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
          <ShieldCheck size={16} /> {downloadNotice}
        </div>
      )}

      {/* Patch Selector & Pre-visit Context (screen only) */}
      <div className="card no-print" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div className="fk-selector-row">
          <div style={{ display: "flex", flexDirection: "column", gap: 4, flex: "1 1 320px" }}>
            <label
              htmlFor="fk-patch-select"
              style={{
                fontSize: 11,
                fontWeight: 700,
                color: "var(--muted)",
                textTransform: "uppercase",
                letterSpacing: "0.04em",
              }}
            >
              Pre-fill Survey Header Location (Optional)
            </label>
            <select
              id="fk-patch-select"
              value={selectedPatchId}
              onChange={(e) => setSelectedPatchId(e.target.value)}
              disabled={loadingPatches}
              style={{
                height: 40,
                borderRadius: 11,
                border: "1px solid var(--border-strong)",
                background: "var(--shell-bg)",
                padding: "0 12px",
                fontFamily: "inherit",
                fontSize: 13,
                fontWeight: 600,
                color: "var(--ink)",
                cursor: "pointer",
              }}
            >
              <option value="">
                Blank Settlement (unassigned / new area — write in manually)
              </option>
              {patches.map((f) => {
                const p = f.properties;
                return (
                  <option key={p.patch_id} value={p.patch_id}>
                    {p.patch_id} — {p.nearest_locality} ({p.priority_tier} · {p.area_ha} ha)
                  </option>
                );
              })}
            </select>
            {patchError && (
              <span style={{ fontSize: 11.5, color: "var(--danger)", fontWeight: 600 }}>
                Could not load patches from /api/patches ({patchError}). Blank sheet remains ready to print.
              </span>
            )}
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            {selectedPatch && googleMapsUrl && (
              <a
                href={googleMapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="pill-action"
                style={{ textDecoration: "none", boxShadow: "none", border: "1px solid var(--border-strong)", height: 40 }}
              >
                <MapPin size={14} /> Satellite View <ExternalLink size={12} />
              </a>
            )}
            <a
              href={osmIdUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="pill-action"
              style={{ textDecoration: "none", boxShadow: "none", border: "1px solid var(--border-strong)", height: 40 }}
            >
              Edit in OSM iD <ExternalLink size={12} />
            </a>
          </div>
        </div>

        {selectedPatch && (
          <div
            style={{
              background: "#f8fafc",
              border: "1px solid #cbd5e1",
              borderRadius: 12,
              padding: "11px 14px",
              display: "flex",
              flexWrap: "wrap",
              justifyContent: "space-between",
              alignItems: "center",
              gap: 10,
              fontSize: 12,
            }}
          >
            <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
              <span style={{ fontWeight: 700, color: "#0f172a" }}>
                Pre-visit remote-sensing / OSM context for {selectedPatch.patch_id} (NOT community survey data)
              </span>
              <span style={{ color: "#475569" }}>
                Centroid: <code>{selectedPatch.centroid_lat.toFixed(5)}, {selectedPatch.centroid_lon.toFixed(5)}</code>
                {" · "}Area: <b>{selectedPatch.area_ha} ha</b>
                {" · "}OSM toilets within 500 m: <b>{osmToiletCount ?? "—"}</b>
                {" · "}Nearest mapped toilet: <b>{osmNearestToilet != null ? `${osmNearestToilet} m` : "—"}</b>
                {selectedPatch.elevation_m != null && (
                  <>
                    {" · "}DEM approx.: <b>{selectedPatch.elevation_m} m</b>
                  </>
                )}
              </span>
            </div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              <span className={`tier-pill tier-${selectedPatch.priority_tier}`}>{selectedPatch.priority_tier}</span>
              {selectedPatch.landuse_check && /commercial|verify/i.test(selectedPatch.landuse_check) && (
                <span className="info-chip warn">{selectedPatch.landuse_check}</span>
              )}
            </div>
          </div>
        )}
      </div>

      {/* SECTION 1: PRINTABLE FIELD PAPERS SURVEY SHEET */}
      <section
        className="card fk-print-sheet"
        aria-label="Printable Field Papers Community Survey Form"
        style={{ padding: "22px 24px", borderColor: "#cbd5e1" }}
      >
        {/* Sheet Title Band */}
        <div className="fk-sheet-header">
          <div>
            <div className="fk-eyebrow">
              CHENNAI URBAN ATLAS · FIELD PAPERS COMMUNITY PROFILING SHEET
            </div>
            <h2 style={{ fontSize: 19, fontWeight: 800, marginBottom: 2, letterSpacing: "-0.02em", color: "#0f172a" }}>
              Community Infrastructure &amp; Service-Gap Field Form
            </h2>
            <p style={{ fontSize: 11.5, color: "#475569" }}>
              Informed by Know Your City (SDI) &amp; Missing Maps (HOT) · Settlement-level only · Zero household PII
            </p>
          </div>
          <div className="fk-blank-badge">
            BLANK FORM
            <span>Verify on ground</span>
          </div>
        </div>

        {/* Settlement Header Block */}
        <div className="fk-id-grid">
          <div className="fk-id-cell">
            <span className="fk-k">Patch ID</span>
            <span className="fk-v">
              {selectedPatch ? selectedPatch.patch_id : <span className="fk-line">&nbsp;</span>}
            </span>
          </div>
          <div className="fk-id-cell fk-id-wide">
            <span className="fk-k">Locality / Community Name</span>
            <span className="fk-v">
              {selectedPatch ? selectedPatch.nearest_locality : <span className="fk-line">&nbsp;</span>}
            </span>
          </div>
          <div className="fk-id-cell">
            <span className="fk-k">Centroid (WGS84)</span>
            <span className="fk-v fk-mono">
              {selectedPatch
                ? `${selectedPatch.centroid_lat.toFixed(5)}, ${selectedPatch.centroid_lon.toFixed(5)}`
                : <span className="fk-line">&nbsp;</span>}
            </span>
          </div>
          <div className="fk-id-cell">
            <span className="fk-k">GCC Zone / Ward</span>
            <span className="fk-v"><span className="fk-line">&nbsp;</span></span>
          </div>
          <div className="fk-id-cell fk-id-wide">
            <span className="fk-k">Local Landmark / Street Boundaries</span>
            <span className="fk-v"><span className="fk-line">&nbsp;</span></span>
          </div>
          <div className="fk-id-cell">
            <span className="fk-k">Sheet # / Total</span>
            <span className="fk-v">_____ / _____</span>
          </div>
        </div>

        {/* 0. Informed Consent Gate [REQUIRED] */}
        <div className="fk-consent-box">
          <div className="fk-section-title" style={{ color: "#9a3412", marginBottom: 6 }}>
            <AlertTriangle size={14} className="fk-screen-icon" />
            <span>0. Informed Community Consent Obtained [REQUIRED — STOP IF NO]</span>
          </div>
          <div className="fk-check-grid fk-cols-3">
            <label className="fk-check"><span className="fk-box" /> Yes — community rep briefed &amp; consented</label>
            <label className="fk-check"><span className="fk-box" /> Yes — verbal consent witnessed</label>
            <label className="fk-check fk-stop"><span className="fk-box" /> No — <strong>STOP &amp; do not enumerate</strong></label>
          </div>
          <div className="fk-field-row" style={{ marginTop: 8 }}>
            <div className="fk-field">Consent role (no private ID/phone): <span className="fk-line fk-flex" /></div>
            <div className="fk-field">Witness initials: <span className="fk-line fk-sm" /></div>
            <div className="fk-field">
              Language:
              <span className="fk-inline-checks">
                <span className="fk-check"><span className="fk-box" /> Tamil</span>
                <span className="fk-check"><span className="fk-box" /> English</span>
                <span className="fk-check"><span className="fk-box" /> Other: _______</span>
              </span>
            </div>
          </div>
        </div>

        {/* 1. Enumeration Date & Team */}
        <div className="fk-block">
          <div className="fk-section-title">1. Enumeration Date &amp; Team</div>
          <div className="fk-field-row">
            <div className="fk-field">Date (DD/MM/YYYY): <span className="fk-line fk-md" /></div>
            <div className="fk-field">Start / End time: <span className="fk-line fk-md" /></div>
            <div className="fk-field">GPS accuracy (±m): <span className="fk-line fk-sm" /></div>
          </div>
          <div className="fk-field-row" style={{ marginTop: 7 }}>
            <div className="fk-field">Enumerator name(s) / ID: <span className="fk-line fk-flex" /></div>
            <div className="fk-field">Community partner / federation: <span className="fk-line fk-flex" /></div>
          </div>
          <div className="fk-field-row" style={{ marginTop: 7 }}>
            <div className="fk-field">
              Weather / recent rain:
              <span className="fk-inline-checks">
                <span className="fk-check"><span className="fk-box" /> Dry</span>
                <span className="fk-check"><span className="fk-box" /> Light rain</span>
                <span className="fk-check"><span className="fk-box" /> Heavy rain (&lt;48 h)</span>
              </span>
            </div>
          </div>
        </div>

        {/* 2 & 3 side by side */}
        <div className="fk-two-col">
          {/* 2. Structure / Roof Types */}
          <div className="fk-block">
            <div className="fk-section-title">2. Structure &amp; Roof Types (tick all observed)</div>
            <div className="fk-check-grid fk-cols-2">
              <label className="fk-check"><span className="fk-box" /> RCC / concrete slab</label>
              <label className="fk-check"><span className="fk-box" /> GI / tin / metal sheet</label>
              <label className="fk-check"><span className="fk-box" /> Asbestos / cement sheet</label>
              <label className="fk-check"><span className="fk-box" /> Thatch / palm / tarpaulin</label>
              <label className="fk-check"><span className="fk-box" /> Clay / Mangalore tile</label>
              <label className="fk-check"><span className="fk-box" /> Mixed / other</label>
            </div>
            <div className="fk-field-row" style={{ marginTop: 8 }}>
              <div className="fk-field">Typical floors: <span className="fk-line fk-sm" /></div>
              <div className="fk-field">Dominant share (%): <span className="fk-line fk-sm" /></div>
            </div>
            <div className="fk-field" style={{ marginTop: 6 }}>
              Commercial / shopfront mix note: <span className="fk-line fk-flex" />
            </div>
          </div>

          {/* 3. Tenure Status */}
          <div className="fk-block">
            <div className="fk-section-title">3. Tenure Status (settlement-level, non-legal)</div>
            <div className="fk-check-grid fk-cols-2">
              <label className="fk-check"><span className="fk-box" /> Patta / registered title</label>
              <label className="fk-check"><span className="fk-box" /> TNUHDB / govt allotment</label>
              <label className="fk-check"><span className="fk-box" /> Informal rental</label>
              <label className="fk-check"><span className="fk-box" /> Non-notified / canal edge</label>
              <label className="fk-check"><span className="fk-box" /> Customary / disputed</label>
              <label className="fk-check"><span className="fk-box" /> Prefer not to disclose</label>
            </div>
            <div className="fk-field-row" style={{ marginTop: 8 }}>
              <div className="fk-field">
                Recent eviction notice reported?
                <span className="fk-inline-checks">
                  <span className="fk-check"><span className="fk-box" /> Yes</span>
                  <span className="fk-check"><span className="fk-box" /> No</span>
                  <span className="fk-check"><span className="fk-box" /> Unsure</span>
                </span>
              </div>
            </div>
            <div className="fk-field" style={{ marginTop: 6 }}>
              Notes (verify legally via GCC/TNUHDB): <span className="fk-line fk-flex" />
            </div>
          </div>
        </div>

        {/* 4. Water Source & Hours */}
        <div className="fk-block">
          <div className="fk-section-title">4. Water Source &amp; Supply Hours</div>
          <div className="fk-check-grid fk-cols-3">
            <label className="fk-check"><span className="fk-box" /> Piped Metro Water (shared tap)</label>
            <label className="fk-check"><span className="fk-box" /> Piped Metro Water (household)</label>
            <label className="fk-check"><span className="fk-box" /> Handpump / borewell</label>
            <label className="fk-check"><span className="fk-box" /> Water tanker supply</label>
            <label className="fk-check"><span className="fk-box" /> Public standpost / kiosk</label>
            <label className="fk-check"><span className="fk-box" /> Bought can / bottled water</label>
          </div>
          <div className="fk-field-row" style={{ marginTop: 8 }}>
            <div className="fk-field">Hours / supply day: <span className="fk-line fk-sm" /></div>
            <div className="fk-field">Days / week: <span className="fk-line fk-sm" /></div>
            <div className="fk-field">Typical queue (min): <span className="fk-line fk-sm" /></div>
            <div className="fk-field">
              Quality:
              <span className="fk-inline-checks">
                <span className="fk-check"><span className="fk-box" /> Clear</span>
                <span className="fk-check"><span className="fk-box" /> Odour/colour</span>
                <span className="fk-check"><span className="fk-box" /> Low pressure</span>
              </span>
            </div>
          </div>
        </div>

        {/* 5. Working Public Toilets Count (VERIFY OSM 500 m GAP) */}
        <div className="fk-block fk-toilet-verify">
          <div className="fk-section-title" style={{ color: "var(--teal)" }}>
            <span>5. Working Public Toilets Count — Verify OSM 500 m Gap!</span>
          </div>
          <p style={{ fontSize: 11, color: "#334155", marginBottom: 8 }}>
            {selectedPatch
              ? `Pre-visit OSM check for ${selectedPatch.patch_id}: ${osmToiletCount ?? "—"} toilet(s) mapped within 500 m (nearest mapped: ${osmNearestToilet != null ? `${osmNearestToilet} m` : "—"}). Physically confirm on foot whether toilets exist but are unmapped, or if the gap is real.`
              : "OSM currently maps only 12 public toilets across Central Chennai (30 of 35 patches have no mapped toilet within 500 m). Physically verify whether facilities exist unmapped or if the gap is real."}
          </p>
          <div className="fk-table-mini">
            <div className="r-row"><span>Total public / community toilet blocks observed</span><span className="fk-blank-slot">________</span></div>
            <div className="r-row"><span>Working functional seats (Men / Women / Accessible / Shared)</span><span className="fk-blank-slot">M: ___ &nbsp; W: ___ &nbsp; Acc: ___ &nbsp; Sh: ___</span></div>
            <div className="r-row"><span>Non-functional / locked / demolished blocks</span><span className="fk-blank-slot">________</span></div>
            <div className="r-row"><span>Fee per use &amp; opening hours</span><span className="fk-blank-slot">Fee: ☐ Free ☐ ₹____ &nbsp;|&nbsp; Hrs: ☐ 24/7 ☐ ______</span></div>
            <div className="r-row"><span>Water &amp; lighting inside working blocks</span><span className="fk-blank-slot">Water: ☐ Y ☐ N &nbsp;|&nbsp; Light: ☐ Y ☐ N</span></div>
            <div className="r-row"><span>Operator / maintenance agency</span><span className="fk-blank-slot">☐ GCC ☐ Community ☐ Private ☐ NGO ☐ Unclear</span></div>
            <div className="r-row"><span>OSM 500 m gap outcome</span><span className="fk-blank-slot">☐ Confirmed gap ☐ Unmapped found ☐ Partial</span></div>
          </div>
        </div>

        {/* 6 & 7 side by side */}
        <div className="fk-two-col">
          {/* 6. Drainage / Flood Waterline Height */}
          <div className="fk-block">
            <div className="fk-section-title">6. Drainage &amp; Flood Waterline Height</div>
            <div className="fk-check-grid fk-cols-2">
              <label className="fk-check"><span className="fk-box" /> None / earthen channel</label>
              <label className="fk-check"><span className="fk-box" /> Open concrete drain</label>
              <label className="fk-check"><span className="fk-box" /> Covered stormwater drain</label>
              <label className="fk-check"><span className="fk-box" /> Blocked / overflowing</label>
              <label className="fk-check"><span className="fk-box" /> Sewage mixed in drain</label>
              <label className="fk-check"><span className="fk-box" /> Solid-waste dumping</label>
            </div>
            <div className="fk-field-row" style={{ marginTop: 8 }}>
              <div className="fk-field">Wall waterline height: <span className="fk-line fk-sm" /> cm / ft</div>
              <div className="fk-field">Event / yr: <span className="fk-line fk-sm" /></div>
            </div>
            <div className="fk-field" style={{ marginTop: 6 }}>
              Waterlogging duration after heavy rain: <span className="fk-line fk-sm" /> hrs / days
            </div>
          </div>

          {/* 7. Street Lighting & Ambulance Access */}
          <div className="fk-block">
            <div className="fk-section-title">7. Street Lighting &amp; Ambulance Access</div>
            <div className="fk-check-grid fk-cols-3">
              <label className="fk-check"><span className="fk-box" /> Most lanes lit</label>
              <label className="fk-check"><span className="fk-box" /> Partial lighting</label>
              <label className="fk-check"><span className="fk-box" /> Few / none</label>
            </div>
            <div className="fk-field-row" style={{ marginTop: 8 }}>
              <div className="fk-field">Working lights: <span className="fk-line fk-sm" /></div>
              <div className="fk-field">Broken / dark: <span className="fk-line fk-sm" /></div>
              <div className="fk-field">Narrowest lane: <span className="fk-line fk-sm" /> m</div>
            </div>
            <div className="fk-check-grid fk-cols-3" style={{ marginTop: 8 }}>
              <label className="fk-check"><span className="fk-box" /> Ambulance full access</label>
              <label className="fk-check"><span className="fk-box" /> 2-wheeler / handcart only</label>
              <label className="fk-check"><span className="fk-box" /> Blocked / inaccessible</label>
            </div>
          </div>
        </div>

        {/* 8. Priority Requests */}
        <div className="fk-block">
          <div className="fk-section-title">8. Community-Stated Priority Requests (tick &amp; rank 1–5)</div>
          <div className="fk-check-grid fk-cols-4" style={{ marginBottom: 8 }}>
            <label className="fk-check"><span className="fk-box" /> Drinking water</label>
            <label className="fk-check"><span className="fk-box" /> Toilets / sanitation</label>
            <label className="fk-check"><span className="fk-box" /> Drainage / flood relief</label>
            <label className="fk-check"><span className="fk-box" /> Street lighting</label>
            <label className="fk-check"><span className="fk-box" /> Lanes / emergency access</label>
            <label className="fk-check"><span className="fk-box" /> Solid-waste pickup</label>
            <label className="fk-check"><span className="fk-box" /> Health / Anganwadi</label>
            <label className="fk-check"><span className="fk-box" /> Tenure / other</label>
          </div>
          <div className="fk-priority-lines">
            <div>1. <span className="fk-line fk-flex" /></div>
            <div>2. <span className="fk-line fk-flex" /></div>
            <div>3. <span className="fk-line fk-flex" /></div>
            <div>4. <span className="fk-line fk-flex" /></div>
            <div>5. <span className="fk-line fk-flex" /></div>
          </div>
        </div>

        {/* 9. Field Papers Sketch & Waypoint Grid (blank) */}
        <div className="fk-block fk-page-break-avoid">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6, flexWrap: "wrap", gap: 6 }}>
            <div className="fk-section-title" style={{ marginBottom: 0 }}>9. Field Papers Sketch Map &amp; POI Waypoint Log</div>
            <span style={{ fontSize: 10, color: "#64748b", fontWeight: 600 }}>
              Symbols: T = Toilet · W = Water tap · D = Blocked drain · F = Flood mark · L = Unlit lane · N ↑
            </span>
          </div>
          <div className="fk-sketch-grid" aria-label="Blank dotted sketch grid for field mapping">
            <div className="fk-north">N ↑</div>
          </div>
          <table className="fk-wp-table">
            <thead>
              <tr>
                <th>ID</th>
                <th>Type (T/W/D/F/L)</th>
                <th>Working?</th>
                <th>Fee / Hours</th>
                <th>Location / Landmark (no private home names)</th>
                <th>OSM Tag</th>
              </tr>
            </thead>
            <tbody>
              {["W1", "W2", "W3", "W4"].map((id) => (
                <tr key={id}>
                  <td style={{ fontWeight: 700 }}>{id}</td>
                  <td>&nbsp;</td>
                  <td>☐ Y ☐ N</td>
                  <td>&nbsp;</td>
                  <td>&nbsp;</td>
                  <td>&nbsp;</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="fk-sheet-footer">
          <span><strong>Privacy rule:</strong> Do NOT write household names, phone numbers, Aadhaar/ID numbers, or identifiable resident photos on this sheet.</span>
          <span>Chennai Urban Atlas · Blank Field Kit · Rev 1</span>
        </div>
      </section>

      {/* SECTION 2: DOWNLOADABLE BLANK TEMPLATES & TOOLS (screen only) */}
      <section className="no-print" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", flexWrap: "wrap", gap: 8 }}>
          <div>
            <h2 style={{ fontSize: 17, fontWeight: 800, letterSpacing: "-0.02em" }}>
              Downloadable Blank Templates &amp; Mapping Tools
            </h2>
            <p style={{ fontSize: 12.5, color: "var(--muted)" }}>
              Generated directly in your browser with zero pre-filled or fabricated responses. Ready for KoboToolbox, ODK, QGIS, and OpenStreetMap.
            </p>
          </div>
        </div>

        <div className="fk-templates-grid">
          {/* CSV Template Card */}
          <div className="card" style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", gap: 12 }}>
            <div>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 8 }}>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 7, fontSize: 14.5, fontWeight: 700 }}>
                  <FileSpreadsheet size={18} style={{ color: "var(--teal)" }} /> KoboToolbox / ODK Blank CSV
                </span>
                <span className="info-chip ok">Header-only</span>
              </div>
              <p style={{ fontSize: 12.2, color: "var(--ink-soft)", lineHeight: 1.5 }}>
                41 standardized, non-PII columns covering consent gate, team metadata, structure/roof types, tenure, water
                hours, public toilet gap audit, drainage/flood waterline height, street lighting, ambulance access, and community priorities.
              </p>
              <div className="r-row" style={{ marginTop: 10 }}>
                <span style={{ color: "var(--muted)" }}>Filename</span>
                <code style={{ fontSize: 11.2 }}>chennai_kyc_field_survey_template.csv</code>
              </div>
              <div className="r-row">
                <span style={{ color: "var(--muted)" }}>Pre-filled rows</span>
                <span style={{ fontWeight: 700 }}>0 (strictly blank)</span>
              </div>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <button
                type="button"
                onClick={handleDownloadCsv}
                className="dl-btn"
                style={{ width: "100%", border: "none", cursor: "pointer", alignItems: "center", gap: 7, marginTop: 0 }}
              >
                <Download size={14} /> Download Blank CSV Template
              </button>
              <button
                type="button"
                onClick={() => setShowSchema((s) => !s)}
                style={{
                  width: "100%",
                  border: "1px solid var(--border-strong)",
                  background: "var(--shell-bg)",
                  color: "var(--ink-soft)",
                  borderRadius: 10,
                  padding: "7px 10px",
                  fontFamily: "inherit",
                  fontSize: 11.5,
                  fontWeight: 700,
                  cursor: "pointer",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 5,
                }}
              >
                {showSchema ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                {showSchema ? "Hide" : "Preview"} {KYC_SCHEMA_GUIDE.length}-Column Schema Guide
              </button>
            </div>
          </div>

          {/* GeoJSON Template Card */}
          <div className="card" style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", gap: 12 }}>
            <div>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 8 }}>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 7, fontSize: 14.5, fontWeight: 700 }}>
                  <FileJson size={18} style={{ color: "var(--amber-deep)" }} /> Blank GeoJSON POI Audit
                </span>
                <span className="info-chip warn">features: []</span>
              </div>
              <p style={{ fontSize: 12.2, color: "var(--ink-soft)", lineHeight: 1.5 }}>
                RFC 7946 empty <code>FeatureCollection</code> with embedded OpenStreetMap tagging hints for auditing unmapped
                public toilets and drinking-water points. Load into QGIS, geojson.io, or JOSM after consented fieldwork.
              </p>
              <div style={{ marginTop: 10 }}>
                {OSM_TAG_HINTS.slice(0, 5).map((item) => (
                  <div className="r-row" key={item.tag}>
                    <code style={{ fontSize: 11.2, fontWeight: 700, color: "#0f172a" }}>{item.tag}</code>
                    <span style={{ fontSize: 11.2, color: "var(--muted)" }}>{item.values}</span>
                  </div>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={handleDownloadGeoJson}
              className="dl-btn"
              style={{ width: "100%", border: "none", cursor: "pointer", alignItems: "center", gap: 7, marginTop: 0, background: "#0f172a" }}
            >
              <Download size={14} /> Download Blank GeoJSON Template
            </button>
          </div>

          {/* Companion Tools & Docs Card */}
          <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 14.5, fontWeight: 700 }}>
              <BookOpen size={18} style={{ color: "#334155" }} /> Companion Tools &amp; Docs
            </div>
            <p style={{ fontSize: 12.2, color: "var(--ink-soft)", lineHeight: 1.5 }}>
              Pair desk-based blinded validation with consented local OpenStreetMap mapping and mobile ODK/Kobo data collection.
            </p>

            <div style={{ display: "flex", flexDirection: "column", gap: 7, marginTop: 2 }}>
              <Link href="/label" className="fk-link-row">
                <span>
                  <b>60-Point Blinded Labeller</b>
                  <small>Internal satellite accuracy verification workflow</small>
                </span>
                <ClipboardCheck size={15} />
              </Link>
              <a href={osmIdUrl} target="_blank" rel="noopener noreferrer" className="fk-link-row">
                <span>
                  <b>OpenStreetMap iD Editor</b>
                  <small>{selectedPatch ? `Centered on ${selectedPatch.patch_id}` : "Centered on Central Chennai AOI"}</small>
                </span>
                <ExternalLink size={14} />
              </a>
              <a href="https://support.kobotoolbox.org/" target="_blank" rel="noopener noreferrer" className="fk-link-row">
                <span>
                  <b>KoboToolbox Documentation</b>
                  <small>Offline Android/Enketo form building &amp; sync</small>
                </span>
                <ExternalLink size={14} />
              </a>
              <a href="https://xlsform.org/en/" target="_blank" rel="noopener noreferrer" className="fk-link-row">
                <span>
                  <b>XLSForm Standard Reference</b>
                  <small>Convert CSV columns into ODK/Kobo mobile forms</small>
                </span>
                <ExternalLink size={14} />
              </a>
              <a href="https://fieldpapers.org/" target="_blank" rel="noopener noreferrer" className="fk-link-row">
                <span>
                  <b>Field Papers Atlases</b>
                  <small>Printable QR-georeferenced OSM walking maps</small>
                </span>
                <ExternalLink size={14} />
              </a>
              <a href="https://www.missingmaps.org/" target="_blank" rel="noopener noreferrer" className="fk-link-row">
                <span>
                  <b>Missing Maps (HOT)</b>
                  <small>Ethical community &amp; volunteer mapping guidance</small>
                </span>
                <ExternalLink size={14} />
              </a>
            </div>
          </div>
        </div>

        {/* Optional expandable schema guide */}
        {showSchema && (
          <div className="card">
            <h2 style={{ marginBottom: 8 }}>CSV / KoboToolbox Field Schema Reference ({KYC_SCHEMA_GUIDE.length} Columns)</h2>
            <div className="table-wrap">
              <table className="clean-table">
                <thead>
                  <tr>
                    <th>Column Name</th>
                    <th>Section</th>
                    <th>Type</th>
                    <th>Required</th>
                    <th>Choices / Coding Note</th>
                  </tr>
                </thead>
                <tbody>
                  {KYC_SCHEMA_GUIDE.map((f) => (
                    <tr key={f.column}>
                      <td><code>{f.column}</code></td>
                      <td>{f.section}</td>
                      <td>{f.type}</td>
                      <td>{f.required ? <span className="tier-pill tier-Critical">Yes</span> : <span style={{ color: "var(--muted)" }}>Optional</span>}</td>
                      <td style={{ whiteSpace: "normal", minWidth: 220 }}>{f.hint}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Full OSM Tag Reference */}
        <div className="card">
          <h2 style={{ marginBottom: 8 }}>OpenStreetMap Tagging Hints (Toilet &amp; Drinking Water Audit)</h2>
          <div className="table-wrap">
            <table className="clean-table">
              <thead>
                <tr>
                  <th>OSM Tag</th>
                  <th>Recommended Values</th>
                  <th>Field Meaning</th>
                </tr>
              </thead>
              <tbody>
                {OSM_TAG_HINTS.map((t) => (
                  <tr key={t.tag}>
                    <td><code>{t.tag}</code></td>
                    <td><code>{t.values}</code></td>
                    <td style={{ whiteSpace: "normal" }}>{t.purpose}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* SECTION 3: ETHICAL MAPPING & NON-HARM CHARTER (screen only) */}
      <section className="no-print" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div>
          <h2 style={{ fontSize: 17, fontWeight: 800, letterSpacing: "-0.02em", display: "flex", alignItems: "center", gap: 8 }}>
            <ShieldCheck size={19} style={{ color: "var(--teal)" }} /> Ethical Mapping &amp; Non-Harm Charter
          </h2>
          <p style={{ fontSize: 12.5, color: "var(--muted)", marginTop: 2 }}>
            Grounded in Humanitarian OpenStreetMap Team (HOT) / Missing Maps ethics and Slum/Shack Dwellers International (SDI) Know Your City principles.
          </p>
        </div>

        <div className="fk-charter-grid">
          {ETHICAL_CHARTER_PRINCIPLES.map((p) => {
            const tone = CHARTER_TONE_STYLES[p.tone];
            return (
              <article
                key={p.number}
                className="card"
                style={{
                  borderTop: `3px solid ${tone.accent}`,
                  display: "flex",
                  flexDirection: "column",
                  gap: 8,
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                  <span style={{ fontSize: 14.5, fontWeight: 800, color: "#0f172a" }}>
                    <span style={{ color: tone.accent, marginRight: 6 }}>{p.number}.</span>
                    {p.title}
                  </span>
                  <span
                    className="info-chip"
                    style={{
                      background: tone.bg,
                      border: `1px solid ${tone.border}`,
                      color: tone.badgeText,
                      fontSize: 10,
                    }}
                  >
                    {p.pillar}
                  </span>
                </div>
                <p style={{ fontSize: 12.3, color: "var(--ink-soft)", lineHeight: 1.55 }}>{p.body}</p>
                <div
                  style={{
                    marginTop: "auto",
                    paddingTop: 8,
                    borderTop: "1px dashed var(--border)",
                    fontSize: 11.4,
                    color: "#334155",
                    fontWeight: 600,
                  }}
                >
                  Practice check: <span style={{ fontWeight: 500, color: "var(--ink-soft)" }}>{p.checklist}</span>
                </div>
              </article>
            );
          })}
        </div>

        <div className="callout-note">
          <strong>Important legal &amp; data caveat:</strong> This platform provides open-data screening tools only. Satellite-derived
          <code> INF-*</code> patches are <strong>not</strong> legally confirmed informal settlements, and OSM absence counts do{" "}
          <strong>not</strong> prove absence of infrastructure on the ground. Before publishing maps, budgeting interventions, or
          referencing land/tenure status, teams must obtain community consent and verify official boundaries with the{" "}
          <strong>Greater Chennai Corporation (GCC)</strong> and <strong>Tamil Nadu Urban Habitat Development Board (TNUHDB)</strong>.
        </div>
      </section>

      <style jsx>{`
        .fk-selector-row {
          display: flex;
          flex-wrap: wrap;
          align-items: flex-end;
          justify-content: space-between;
          gap: 12px;
        }
        .fk-templates-grid {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 14px;
        }
        .fk-charter-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 12px;
        }
        .fk-link-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          padding: 9px 11px;
          border-radius: 11px;
          border: 1px solid var(--border);
          background: var(--shell-bg);
          color: var(--ink);
          text-decoration: none;
          transition: background 0.14s ease, border-color 0.14s ease;
        }
        .fk-link-row:hover {
          background: var(--tile-bg);
          border-color: var(--border-strong);
        }
        .fk-link-row span {
          display: flex;
          flex-direction: column;
          min-width: 0;
        }
        .fk-link-row b {
          font-size: 12.2px;
          font-weight: 700;
        }
        .fk-link-row small {
          font-size: 10.8px;
          color: var(--muted);
        }

        /* Printable Field Papers survey sheet styles */
        .fk-sheet-header {
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          gap: 12px;
          padding-bottom: 10px;
          border-bottom: 2px solid #0f172a;
          margin-bottom: 10px;
        }
        .fk-eyebrow {
          font-size: 10px;
          font-weight: 800;
          letter-spacing: 0.08em;
          color: #475569;
          margin-bottom: 2px;
        }
        .fk-blank-badge {
          border: 1.5px solid #0f172a;
          border-radius: 8px;
          padding: 5px 10px;
          text-align: center;
          font-size: 10.5px;
          font-weight: 800;
          letter-spacing: 0.04em;
          color: #0f172a;
          flex-shrink: 0;
          display: flex;
          flex-direction: column;
        }
        .fk-blank-badge span {
          font-size: 9px;
          font-weight: 600;
          color: #475569;
          letter-spacing: 0.02em;
        }
        .fk-id-grid {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          border: 1px solid #94a3b8;
          border-radius: 10px;
          overflow: hidden;
          margin-bottom: 10px;
        }
        .fk-id-cell {
          padding: 6px 9px;
          border-right: 1px solid #cbd5e1;
          border-bottom: 1px solid #cbd5e1;
          display: flex;
          flex-direction: column;
          gap: 2px;
          background: #f8fafc;
        }
        .fk-id-wide {
          grid-column: span 2;
        }
        .fk-k {
          font-size: 9px;
          font-weight: 800;
          text-transform: uppercase;
          letter-spacing: 0.05em;
          color: #64748b;
        }
        .fk-v {
          font-size: 12px;
          font-weight: 700;
          color: #0f172a;
          min-height: 17px;
          display: flex;
          align-items: flex-end;
        }
        .fk-mono {
          font-family: ui-monospace, Consolas, monospace;
          font-size: 11px;
        }
        .fk-consent-box {
          border: 1.5px solid #c2410c;
          background: #fff7ed;
          border-radius: 10px;
          padding: 10px 12px;
          margin-bottom: 10px;
        }
        .fk-block {
          border: 1px solid #cbd5e1;
          border-radius: 10px;
          padding: 9px 12px;
          margin-bottom: 9px;
          background: #fff;
        }
        .fk-toilet-verify {
          border-color: #0f766e;
          background: #f0fdfa;
        }
        .fk-two-col {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 9px;
        }
        .fk-section-title {
          display: flex;
          align-items: center;
          gap: 6px;
          font-size: 11.5px;
          font-weight: 800;
          text-transform: uppercase;
          letter-spacing: 0.04em;
          color: #0f172a;
          margin-bottom: 7px;
        }
        .fk-check-grid {
          display: grid;
          gap: 5px 10px;
        }
        .fk-cols-2 {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
        .fk-cols-3 {
          grid-template-columns: repeat(3, minmax(0, 1fr));
        }
        .fk-cols-4 {
          grid-template-columns: repeat(4, minmax(0, 1fr));
        }
        .fk-check {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          font-size: 11.3px;
          color: #1e293b;
          line-height: 1.25;
        }
        .fk-stop {
          color: #991b1b;
        }
        .fk-box {
          width: 12px;
          height: 12px;
          border: 1.5px solid #334155;
          border-radius: 2px;
          background: #fff;
          flex-shrink: 0;
          display: inline-block;
        }
        .fk-field-row {
          display: flex;
          flex-wrap: wrap;
          gap: 8px 16px;
          align-items: center;
        }
        .fk-field {
          display: inline-flex;
          align-items: baseline;
          gap: 6px;
          font-size: 11.3px;
          font-weight: 600;
          color: #334155;
          flex: 1 1 auto;
          min-width: 130px;
        }
        .fk-inline-checks {
          display: inline-flex;
          flex-wrap: wrap;
          gap: 10px;
          margin-left: 4px;
        }
        .fk-line {
          display: inline-block;
          border-bottom: 1px solid #64748b;
          height: 14px;
          width: 100%;
        }
        .fk-flex {
          flex: 1 1 80px;
          min-width: 70px;
        }
        .fk-sm {
          width: 58px;
          flex: 0 0 58px;
        }
        .fk-md {
          width: 104px;
          flex: 0 0 104px;
        }
        .fk-blank-slot {
          font-family: ui-monospace, Consolas, monospace;
          font-size: 10.8px;
          color: #1e293b;
          white-space: nowrap;
        }
        .fk-table-mini :global(.r-row) {
          padding: 4px 0;
          font-size: 11.3px;
          border-bottom-color: #99d6cb;
        }
        .fk-priority-lines {
          display: grid;
          grid-template-columns: 1fr;
          gap: 5px;
        }
        .fk-priority-lines div {
          display: flex;
          align-items: baseline;
          gap: 6px;
          font-size: 11.5px;
          font-weight: 700;
          color: #334155;
        }
        .fk-sketch-grid {
          position: relative;
          height: 150px;
          border: 1.5px solid #475569;
          border-radius: 6px;
          background-color: #ffffff;
          background-image: radial-gradient(#cbd5e1 1px, transparent 1px);
          background-size: 16px 16px;
          margin-bottom: 8px;
        }
        .fk-north {
          position: absolute;
          top: 8px;
          right: 10px;
          font-size: 11px;
          font-weight: 800;
          color: #0f172a;
          background: rgba(255, 255, 255, 0.92);
          border: 1px solid #94a3b8;
          border-radius: 6px;
          padding: 2px 7px;
        }
        .fk-wp-table {
          width: 100%;
          border-collapse: collapse;
          font-size: 10.6px;
        }
        .fk-wp-table th,
        .fk-wp-table td {
          border: 1px solid #94a3b8;
          padding: 4px 6px;
          text-align: left;
        }
        .fk-wp-table th {
          background: #f1f5f9;
          font-weight: 700;
          color: #334155;
          font-size: 9.8px;
          text-transform: uppercase;
        }
        .fk-wp-table td {
          height: 24px;
          color: #1e293b;
        }
        .fk-sheet-footer {
          display: flex;
          justify-content: space-between;
          gap: 12px;
          flex-wrap: wrap;
          font-size: 10px;
          color: #475569;
          padding-top: 6px;
          border-top: 1px solid #cbd5e1;
        }

        @media (max-width: 1120px) {
          .fk-templates-grid {
            grid-template-columns: 1fr;
          }
          .fk-charter-grid {
            grid-template-columns: 1fr;
          }
        }
        @media (max-width: 820px) {
          .fk-two-col,
          .fk-cols-3,
          .fk-cols-4,
          .fk-id-grid {
            grid-template-columns: 1fr;
          }
          .fk-id-wide {
            grid-column: span 1;
          }
        }
      `}</style>

      <style jsx global>{`
        @media print {
          @page {
            size: A4 portrait;
            margin: 10mm;
          }
          .fk-root {
            padding: 0 !important;
            gap: 0 !important;
          }
          .fk-print-sheet {
            border: none !important;
            box-shadow: none !important;
            padding: 0 !important;
            border-radius: 0 !important;
            background: #fff !important;
          }
          .fk-consent-box,
          .fk-toilet-verify {
            background: #fff !important;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
          .fk-consent-box {
            border: 2px solid #000 !important;
          }
          .fk-block,
          .fk-two-col,
          .fk-id-grid,
          .fk-page-break-avoid {
            break-inside: avoid;
            page-break-inside: avoid;
          }
          .fk-sketch-grid {
            height: 165px !important;
            background-image: radial-gradient(#94a3b8 0.9px, transparent 0.9px) !important;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
          .fk-screen-icon {
            display: none !important;
          }
        }
      `}</style>
    </div>
  );
}
