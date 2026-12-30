import fs from "node:fs";
import path from "node:path";
import type { AmenityFeature, FieldNote, PatchFeature } from "./types";

const WEB_ROOT = process.cwd();
const REPO_ROOT = path.resolve(WEB_ROOT, "..");

function resolveAsset(...segments: string[]): string {
  const inWebPublic = path.join(WEB_ROOT, "public", ...segments);
  if (fs.existsSync(inWebPublic)) return inWebPublic;
  return path.join(REPO_ROOT, ...segments);
}

function readJsonFile<T>(filePath: string): T {
  return JSON.parse(fs.readFileSync(filePath, "utf8")) as T;
}

export function getPatchesCollection(): { type: "FeatureCollection"; features: PatchFeature[] } {
  return readJsonFile(resolveAsset("outputs", "informal_neighbourhoods_v3.geojson"));
}

export function getAmenitiesCollection(): { type: "FeatureCollection"; features: AmenityFeature[] } {
  return readJsonFile(resolveAsset("outputs", "civic_amenities.geojson"));
}

export function getCorridors(): {
  bounds: [[number, number], [number, number]];
  aoiBbox: [[number, number], [number, number]];
  waterways: any;
  railways: any;
} {
  return readJsonFile(path.join(WEB_ROOT, "data", "corridors.json"));
}

export function getAllMetrics() {
  return {
    metrics: readJsonFile<any>(resolveAsset("outputs", "metrics.json")),
    enrichment: readJsonFile<any>(resolveAsset("outputs", "enrichment_metrics.json")),
    v3: readJsonFile<any>(resolveAsset("outputs", "v3_metrics.json")),
  };
}

export function getAIProvider(): "gemini" | "openai" | "offline" {
  if ((process.env.GEMINI_API_KEY || "").trim()) return "gemini";
  if ((process.env.OPENAI_API_KEY || "").trim()) return "openai";
  return "offline";
}

// --- Server-side JSON persistence (bookmarks & field notes) ---
const BOOKMARKS_FILE = path.join(WEB_ROOT, "data", "bookmarks.json");
const NOTES_FILE = path.join(WEB_ROOT, "data", "notes.json");

export function readBookmarks(): string[] {
  try {
    if (!fs.existsSync(BOOKMARKS_FILE)) return [];
    const data = JSON.parse(fs.readFileSync(BOOKMARKS_FILE, "utf8"));
    return Array.isArray(data) ? data.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export function writeBookmarks(ids: string[]): string[] {
  const unique = [...new Set(ids.filter((x) => typeof x === "string" && x.trim().length > 0))];
  fs.mkdirSync(path.dirname(BOOKMARKS_FILE), { recursive: true });
  fs.writeFileSync(BOOKMARKS_FILE, JSON.stringify(unique, null, 2), "utf8");
  return unique;
}

export function readAllNotes(): Record<string, FieldNote[]> {
  try {
    if (!fs.existsSync(NOTES_FILE)) return {};
    const data = JSON.parse(fs.readFileSync(NOTES_FILE, "utf8"));
    return data && typeof data === "object" ? data : {};
  } catch {
    return {};
  }
}

export function writeAllNotes(notes: Record<string, FieldNote[]>) {
  fs.mkdirSync(path.dirname(NOTES_FILE), { recursive: true });
  fs.writeFileSync(NOTES_FILE, JSON.stringify(notes, null, 2), "utf8");
}

export function buildPatchDataContext(): string {
  const { features } = getPatchesCollection();
  const slim = features
    .map((f) => {
      const p = f.properties;
      return `${p.patch_id} (${p.nearest_locality}): tier=${p.priority_tier}, score=${p.priority_score}, area=${p.area_ha}ha, elev=${p.elevation_m}m, flood=${p.flood_risk_level}, water100m=${p.pct_within_100m_water}%, persist=${p.persistence_pct}%, trend=${p.growth_trend}, landuse=${p.landuse_check}, missing=${(p.missing_services_500m || []).join("/") || "none"}`;
    })
    .join("\n");
  return `You are a concise, plain-English assistant for the Chennai Urban Atlas dashboard (Central Chennai, 16.16 km², 35 patches). Answer strictly from this verified project data:\n${slim}`;
}

export function offlineChatAnswer(q: string): string {
  const s = q.toLowerCase();
  const { features } = getPatchesCollection();
  const { v3 } = getAllMetrics();

  if (s.includes("flood") || s.includes("water") || s.includes("river")) {
    const top = [...features]
      .sort((a, b) => b.properties.pct_within_100m_water - a.properties.pct_within_100m_water)
      .slice(0, 3);
    return (
      "Top 3 areas closest to waterways (highest flood risk):\n" +
      top
        .map(
          (f, i) =>
            `${i + 1}. ${f.properties.patch_id} — ${f.properties.nearest_locality}: ${f.properties.pct_within_100m_water}% within 100m, elevation ${f.properties.elevation_m}m`
        )
        .join("\n")
    );
  }
  if (s.includes("toilet") || s.includes("sanitation") || s.includes("missing") || s.includes("service")) {
    const g = v3.patches_missing_service_within_500m || {};
    return `Missing services within 500m (out of 35 patches):\n• Public Toilets: ${g.toilet ?? 30} patches missing\n• Hospitals / Clinics: ${g.hospital ?? 6} patches missing\n• Schools: ${g.school ?? 3} patches missing\n• Transit Stops: ${g.transit ?? 3} patches missing`;
  }
  if (s.includes("commercial") || s.includes("market") || s.includes("false")) {
    const flagged = features.filter((f) => (f.properties.landuse_check || "").includes("Commercial"));
    return flagged.length
      ? "Patches flagged as Mixed / Commercial Edge (verify in field):\n" +
          flagged
            .map(
              (f) =>
                `• ${f.properties.patch_id} (${f.properties.nearest_locality}) — ${f.properties.commercial_features_250m} commercial markers nearby`
            )
            .join("\n")
      : "No patches strongly flagged as commercial.";
  }
  if (s.includes("densif") || s.includes("grow") || s.includes("trend") || s.includes("year")) {
    const growing = features.filter((f) => f.properties.growth_trend === "Densifying").slice(0, 5);
    return (
      (growing.length
        ? "Densifying patches (2025 → 2026):\n" +
          growing.map((f) => `• ${f.properties.patch_id} (${f.properties.nearest_locality})`).join("\n")
        : "28 stable, 7 densifying overall.") + "\nOverall 1-year persistence: 88.6%."
    );
  }
  if (s.includes("elev") || s.includes("low")) {
    const low = [...features]
      .sort((a, b) => (a.properties.elevation_m ?? 99) - (b.properties.elevation_m ?? 99))
      .slice(0, 3);
    return (
      "Lowest-elevation neighbourhoods:\n" +
      low.map((f, i) => `${i + 1}. ${f.properties.patch_id} (${f.properties.nearest_locality}): ${f.properties.elevation_m} m`).join("\n")
    );
  }
  const top3 = [...features].sort((a, b) => b.properties.priority_score - a.properties.priority_score).slice(0, 3);
  return (
    "Top 3 Critical Priority Neighbourhoods:\n" +
    top3
      .map((f, i) => `${i + 1}. ${f.properties.patch_id} (${f.properties.nearest_locality}) — Score ${f.properties.priority_score}, ${f.properties.area_ha} ha`)
      .join("\n") +
    "\n\nTip: Ask about flood risk, missing toilets, commercial checks, lowest elevation, or growing areas."
  );
}
