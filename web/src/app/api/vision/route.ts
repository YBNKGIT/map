import { NextRequest, NextResponse } from "next/server";
import {
  checkRateLimit,
  getAIProvider,
  getClientKey,
  getPatchesCollection,
  hasJsonContentType,
  isAllowedMutationOrigin,
  parseJsonObject,
} from "@/lib/data";

export async function POST(req: NextRequest) {
  if (!isAllowedMutationOrigin(req)) {
    return NextResponse.json({ error: "Cross-origin request rejected" }, { status: 403 });
  }
  if (!hasJsonContentType(req)) {
    return NextResponse.json({ error: "Content-Type must be application/json" }, { status: 415 });
  }
  if (!checkRateLimit(getClientKey(req, "vision"), 12, 60_000)) {
    return NextResponse.json({ error: "Rate limit exceeded. Try again shortly." }, { status: 429 });
  }

  const body = await parseJsonObject(req);
  if (!body) {
    return NextResponse.json({ error: "Invalid JSON object body" }, { status: 400 });
  }

  const patchId = String(body.patchId ?? "").trim().toUpperCase();
  if (!patchId) {
    return NextResponse.json({ error: "patchId is required" }, { status: 400 });
  }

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
      : comm >= 3
        ? "Verify (Nearby Market / Retail)"
        : p.mean_isli < 0.68
          ? "Dense Formal / Transitional Built-up"
          : "Informal Residential Neighbourhood";

  const fallbackPayload = (note?: string) =>
    NextResponse.json({
      patchId: p.patch_id,
      provider,
      fallback: true,
      satUrl,
      estimatedClass: fallbackClass,
      isli: p.mean_isli,
      commercialMarkers: comm,
      floodRisk: p.flood_risk_level || "Moderate",
      ...(note ? { note } : {}),
    });

  if (provider === "offline" || !mapboxToken) {
    return fallbackPayload();
  }

  const prompt = `Analyze this high-resolution satellite image of ${p.nearest_locality}, Central Chennai (${p.patch_id}). Classify the central neighbourhood into ONE category: "Informal Residential Neighbourhood", "Dense Commercial / Market", "Planned Apartment / Formal Urban", or "Mixed Residential & Commercial". Describe only what is visible. Do not infer who lives there, tenure, poverty or roof materials you cannot resolve. If the image does not clearly support one category, answer "Unclear". Do not state a confidence percentage. Return concise plain text with: Possible category, 2-3 visual cues observed (roof density, street pattern, greenery, water edge), one observation that argues against that category, and what a field visit should check.`;

  try {
    const imgRes = await fetch(satUrl, { signal: AbortSignal.timeout(10000) });
    if (!imgRes.ok) return fallbackPayload(`Satellite image unavailable (HTTP ${imgRes.status})`);
    const b64 = Buffer.from(await imgRes.arrayBuffer()).toString("base64");

    if (provider === "gemini") {
      const key = (process.env.GEMINI_API_KEY || "").trim();
      const r = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(key)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: AbortSignal.timeout(12000),
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }, { inline_data: { mime_type: "image/jpeg", data: b64 } }] }],
          }),
        }
      );
      if (!r.ok) return fallbackPayload(`Upstream AI unavailable (HTTP ${r.status})`);
      const d = await r.json();
      const analysis = d.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
      if (!analysis) return fallbackPayload("Empty AI response");
      return NextResponse.json({ patchId: p.patch_id, provider, fallback: false, satUrl, analysis });
    }

    if (provider === "openai") {
      const key = (process.env.OPENAI_API_KEY || "").trim();
      const r = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(12000),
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
      if (!r.ok) return fallbackPayload(`Upstream AI unavailable (HTTP ${r.status})`);
      const d = await r.json();
      const analysis = d.choices?.[0]?.message?.content?.trim();
      if (!analysis) return fallbackPayload("Empty AI response");
      return NextResponse.json({ patchId: p.patch_id, provider, fallback: false, satUrl, analysis });
    }

    if (provider === "groq") {
      const key = (process.env.GROQ_API_KEY || "").trim();
      const r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(12000),
        body: JSON.stringify({
          model: "qwen/qwen3.8-27b",
          messages: [
            {
              role: "user",
              content: [
                { type: "text", text: prompt },
                { type: "image_url", image_url: { url: `data:image/jpeg;base64,${b64}` } },
              ],
            },
          ],
          max_completion_tokens: 500,
          temperature: 0,
          reasoning_effort: "none",
        }),
      });
      if (!r.ok) return fallbackPayload(`Upstream AI unavailable (HTTP ${r.status})`);
      const d = await r.json();
      const analysis = d.choices?.[0]?.message?.content?.replace(/\*\*/g, "").trim();
      if (!analysis) return fallbackPayload("Empty AI response");
      return NextResponse.json({ patchId: p.patch_id, provider, fallback: false, satUrl, analysis });
    }
  } catch {
    return fallbackPayload("Live Vision request failed or timed out");
  }

  return fallbackPayload();
}
