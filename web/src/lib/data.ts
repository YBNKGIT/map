import fs from "node:fs";
import path from "node:path";
import type { NextRequest } from "next/server";
import type { AmenityFeature, FieldNote, GroundTruth, OfficialSlumFeature, PatchFeature } from "./types";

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

// --- Cached read-only geospatial assets ---
let patchesCache: { type: "FeatureCollection"; features: PatchFeature[] } | null = null;
let patchIdsCache: Set<string> | null = null;
let amenitiesCache: { type: "FeatureCollection"; features: AmenityFeature[] } | null = null;
let corridorsCache: {
  bounds: [[number, number], [number, number]];
  aoiBbox: [[number, number], [number, number]];
  waterways: unknown;
  railways: unknown;
} | null = null;
let metricsCache: { metrics: any; enrichment: any; v3: any } | null = null;

export function getPatchesCollection(): { type: "FeatureCollection"; features: PatchFeature[] } {
  if (!patchesCache) {
    const loaded = readJsonFile<{ type: "FeatureCollection"; features: PatchFeature[] }>(
      resolveAsset("outputs", "informal_neighbourhoods_v3.geojson")
    );
    const match = getGroundTruth()?.patch_match_pct ?? {};
    for (const f of loaded.features) f.properties.official_match_pct = match[f.properties.patch_id];
    patchesCache = loaded;
    patchIdsCache = new Set(loaded.features.map((f) => f.properties.patch_id.toUpperCase()));
  }
  return patchesCache;
}

export function isValidPatchId(id: string): boolean {
  if (!patchIdsCache) getPatchesCollection();
  return patchIdsCache!.has(id.trim().toUpperCase());
}

export function getAmenitiesCollection(): { type: "FeatureCollection"; features: AmenityFeature[] } {
  if (!amenitiesCache) {
    amenitiesCache = readJsonFile<{ type: "FeatureCollection"; features: AmenityFeature[] }>(
      resolveAsset("outputs", "civic_amenities.geojson")
    );
  }
  return amenitiesCache;
}

export function getCorridors() {
  if (!corridorsCache) {
    corridorsCache = readJsonFile(path.join(WEB_ROOT, "data", "corridors.json"));
  }
  return corridorsCache;
}

export function getAllMetrics() {
  if (!metricsCache) {
    metricsCache = {
      metrics: readJsonFile<any>(resolveAsset("outputs", "metrics.json")),
      enrichment: readJsonFile<any>(resolveAsset("outputs", "enrichment_metrics.json")),
      v3: readJsonFile<any>(resolveAsset("outputs", "v3_metrics.json")),
    };
  }
  return metricsCache;
}

/** Official slum areas in the study area, written by 08_validate_ground_truth.py. */
export function getOfficialSlums(): { type: "FeatureCollection"; features: OfficialSlumFeature[] } {
  const file = resolveAsset("outputs", "official_slums.geojson");
  return fs.existsSync(file) ? readJsonFile(file) : { type: "FeatureCollection", features: [] };
}

/** Result of 08_validate_ground_truth.py, or null while no independent check has been run. */
export function getGroundTruth(): GroundTruth | null {
  const file = resolveAsset("outputs", "ground_truth_validation.json");
  return fs.existsSync(file) ? readJsonFile<GroundTruth>(file) : null;
}

export function getAIProvider(): "gemini" | "openai" | "groq" | "offline" {
  if ((process.env.GEMINI_API_KEY || "").trim()) return "gemini";
  if ((process.env.OPENAI_API_KEY || "").trim()) return "openai";
  if ((process.env.GROQ_API_KEY || "").trim()) return "groq";
  return "offline";
}

// --- Security helpers for mutation / AI API routes ---
export async function parseJsonObject(req: NextRequest): Promise<Record<string, unknown> | null> {
  try {
    const raw = await req.json();
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    return raw as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function isAllowedMutationOrigin(req: NextRequest): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return true; // same-origin / CLI curl with no Origin header
  try {
    const originHost = new URL(origin).host;
    const reqHost = req.headers.get("host") || req.nextUrl.host;
    return originHost === reqHost;
  } catch {
    return false;
  }
}

export function hasJsonContentType(req: NextRequest): boolean {
  const ct = (req.headers.get("content-type") || "").toLowerCase();
  return ct.includes("application/json");
}

const rateBuckets = new Map<string, number[]>();
export function checkRateLimit(bucketKey: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  const prev = rateBuckets.get(bucketKey) || [];
  const fresh = prev.filter((ts) => now - ts < windowMs);
  if (fresh.length >= maxRequests) {
    rateBuckets.set(bucketKey, fresh);
    return false;
  }
  fresh.push(now);
  rateBuckets.set(bucketKey, fresh);
  return true;
}

export function getClientKey(req: NextRequest, scope: string): string {
  const ip =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip") ||
    "local";
  return `${scope}:${ip}`;
}

// --- Atomic local JSON persistence (NOTE: swap to Redis/Postgres for serverless prod) ---
// ATLAS_DATA_DIR lets the tests write somewhere other than the real saved notes.
const USER_DATA_DIR = process.env.ATLAS_DATA_DIR || path.join(WEB_ROOT, "data");
const BOOKMARKS_FILE = path.join(USER_DATA_DIR, "bookmarks.json");
const NOTES_FILE = path.join(USER_DATA_DIR, "notes.json");

function writeJsonAtomic(filePath: string, data: unknown) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = path.join(dir, `.${path.basename(filePath)}.${process.pid}.${Date.now()}.tmp`);
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), "utf8");
  fs.renameSync(tmpPath, filePath);
}

export function readBookmarks(): string[] {
  if (!fs.existsSync(BOOKMARKS_FILE)) return [];
  const data = JSON.parse(fs.readFileSync(BOOKMARKS_FILE, "utf8"));
  if (!Array.isArray(data)) throw new Error("bookmarks.json is corrupted (expected array)");
  return data.filter((x): x is string => typeof x === "string" && x.trim().length > 0);
}

export function writeBookmarks(ids: string[]): string[] {
  const unique = [...new Set(ids.map((x) => x.trim().toUpperCase()).filter(Boolean))];
  writeJsonAtomic(BOOKMARKS_FILE, unique);
  return unique;
}

export function readAllNotes(): Record<string, FieldNote[]> {
  if (!fs.existsSync(NOTES_FILE)) return {};
  const data = JSON.parse(fs.readFileSync(NOTES_FILE, "utf8"));
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("notes.json is corrupted (expected object)");
  }
  return data as Record<string, FieldNote[]>;
}

export function writeAllNotes(notes: Record<string, FieldNote[]>) {
  writeJsonAtomic(NOTES_FILE, notes);
}

export function buildPatchDataContext(): string {
  const { features } = getPatchesCollection();
  const slim = features
    .map((f) => {
      const p = f.properties;
      return `${p.patch_id} (${p.nearest_locality}): tier=${p.priority_tier}, score=${p.priority_score}, area=${p.area_ha}ha, elev=${p.elevation_m}m, flood=${p.flood_risk_level}, water100m=${p.pct_within_100m_water}%, persist=${p.persistence_pct}%, trend=${p.growth_trend}, landuse=${p.landuse_check}, missing=${(p.missing_services_500m || []).join("/") || "none"}`;
    })
    .join("\n");
  const slums = getOfficialSlums().features.map((f) => f.properties);
  const official = slums
    .map((s) => {
      const near = s.nearest_service_m;
      const services = near ? Object.entries(near).map(([k, d]) => `${k} ${d ?? "?"} m`).join(", ") : "services not surveyed";
      return `${s.slum_id} ${s.name}: ${s.area_ha} ha, water ${s.dist_water_m} m, ${services}`;
    })
    .join("\n");
  const noToilet = slums
    .filter((s) => s.missing_services_500m?.includes("toilet"))
    .sort((a, b) => a.dist_water_m - b.dist_water_m)
    .map((s) => `${s.name} (water ${s.dist_water_m} m, toilet ${s.nearest_service_m?.toilet ?? "?"} m)`)
    .join("; ");
  return `You are a concise, plain-English assistant for the Chennai Urban Atlas dashboard (Central Chennai, 16.16 km², 35 patches). INF patches are dense built-up areas found by a model. They are NOT confirmed informal settlements: only INF-34 and INF-28 mostly overlap an official slum. OFF areas are from an undated official slum list; use these for questions about slums. Answer strictly from this project data:\n${slim}\n\nOfficial slum areas, with distance to the nearest water and mapped service. A service farther than 500 m counts as missing nearby:\n${official}\n\nOfficial slums with NO mapped toilet within 500 m, closest to water first: ${noToilet}`;
}

export function offlineChatAnswer(q: string): string {
  const s = q.toLowerCase();
  const { features } = getPatchesCollection();
  const { v3 } = getAllMetrics();
  const trend = v3.trend_summary || {};

  if (s.includes("slum") || s.includes("official") || s.includes("informal")) {
    const slums = getOfficialSlums().features.map((f) => f.properties);
    if (slums.length) {
      const checked = slums.filter((x) => x.missing_services_500m);
      const noToilet = checked.filter((x) => x.missing_services_500m!.includes("toilet"));
      return (
        `Official slum areas in the study area: ${slums.length}. Largest:\n` +
        slums.slice(0, 3).map((x, i) => `${i + 1}. ${x.name}: ${x.area_ha} ha, ${x.dist_water_m} m from water`).join("\n") +
        `\n\n${slums.filter((x) => x.dist_water_m <= 100).length} of ${slums.length} are within 100 m of water. ${noToilet.length} of ${checked.length} have no mapped public toilet within 500 m.\n\nThe official list is undated. The INF patches are dense built-up areas, not confirmed settlements.`
      );
    }
  }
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
    return `Missing mapped OSM services within 500m (out of ${features.length} patches):\n• Public Toilets: ${g.toilet ?? 0} patches\n• Hospitals / Clinics: ${g.hospital ?? 0} patches\n• Schools: ${g.school ?? 0} patches\n• Transit Stops: ${g.transit ?? 0} patches\n\nNote: "Missing" means not mapped on OpenStreetMap within 500m — verify physically in the field.`;
  }
  if (s.includes("commercial") || s.includes("market") || s.includes("false")) {
    const flagged = features.filter((f) => (f.properties.landuse_check || "").includes("Commercial"));
    const verify = features.filter((f) => (f.properties.landuse_check || "").includes("Verify"));
    const parts: string[] = [];
    if (flagged.length) {
      parts.push(
        `Mixed / Commercial Edge (${flagged.length} patches):\n` +
          flagged
            .map(
              (f) =>
                `• ${f.properties.patch_id} (${f.properties.nearest_locality}) — ${f.properties.commercial_features_250m} markers`
            )
            .join("\n")
      );
    }
    if (verify.length) {
      parts.push(`Verify — Nearby Retail/Market (${verify.length} patches): ${verify.map((f) => f.properties.patch_id).join(", ")}`);
    }
    return parts.join("\n\n") || "No patches strongly flagged as commercial.";
  }
  if (s.includes("densif") || s.includes("grow") || s.includes("trend") || s.includes("year")) {
    const growing = features.filter((f) => f.properties.growth_trend === "Densifying");
    return (
      `Densifying patches (2025 → 2026, ${growing.length} of ${features.length}):\n` +
      growing.map((f) => `• ${f.properties.patch_id} (${f.properties.nearest_locality})`).join("\n") +
      `\n\nSummary: ${trend.densifying_patches ?? growing.length} densifying, ${trend.stable_patches ?? features.length - growing.length} stable. Overall 1-year persistence: ${trend.persistence_pct ?? 88.6}%.`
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
    "Top 3 dense built-up areas by priority score:\n" +
    top3
      .map((f, i) => `${i + 1}. ${f.properties.patch_id} (${f.properties.nearest_locality}) — Score ${f.properties.priority_score}, ${f.properties.area_ha} ha`)
      .join("\n") +
    "\n\nTip: Ask about flood risk, missing toilets, commercial checks, lowest elevation, or growing areas."
  );
}
