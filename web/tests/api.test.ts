import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const KEYS = ["GEMINI_API_KEY", "OPENAI_API_KEY", "GROQ_API_KEY", "NEXT_PUBLIC_MAPBOX_TOKEN"];
let dataDir: string;
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  // Fresh modules reset the rate limiter and pick up the temp data folder.
  vi.resetModules();
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-"));
  vi.stubEnv("ATLAS_DATA_DIR", dataDir);
  for (const k of KEYS) vi.stubEnv(k, "");
  // No test may reach the network by accident.
  fetchMock = vi.fn().mockRejectedValue(new Error("network blocked in tests"));
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

function req(url: string, method = "GET", body?: unknown, headers: Record<string, string> = {}) {
  return new NextRequest(`http://localhost:3000${url}`, {
    method,
    headers: { host: "localhost:3000", ...(body !== undefined ? { "content-type": "application/json" } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const aiReply = (content: string) => Response.json({ choices: [{ message: { content } }] });

describe("patches", () => {
  it("returns all 35 patches, highest priority first", async () => {
    const { GET } = await import("@/app/api/patches/route");
    const { features } = await (await GET(req("/api/patches?sort=priority"))).json();
    expect(features).toHaveLength(35);
    const scores = features.map((f: any) => f.properties.priority_score);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
  });

  it("filters by tier", async () => {
    const { GET } = await import("@/app/api/patches/route");
    const { features } = await (await GET(req("/api/patches?tier=Critical"))).json();
    expect(features.map((f: any) => f.properties.patch_id).sort()).toEqual(["INF-01", "INF-02", "INF-05"]);
  });
});

describe("official slums", () => {
  it("lists the official areas and tags patches with their match", async () => {
    const slums = await (await (await import("@/app/api/official-slums/route")).GET()).json();
    expect(slums.features).toHaveLength(30);
    const { GET } = await import("@/app/api/patches/route");
    const { features } = await (await GET(req("/api/patches"))).json();
    const matched = features.filter((f: any) => f.properties.official_match_pct >= 50).map((f: any) => f.properties.patch_id);
    expect(matched.sort()).toEqual(["INF-28", "INF-34"]);
  });
});

describe("notes", () => {
  it("saves, lists and deletes a note, defaulting to unverified", async () => {
    const { GET, POST, DELETE } = await import("@/app/api/notes/route");
    const created = await POST(req("/api/notes", "POST", { patchId: "inf-02", text: "Checked drains" }));
    expect(created.status).toBe(201);
    const { note } = await created.json();
    expect(note).toMatchObject({ patchId: "INF-02", verifiedStatus: "unverified" });

    expect((await (await GET(req("/api/notes?patchId=INF-02"))).json()).notes).toHaveLength(1);
    await DELETE(req(`/api/notes?patchId=INF-02&id=${note.id}`, "DELETE"));
    expect((await (await GET(req("/api/notes?patchId=INF-02"))).json()).notes).toHaveLength(0);
  });

  it.each([
    ["unknown patch", { patchId: "INF-99", text: "x" }, 404],
    ["missing text", { patchId: "INF-02" }, 400],
    ["bad status", { patchId: "INF-02", text: "x", verifiedStatus: "yes" }, 400],
  ])("rejects %s", async (_name, body, status) => {
    const { POST } = await import("@/app/api/notes/route");
    expect((await POST(req("/api/notes", "POST", body))).status).toBe(status);
  });

  it("rejects requests from another site", async () => {
    const { POST } = await import("@/app/api/notes/route");
    const r = await POST(req("/api/notes", "POST", { patchId: "INF-02", text: "x" }, { origin: "https://evil.example" }));
    expect(r.status).toBe(403);
  });
});

describe("bookmarks", () => {
  it("toggles on and off", async () => {
    const { POST } = await import("@/app/api/bookmarks/route");
    const toggle = async () => (await POST(req("/api/bookmarks", "POST", { patchId: "INF-05" }))).json();
    expect(await toggle()).toEqual({ bookmarks: ["INF-05"], bookmarked: true });
    expect(await toggle()).toEqual({ bookmarks: [], bookmarked: false });
  });
});

describe("chat", () => {
  const ask = async () => {
    const { POST } = await import("@/app/api/chat/route");
    return POST(req("/api/chat", "POST", { question: "Which 3 areas have the highest flood risk?" }));
  };

  it("answers from project data without any key", async () => {
    const d = await (await ask()).json();
    expect(d).toMatchObject({ provider: "offline", fallback: true });
    expect(d.answer).toMatch(/INF-34[\s\S]*INF-19[\s\S]*INF-10/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("answers slum questions from the official list", async () => {
    const { offlineChatAnswer } = await import("@/lib/data");
    expect(offlineChatAnswer("Which slums need toilets?")).toMatch(/Gandhi Nagar[\s\S]*20 of 29 have no mapped public toilet/);
  });

  it("uses Groq and strips Markdown bold", async () => {
    vi.stubEnv("GROQ_API_KEY", "test-key");
    fetchMock.mockResolvedValue(aiReply("**INF-34** is highest"));
    expect(await (await ask()).json()).toEqual({ answer: "INF-34 is highest", provider: "groq", fallback: false });
    const [url, init] = fetchMock.mock.calls[0];
    expect(new URL(url).host).toBe("api.groq.com");
    expect(init.headers.Authorization).toBe("Bearer test-key");
  });

  it("falls back when Groq fails, without leaking the key", async () => {
    vi.stubEnv("GROQ_API_KEY", "test-key");
    fetchMock.mockResolvedValue(new Response("no", { status: 500 }));
    const text = await (await ask()).text();
    expect(JSON.parse(text)).toMatchObject({ provider: "groq", fallback: true });
    expect(text).not.toContain("test-key");
  });

  it("limits repeated requests", async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 21; i++) statuses.push((await ask()).status);
    expect(statuses.slice(0, 20).every((s) => s === 200)).toBe(true);
    expect(statuses[20]).toBe(429);
  });
});

describe("vision", () => {
  const check = async () => {
    const { POST } = await import("@/app/api/vision/route");
    return (await POST(req("/api/vision", "POST", { patchId: "INF-02" }))).json();
  };

  it("gives a rule-based guess with no confidence number when offline", async () => {
    const d = await check();
    expect(d).toMatchObject({ provider: "offline", fallback: true });
    expect(d).not.toHaveProperty("confidencePct");
  });

  it("sends the satellite image to Groq and tells it not to claim confidence", async () => {
    vi.stubEnv("GROQ_API_KEY", "test-key");
    vi.stubEnv("NEXT_PUBLIC_MAPBOX_TOKEN", "pk.test");
    fetchMock.mockResolvedValueOnce(new Response(new Uint8Array([1, 2, 3]))).mockResolvedValueOnce(aiReply("**Unclear**"));
    expect(await check()).toMatchObject({ provider: "groq", fallback: false, analysis: "Unclear" });
    const [text, image] = JSON.parse(fetchMock.mock.calls[1][1].body).messages[0].content;
    expect(text.text).toContain("Do not state a confidence percentage");
    expect(image.image_url.url).toBe("data:image/jpeg;base64,AQID");
  });
});

describe("metrics and config", () => {
  it("includes the self-check numbers and a ground-truth slot", async () => {
    const { GET } = await import("@/app/api/metrics/route");
    const d = await (await GET()).json();
    expect(d.metrics.validation.per_class[3].precision).toBeCloseTo(0.6889);
    expect(d).toHaveProperty("groundTruth");
  });

  it("never exposes secret keys", async () => {
    vi.stubEnv("GROQ_API_KEY", "secret-value");
    const { GET } = await import("@/app/api/public-config/route");
    const text = await (await GET()).text();
    expect(JSON.parse(text).aiProvider).toBe("groq");
    expect(text).not.toContain("secret-value");
  });
});
