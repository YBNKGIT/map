import { NextRequest, NextResponse } from "next/server";
import { buildPatchDataContext, getAIProvider, offlineChatAnswer } from "@/lib/data";

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const question = String(body.question || "").trim();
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
          body: JSON.stringify({
            contents: [{ parts: [{ text: `${systemContext}\n\nUser question: ${question}` }] }],
          }),
        }
      );
      if (!r.ok) throw new Error(`Gemini HTTP ${r.status}`);
      const d = await r.json();
      const answer = d.candidates?.[0]?.content?.parts?.[0]?.text || offlineChatAnswer(question);
      return NextResponse.json({ answer, provider: "gemini", fallback: false });
    }

    if (provider === "openai") {
      const key = (process.env.OPENAI_API_KEY || "").trim();
      const r = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${key}`,
        },
        body: JSON.stringify({
          model: "gpt-4o-mini",
          messages: [
            { role: "system", content: systemContext },
            { role: "user", content: question },
          ],
          max_tokens: 300,
        }),
      });
      if (!r.ok) throw new Error(`OpenAI HTTP ${r.status}`);
      const d = await r.json();
      const answer = d.choices?.[0]?.message?.content || offlineChatAnswer(question);
      return NextResponse.json({ answer, provider: "openai", fallback: false });
    }
  } catch (err) {
    return NextResponse.json({
      answer: offlineChatAnswer(question),
      provider,
      fallback: true,
      note: err instanceof Error ? err.message : "Live AI unavailable",
    });
  }

  return NextResponse.json({
    answer: offlineChatAnswer(question),
    provider: "offline",
    fallback: true,
  });
}
