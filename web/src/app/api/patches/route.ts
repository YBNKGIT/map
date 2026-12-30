import { NextRequest, NextResponse } from "next/server";
import { getPatchesCollection } from "@/lib/data";

const VALID_SORTS = new Set(["priority", "area", "water", "persist"]);

export async function GET(req: NextRequest) {
  const { searchParams } = req.nextUrl;
  const tierRaw = (searchParams.get("tier") || "ALL").trim().toLowerCase();
  const q = (searchParams.get("q") || "").trim().toLowerCase();
  const sortRaw = (searchParams.get("sort") || "priority").trim().toLowerCase();
  const sort = VALID_SORTS.has(sortRaw) ? sortRaw : "priority";

  const fc = getPatchesCollection();
  const features = fc.features.filter((f) => {
    const p = f.properties;
    const okTier = tierRaw === "all" || p.priority_tier.toLowerCase() === tierRaw;
    const okQ =
      !q ||
      p.patch_id.toLowerCase().includes(q) ||
      p.nearest_locality.toLowerCase().includes(q);
    return okTier && okQ;
  });

  features.sort((a, b) => {
    const pa = a.properties;
    const pb = b.properties;
    if (sort === "area") return pb.area_ha - pa.area_ha;
    if (sort === "water") return pa.min_dist_water_m - pb.min_dist_water_m;
    if (sort === "persist") return pb.persistence_pct - pa.persistence_pct;
    return pb.priority_score - pa.priority_score;
  });

  return NextResponse.json(
    { type: "FeatureCollection", total: fc.features.length, count: features.length, sort, features },
    { headers: { "Cache-Control": "public, max-age=300" } }
  );
}
