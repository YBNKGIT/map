import Link from "next/link";

export default function MethodPage() {
  const steps = [
    {
      num: "01",
      title: "Satellite Images",
      desc: "Free dry-season Sentinel-2 satellite imagery (2024–2026) tracks dense built-up growth, vegetation, and water along Central Chennai.",
    },
    {
      num: "02",
      title: "Streets & Buildings",
      desc: "OpenStreetMap building footprints, commercial areas, and road layouts help separate dense markets and grid blocks from irregular neighbourhoods.",
    },
    {
      num: "03",
      title: "Civic & Flood Context",
      desc: "Each area is checked for distance to waterways, elevation, and mapped schools, hospitals, transit stops, and public toilets within 500 m.",
    },
    {
      num: "04",
      title: "Field Verification",
      desc: "Satellite maps alone cannot confirm living conditions. Local reviewers and community teams must verify areas on the ground before any decision.",
    },
  ];

  const downloads = [
    {
      title: "Summary Table (CSV)",
      desc: "Spreadsheet-ready list of all 35 areas with sizes, flood proximity, and service gaps.",
      href: "/outputs/informal_neighbourhoods_enriched.csv",
      label: "Download CSV",
      external: false,
    },
    {
      title: "Mapped Areas (GeoJSON)",
      desc: "Map boundaries of the 35 dense built-up areas for QGIS or other GIS tools.",
      href: "/outputs/informal_neighbourhoods_v3.geojson",
      label: "Download GeoJSON",
      external: false,
    },
    {
      title: "Official Slum List (GeoJSON)",
      desc: "30 official Chennai slum polygons from OpenCity open data for comparison.",
      href: "/outputs/official_slums.geojson",
      label: "Download GeoJSON",
      external: false,
    },
    {
      title: "Full Research Data & Code",
      desc: "Scripts, raw datasets, technical formulas, and methodology logs on GitHub.",
      href: "https://github.com/YBNKGIT/map",
      label: "View on GitHub",
      external: true,
    },
  ];

  return (
    <div className="page-scroll">
      <div className="page-head">
        <div>
          <h1>How It Works &amp; Data</h1>
          <p>Plain-English guide to what Chennai Urban Atlas shows, its limits, and where to download the data.</p>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12 }}>
        {steps.map((s) => (
          <div key={s.num} className="card" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <div style={{ fontSize: 11, fontWeight: 800, color: "var(--amber-deep)", letterSpacing: "0.04em" }}>
              STEP {s.num}
            </div>
            <h2 style={{ margin: 0 }}>{s.title}</h2>
            <p style={{ fontSize: 12.5, lineHeight: 1.55, color: "var(--muted)", margin: 0 }}>{s.desc}</p>
          </div>
        ))}
      </div>

      <div className="callout-note">
        <strong>Responsible Use &amp; Key Limits:</strong>
        <ul style={{ margin: "6px 0 0 18px", padding: 0, lineHeight: 1.65 }}>
          <li>This map highlights <strong>dense built-up areas</strong> — it is a screening guide, <strong>not</strong> an official or legal list of informal settlements.</li>
          <li>Standard 10 m satellite pixels blend narrow lanes, dense markets, and residential rooftops together.</li>
          <li>&ldquo;Missing within 500 m&rdquo; means a facility is <strong>not mapped on OpenStreetMap</strong>, not proof that none exists on the ground.</li>
          <li>Always verify conditions locally with official <strong>GCC / TNUHDB</strong> records and community consent before acting.</li>
        </ul>
      </div>

      <div className="card" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12 }}>
        <div>
          <h2 style={{ margin: 0 }}>Help Verify This Map</h2>
          <p style={{ fontSize: 12.5, color: "var(--muted)", margin: "4px 0 0" }}>
            Check 60 blinded satellite locations or print a consent-based community survey sheet.
          </p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <Link href="/label" className="dl-btn" style={{ marginTop: 0 }}>60-Point Label Tool</Link>
          <Link href="/field-kit" className="dl-btn" style={{ marginTop: 0, background: "#f1f5f9", color: "#111315" }}>Community Field Kit</Link>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12 }}>
        {downloads.map((d) => (
          <div key={d.href} className="card" style={{ display: "flex", flexDirection: "column" }}>
            <h3 style={{ fontSize: 13.5, fontWeight: 700, margin: 0 }}>{d.title}</h3>
            <p style={{ fontSize: 12, color: "var(--muted)", margin: "6px 0 12px", lineHeight: 1.5 }}>{d.desc}</p>
            <a
              className="dl-btn"
              href={d.href}
              {...(d.external ? { target: "_blank", rel: "noopener noreferrer" } : { download: true })}
              style={{ marginTop: "auto", alignSelf: "flex-start" }}
            >
              {d.label}
            </a>
          </div>
        ))}
      </div>
    </div>
  );
}
