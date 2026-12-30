import { NextRequest, NextResponse } from "next/server";
import { getAmenitiesCollection } from "@/lib/data";

export async function GET(req: NextRequest) {
  const category = (req.nextUrl.searchParams.get("category") || "all").trim().toLowerCase();
  const fc = getAmenitiesCollection();
  const features =
    category === "all"
      ? fc.features
      : fc.features.filter((f) => f.properties.category.toLowerCase() === category);
  return NextResponse.json(
    { type: "FeatureCollection", total: fc.features.length, count: features.length, features },
    { headers: { "Cache-Control": "public, max-age=300" } }
  );
}
