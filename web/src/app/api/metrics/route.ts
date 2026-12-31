import { NextResponse } from "next/server";
import { getAllMetrics, getGroundTruth } from "@/lib/data";

export async function GET() {
  return NextResponse.json({ ...getAllMetrics(), groundTruth: getGroundTruth() }, {
    headers: { "Cache-Control": "public, max-age=300" },
  });
}
