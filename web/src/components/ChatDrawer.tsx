"use client";

import { useState } from "react";

interface Props {
  open: boolean;
  aiProvider: "gemini" | "openai" | "offline";
  onClose: () => void;
}

const SUGGESTIONS = [
  "Which 3 areas have the highest flood risk?",
  "How many patches are missing public toilets?",
  "Which patches may be commercial false positives?",
  "Which areas are densifying?",
];

export default function ChatDrawer({ open, aiProvider, onClose }: Props) {
  const [messages, setMessages] = useState<{ who: "bot" | "user"; text: string }[]>([
    {
      who: "bot",
      text: "Ask me anything about the 35 mapped Chennai neighbourhoods — flood risk, missing toilets/hospitals, lowest elevation, commercial checks, or priority rankings.",
    },
  ]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);

  if (!open) return null;

  async function send(q: string) {
    const trimmed = q.trim();
    if (!trimmed || loading) return;
    setMessages((m) => [...m, { who: "user", text: trimmed }]);
    setInput("");
    setLoading(true);
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: trimmed }),
      });
      const data = await res.json();
      const suffix =
        data.fallback && data.provider !== "offline"
          ? "\n\n(Live AI unavailable on server key — showing verified local data answer.)"
          : "";
      setMessages((m) => [...m, { who: "bot", text: (data.answer || "No answer.") + suffix }]);
    } catch {
      setMessages((m) => [...m, { who: "bot", text: "Unable to reach /api/chat right now." }]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <aside className="chat-drawer" aria-label="Chennai Urban Atlas Assistant">
      <div className="chat-hdr">
        <div>
          <h3>Project Assistant</h3>
          <span>
            {aiProvider === "gemini"
              ? "Server-side Gemini API (.env.local)"
              : aiProvider === "openai"
                ? "Server-side OpenAI API (.env.local)"
                : "Offline Data Mode (add key in .env.local)"}
          </span>
        </div>
        <button
          onClick={onClose}
          style={{ background: "rgba(255,255,255,0.14)", border: "none", color: "#fff", width: 26, height: 26, borderRadius: "50%", cursor: "pointer" }}
        >
          ✕
        </button>
      </div>
      <div className="chat-msgs">
        {messages.map((m, i) => (
          <div key={i} className={`c-msg ${m.who}`}>
            {m.text}
          </div>
        ))}
        {loading && <div className="c-msg bot">Thinking...</div>}
      </div>
      <div className="chat-chips">
        {SUGGESTIONS.map((s) => (
          <button key={s} className="c-chip" onClick={() => send(s)}>
            {s.split(" ").slice(0, 3).join(" ")}…
          </button>
        ))}
      </div>
      <form
        className="chat-form"
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask about Chennai neighbourhoods..."
        />
        <button type="submit">Send</button>
      </form>
    </aside>
  );
}
