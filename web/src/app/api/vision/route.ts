import { NextRequest, NextResponse } from "next/server";
import { getAIProvider, getPatchesCollection } from "@/lib/data";

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const patchId = String(body.patchId || "").trim().toUpperCase();
  const { features } = getPatchesCollection();
  const feat = features.find((f) => f.properties.patch_id.toUpperCase() === patchId);
  if (!feat) {
    return NextResponse.json({ error: `Patch ${patchId} not found` }, { status: 404 });
  }

  const p = feat.properties;
  const provider = getAIProvider();
  const mapboxToken = (process.env.NEXT_PUBLIC_MAPBOX_TOKEN || "").trim();
  const zoom = p.area_ha > 30 ? 15 : p.area_ha > 10 ? 15.8 : 16.5;
  const satUrl = mapboxToken
    ? `https://api.mapbox.com/styles/v1/mapbox/satellite-streets-v12/static/${p.centroid_lon},${p.centroid_lat},${zoom},0/480x360@2x?attribution=false&logo=false&access_token=${encodeURIComponent(mapboxToken)}`
    : "/demo/overlay_truecolor.png";

  const comm = p.commercial_features_250m || 0;
  const fallbackClass =
    comm >= 10
      ? "Mixed Residential & Commercial / Market Edge"
      : p.mean_isli < 0.68
        ? "Dense Formal / Transitional Built-up"
        : "Informal Residential Neighbourhood";
  const fallbackConfidence = comm >= 10 ? 72 : p.mean_isli < 0.68 ? 68 : 78;

  if (provider === "offline" || !mapboxToken) {
    return NextResponse.json({
      patchId: p.patch_id,
      provider,
      fallback: true,
      satUrl,
      estimatedClass: fallbackClass,
      confidencePct: fallbackConfidence,
      isli: p.mean_isli,
      commercialMarkers: comm,
      floodRisk: p.flood_risk_level || "Moderate",
    });
  }

  const prompt = `Analyze this high-resolution satellite image of ${p.nearest_locality}, Central Chennai (${p.patch_id}). Classify the central neighbourhood into ONE category: "Informal Residential Neighbourhood", "Dense Commercial / Market", "Planned Apartment / Formal Urban", or "Mixed Residential & Commercial". Return concise plain text with: Category, Confidence %, 2-3 visual cues observed (roof density, street pattern, greenery, water edge), and whether field verification is recommended.`;

  try {
    const imgRes = await fetch(satUrl);
    if (!imgRes.ok) throw new Error(`Satellite image HTTP ${imgRes.status}`);
    const b64 = Buffer.from(await imgRes.arrayBuffer()).toString("base64");

    if (provider === "gemini") {
      const key = (process.env.GEMINI_API_KEY || "").trim();
      const r = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(key)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  { text: prompt },
                  { inline_data: { mime_type: "image/jpeg", data: b64 } },
                ],
              },
            ],
          }),
        }
      );
      if (!r.ok) throw new Error(`Gemini HTTP ${r.status}`);
      const d = await r.json();
      const analysis = d.candidates?.[0]?.content?.parts?.[0]?.text || "";
      return NextResponse.json({ patchId: p.patch_id, provider, fallback: false, satUrl, analysis });
    }

    if (provider === "openai") {
      const key = (process.env.OPENAI_API_KEY || "").trim();
      const r = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
        body: JSON.stringify({
          model: "gpt-4o-mini",
          messages: [
            {
              role: "user",
              content: [
                { type: "text", text: prompt },
                { type: "image_url", image_url: { url: `data:image/jpeg;base64,${b64}` } },
              ],
            },
          ],
          max_tokens: 260,
        }),
      });
      if (!r.ok) throw new Error(`OpenAI HTTP ${r.status}`);
      const d = await r.json();
      const analysis = d.choices?.[0]?.message?.content || "";
      return NextResponse.json({ patchId: p.patch_id, provider, fallback: false, satUrl, analysis });
    }
  } catch (err) {
    return NextResponse.json({
      patchId: p.patch_id,
      provider,
      fallback: true,
      satUrl,
      estimatedClass: fallbackClass,
      confidencePct: fallbackConfidence,
      isli: p.mean_isli,
      commercialMarkers: comm,
      floodRisk: p.flood_risk_level || "Moderate",
      note: err instanceof Error ? err.message : "Live Vision unavailable",
    });
  }

  return NextResponse.json({
    patchId: p.patch_id,
    provider: "offline",
    fallback: true,
    satUrl,
    estimatedClass: fallbackClass,
    confidencePct: fallbackConfidence,
    isli: p.mean_isli,
    commercialMarkers: comm,
    floodRisk: p.flood_risk_level || "Moderate",
  });
}
