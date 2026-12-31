import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";

export type FieldLabel = "" | "informal" | "not_informal" | "unsure";

export interface FieldPoint {
  point: number;
  lat: number;
  lon: number;
  map_link: string;
  label: FieldLabel;
  labelled_by: string;
  notes: string;
}

const VALID_LABELS = new Set<string>(["", "informal", "not_informal", "unsure"]);

function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n") {
      row.push(cell);
      if (row.some((v) => v.length > 0)) rows.push(row);
      row = [];
      cell = "";
    } else if (ch !== "\r") {
      cell += ch;
    }
  }

  row.push(cell);
  if (row.some((v) => v.length > 0)) rows.push(row);
  return rows;
}

function normalizeLabel(raw: string): FieldLabel {
  const v = raw.trim().toLowerCase();
  return VALID_LABELS.has(v) ? (v as FieldLabel) : "";
}

function resolveFieldPointsCsv(): { path: string; source: "ground_truth" | "public_outputs" } | null {
  const webRoot = process.cwd();
  const repoRoot = path.resolve(webRoot, "..");
  const primary = path.join(repoRoot, "data", "ground_truth", "field_points.csv");
  if (fs.existsSync(primary)) return { path: primary, source: "ground_truth" };
  const fallback = path.join(webRoot, "public", "outputs", "field_points.csv");
  if (fs.existsSync(fallback)) return { path: fallback, source: "public_outputs" };
  return null;
}

export async function GET() {
  const located = resolveFieldPointsCsv();
  if (!located) {
    return NextResponse.json({ error: "field_points.csv not found" }, { status: 404 });
  }

  const raw = fs.readFileSync(/*turbopackIgnore: true*/ located.path, "utf8").replace(/^\uFEFF/, "");
  const rows = parseCsvRows(raw);
  if (rows.length < 2) {
    return NextResponse.json({ points: [], total: 0, source: located.source });
  }

  const header = rows[0].map((h) => h.trim().toLowerCase());
  const idx = (name: string) => header.indexOf(name);
  const iPoint = idx("point");
  const iLat = idx("lat");
  const iLon = idx("lon");
  const iLink = idx("map_link");
  const iLabel = idx("label");
  const iBy = idx("labelled_by");
  const iNotes = idx("notes");

  if (iPoint === -1 || iLat === -1 || iLon === -1) {
    return NextResponse.json({ error: "Invalid field_points.csv schema" }, { status: 500 });
  }

  // Strictly blinded payload: never include model predictions, ISLI, or patch IDs.
  const points: FieldPoint[] = [];
  for (let r = 1; r < rows.length; r++) {
    const cols = rows[r];
    const point = Number.parseInt(cols[iPoint] ?? "", 10);
    const lat = Number.parseFloat(cols[iLat] ?? "");
    const lon = Number.parseFloat(cols[iLon] ?? "");
    if (!Number.isFinite(point) || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;

    const mapLinkRaw = iLink >= 0 ? (cols[iLink] ?? "").trim() : "";
    const map_link = mapLinkRaw || `https://www.google.com/maps?q=${lat.toFixed(6)},${lon.toFixed(6)}&t=k&z=19`;

    points.push({
      point,
      lat,
      lon,
      map_link,
      label: iLabel >= 0 ? normalizeLabel(cols[iLabel] ?? "") : "",
      labelled_by: iBy >= 0 ? (cols[iBy] ?? "").trim() : "",
      notes: iNotes >= 0 ? (cols[iNotes] ?? "").trim() : "",
    });
  }

  points.sort((a, b) => a.point - b.point);

  return NextResponse.json(
    { points, total: points.length, source: located.source },
    { headers: { "Cache-Control": "no-store" } }
  );
}
