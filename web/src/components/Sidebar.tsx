"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Compass, Download, FileText, Home, Layers, Play, Printer } from "lucide-react";

export default function Sidebar() {
  const pathname = usePathname();

  const exportCsv = async () => {
    const res = await fetch("/api/patches");
    const data = await res.json();
    const cols = [
      "patch_id", "nearest_locality", "priority_score", "priority_tier",
      "area_ha", "area_sq_km", "mean_isli", "mean_ndvi", "mean_ndbi",
      "elevation_m", "flood_risk_level", "landuse_check", "persistence_pct",
      "pct_within_100m_water", "min_dist_water_m", "centroid_lat", "centroid_lon",
    ];
    const rows = [cols.join(",")];
    for (const f of data.features || []) {
      rows.push(cols.map((c) => `"${String(f.properties[c] ?? "").replace(/"/g, '""')}"`).join(","));
    }
    const blob = new Blob([rows.join("\n")], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "chennai_informal_neighbourhoods_v3.csv";
    a.click();
  };

  return (
    <aside className="sidebar">
      <Link href="/" className="brand-mark" title="Chennai Urban Atlas">
        <svg width="26" height="26" viewBox="0 0 28 28" fill="none" aria-hidden="true">
          <circle cx="9.2" cy="9.2" r="4.1" fill="#111315" />
          <circle cx="18.8" cy="9.2" r="4.1" fill="#111315" />
          <circle cx="9.2" cy="18.8" r="4.1" fill="#111315" />
          <circle cx="18.8" cy="18.8" r="4.1" fill="#111315" />
          <circle cx="14" cy="14" r="2.6" fill="#eea923" />
        </svg>
      </Link>

      <nav className="nav-stack" aria-label="Primary Views">
        <Link href="/" className={`icon-btn ${pathname === "/" ? "active" : ""}`} data-tip="Map Dashboard" aria-label="Map Dashboard">
          <Home size={18} />
        </Link>
        <Link href="/analytics" className={`icon-btn ${pathname === "/analytics" ? "active" : ""}`} data-tip="Analytics & Maps" aria-label="Analytics and Maps">
          <Compass size={18} />
        </Link>
        <Link href="/patches" className={`icon-btn ${pathname === "/patches" ? "active" : ""}`} data-tip="All 35 Patches" aria-label="All 35 Patches">
          <FileText size={18} />
        </Link>
        <Link href="/method" className={`icon-btn ${pathname === "/method" ? "active" : ""}`} data-tip="Method & Downloads" aria-label="Method and Downloads">
          <Layers size={18} />
        </Link>
      </nav>

      <div className="nav-stack">
        <Link href="/?tour=1" className="icon-btn" data-tip="6-Stop Guided Tour" aria-label="Guided Tour">
          <Play size={18} />
        </Link>
        <button className="icon-btn" onClick={exportCsv} data-tip="Export CSV" aria-label="Export CSV">
          <Download size={18} />
        </button>
        <button className="icon-btn" onClick={() => window.print()} data-tip="Print / PDF" aria-label="Print">
          <Printer size={18} />
        </button>
        <Link href="/" className="icon-btn dark-badge" data-tip="Chennai AOI" aria-label="Reset AOI">
          CH
        </Link>
      </div>
    </aside>
  );
}
