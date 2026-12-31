"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ClipboardCheck, Compass, Download, FileText, Home, Layers, Play, Printer, Users } from "lucide-react";

export default function Sidebar() {
  const pathname = usePathname();
  const router = useRouter();

  const exportCsv = async () => {
    try {
      const res = await fetch("/api/patches");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const cols = [
        "patch_id", "nearest_locality", "priority_score", "priority_tier",
        "area_ha", "area_sq_km", "mean_isli", "mean_ndvi", "mean_ndbi",
        "elevation_m", "flood_risk_level", "landuse_check", "persistence_pct",
        "pct_within_100m_water", "min_dist_water_m", "official_match_pct", "centroid_lat", "centroid_lon",
      ];
      const rows = [cols.join(",")];
      for (const f of data.features || []) {
        rows.push(cols.map((c) => `"${String(f.properties[c] ?? "").replace(/"/g, '""')}"`).join(","));
      }
      const blob = new Blob([rows.join("\n")], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "chennai_dense_builtup_areas.csv";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      window.alert("Unable to export CSV right now. Please try again.");
    }
  };

  const resetHome = () => {
    router.push(`/?reset=${Date.now()}`);
  };

  return (
    <aside className="sidebar">
      <button type="button" onClick={resetHome} className="brand-mark" style={{ border: "none", background: "transparent" }} title="Chennai Urban Atlas — Reset View" aria-label="Reset map view">
        <svg width="26" height="26" viewBox="0 0 28 28" fill="none" aria-hidden="true">
          <circle cx="9.2" cy="9.2" r="4.1" fill="#111315" />
          <circle cx="18.8" cy="9.2" r="4.1" fill="#111315" />
          <circle cx="9.2" cy="18.8" r="4.1" fill="#111315" />
          <circle cx="18.8" cy="18.8" r="4.1" fill="#111315" />
          <circle cx="14" cy="14" r="2.6" fill="#eea923" />
        </svg>
      </button>

      <nav className="nav-stack" aria-label="Primary Views">
        <Link href="/" className={`icon-btn ${pathname === "/" ? "active" : ""}`} data-tip="Map Dashboard" aria-label="Map Dashboard">
          <Home size={18} />
        </Link>
        <Link href="/analytics" className={`icon-btn ${pathname === "/analytics" ? "active" : ""}`} data-tip="Analytics & Maps" aria-label="Analytics and Maps">
          <Compass size={18} />
        </Link>
        <Link href="/patches" className={`icon-btn ${pathname === "/patches" ? "active" : ""}`} data-tip="All Areas" aria-label="All Areas">
          <FileText size={18} />
        </Link>
        <Link href="/method" className={`icon-btn ${pathname === "/method" ? "active" : ""}`} data-tip="Method & Downloads" aria-label="Method and Downloads">
          <Layers size={18} />
        </Link>
        <Link href="/label" className={`icon-btn ${pathname === "/label" ? "active" : ""}`} data-tip="60-Point Labeller" aria-label="60-Point Labelling Helper">
          <ClipboardCheck size={18} />
        </Link>
        <Link href="/field-kit" className={`icon-btn ${pathname === "/field-kit" ? "active" : ""}`} data-tip="Field Kit" aria-label="Community Field Kit">
          <Users size={18} />
        </Link>
      </nav>

      <div className="nav-stack">
        <button type="button" onClick={() => router.push(`/?tour=${Date.now()}`)} className="icon-btn" data-tip="6-Stop Guided Tour" aria-label="Start 6-Stop Guided Tour">
          <Play size={18} />
        </button>
        <button type="button" className="icon-btn" onClick={exportCsv} data-tip="Export CSV" aria-label="Export CSV">
          <Download size={18} />
        </button>
        <button type="button" className="icon-btn" onClick={() => window.print()} data-tip="Print / PDF" aria-label="Print Report">
          <Printer size={18} />
        </button>
        <button type="button" onClick={resetHome} className="icon-btn dark-badge" data-tip="Reset AOI" aria-label="Reset AOI">
          CH
        </button>
      </div>
    </aside>
  );
}
