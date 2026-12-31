"use client";

import { useEffect, useRef, useState } from "react";

interface Props {
  open: boolean;
  aiProvider: "gemini" | "openai" | "groq" | "offline";
  onClose: () => void;
}

const SUGGESTIONS = [
  { label: "Flood risk", q: "Which 3 areas have the highest flood risk?" },
  { label: "Missing toilets", q: "How many patches are missing public toilets?" },
  { label: "Commercial check", q: "Which patches may be commercial false positives?" },
  { label: "Growing areas", q: "Which areas are densifying?" },
];

export default function ChatDrawer({ open, aiProvider, onClose }: Props) {
  const [messages, setMessages] = useState<{ who: "bot" | "user"; text: string }[]>([
    {
      who: "bot",
      text: "Ask me anything about the 35 mapped Chennai neighbourhoods — flood risk, missing mapped toilets/hospitals, lowest elevation, commercial checks, or priority rankings.",
    },
  ]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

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
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMessages((m) => [...m, { who: "bot", text: data.error || `Request failed (HTTP ${res.status}).` }]);
        return;
      }
      const suffix =
        data.fallback && data.provider !== "offline"
          ? "\n\n(Live AI unavailable right now — showing verified local data answer.)"
          : "";
      setMessages((m) => [...m, { who: "bot", text: (data.answer || "No answer.") + suffix }]);
    } catch {
      setMessages((m) => [...m, { who: "bot", text: "Unable to reach /api/chat right now." }]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <aside className="chat-drawer no-print" role="dialog" aria-label="Chennai Urban Atlas Assistant">
      <div className="chat-hdr">
        <div>
          <h3>Project Assistant</h3>
          <span>
            {aiProvider === "gemini"
              ? "Server-side Gemini (.env.local) w/ data fallback"
              : aiProvider === "openai"
                ? "Server-side OpenAI (.env.local) w/ data fallback"
                : aiProvider === "groq"
                  ? "Server-side Groq (.env.local) w/ data fallback"
                  : "Offline Data Mode (add key in .env.local)"}
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close assistant"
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
        <div ref={endRef} />
      </div>
      <div className="chat-chips">
        {SUGGESTIONS.map((s) => (
          <button key={s.label} type="button" className="c-chip" disabled={loading} onClick={() => send(s.q)}>
            {s.label}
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
          disabled={loading}
          placeholder="Ask about Chennai neighbourhoods..."
          aria-label="Chat question"
        />
        <button type="submit" disabled={loading || !input.trim()}>Send</button>
      </form>
    </aside>
  );
}
