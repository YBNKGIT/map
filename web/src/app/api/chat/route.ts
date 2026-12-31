import { NextRequest, NextResponse } from "next/server";
import {
  buildPatchDataContext,
  checkRateLimit,
  getAIProvider,
  getClientKey,
  hasJsonContentType,
  isAllowedMutationOrigin,
  offlineChatAnswer,
  parseJsonObject,
} from "@/lib/data";

export async function POST(req: NextRequest) {
  if (!isAllowedMutationOrigin(req)) {
    return NextResponse.json({ error: "Cross-origin request rejected" }, { status: 403 });
  }
  if (!hasJsonContentType(req)) {
    return NextResponse.json({ error: "Content-Type must be application/json" }, { status: 415 });
  }
  if (!checkRateLimit(getClientKey(req, "chat"), 20, 60_000)) {
    return NextResponse.json({ error: "Rate limit exceeded. Try again shortly." }, { status: 429 });
  }

  const body = await parseJsonObject(req);
  if (!body) {
    return NextResponse.json({ error: "Invalid JSON object body" }, { status: 400 });
  }
  const question = String(body.question ?? "").trim().slice(0, 500);
  if (!question) {
    return NextResponse.json({ error: "question is required" }, { status: 400 });
  }

  const provider = getAIProvider();
  const systemContext = buildPatchDataContext();

  try {
    if (provider === "gemini") {
      const key = (process.env.GEMINI_API_KEY || "").trim();
      const r = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(key)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: AbortSignal.timeout(10000),
          body: JSON.stringify({
            contents: [{ parts: [{ text: `${systemContext}\n\nUser question: ${question}` }] }],
          }),
        }
      );
      if (!r.ok) {
        return NextResponse.json({
          answer: offlineChatAnswer(question),
          provider,
          fallback: true,
          note: `Upstream AI unavailable (HTTP ${r.status})`,
        });
      }
      const d = await r.json();
      const text = d.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
      if (!text) {
        return NextResponse.json({
          answer: offlineChatAnswer(question),
          provider,
          fallback: true,
          note: "Empty AI response",
        });
      }
      return NextResponse.json({ answer: text, provider: "gemini", fallback: false });
    }

    if (provider === "openai") {
      const key = (process.env.OPENAI_API_KEY || "").trim();
      const r = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(10000),
        body: JSON.stringify({
          model: "gpt-4o-mini",
          messages: [
            { role: "system", content: systemContext },
            { role: "user", content: question },
          ],
          max_tokens: 300,
        }),
      });
      if (!r.ok) {
        return NextResponse.json({
          answer: offlineChatAnswer(question),
          provider,
          fallback: true,
          note: `Upstream AI unavailable (HTTP ${r.status})`,
        });
      }
      const d = await r.json();
      const text = d.choices?.[0]?.message?.content?.trim();
      if (!text) {
        return NextResponse.json({
          answer: offlineChatAnswer(question),
          provider,
          fallback: true,
          note: "Empty AI response",
        });
      }
      return NextResponse.json({ answer: text, provider: "openai", fallback: false });
    }

    if (provider === "groq") {
      const key = (process.env.GROQ_API_KEY || "").trim();
      const r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(10000),
        body: JSON.stringify({
          model: "openai/gpt-oss-120b",
          messages: [
            {
              role: "system",
              content: `${systemContext}\n\nwater100m is the share of the patch lying within 100 m of a waterway, not flooded area. When asked which patches have the highest flood risk, rank by water100m, highest first, and quote it. missing lists services not mapped on OpenStreetMap within 500 m. Reply in under 120 words of plain text: no Markdown, asterisks or tables; use "• " for lists.`,
            },
            { role: "user", content: question },
          ],
          // Reasoning tokens count toward this limit, so leave room for the answer.
          max_completion_tokens: 1024,
          reasoning_effort: "low",
          include_reasoning: false,
        }),
      });
      if (!r.ok) {
        return NextResponse.json({
          answer: offlineChatAnswer(question),
          provider,
          fallback: true,
          note: `Upstream AI unavailable (HTTP ${r.status})`,
        });
      }
      const d = await r.json();
      const text = d.choices?.[0]?.message?.content?.replace(/\*\*/g, "").trim();
      if (!text) {
        return NextResponse.json({
          answer: offlineChatAnswer(question),
          provider,
          fallback: true,
          note: "Empty AI response",
        });
      }
      return NextResponse.json({ answer: text, provider: "groq", fallback: false });
    }
  } catch {
    return NextResponse.json({
      answer: offlineChatAnswer(question),
      provider,
      fallback: true,
      note: "Live AI request failed or timed out",
    });
  }

  return NextResponse.json({
    answer: offlineChatAnswer(question),
    provider: "offline",
    fallback: true,
  });
}
