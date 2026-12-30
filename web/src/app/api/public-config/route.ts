import { NextResponse } from "next/server";
import { getAIProvider } from "@/lib/data";

export async function GET() {
  const aiProvider = getAIProvider();
  return NextResponse.json({
    mapboxToken: (process.env.NEXT_PUBLIC_MAPBOX_TOKEN || "").trim(),
    maptilerKey: (process.env.NEXT_PUBLIC_MAPTILER_KEY || "").trim(),
    hasAI: aiProvider !== "offline",
    aiProvider,
    hasWeatherKey: Boolean((process.env.OPENWEATHER_KEY || "").trim()),
  });
}
