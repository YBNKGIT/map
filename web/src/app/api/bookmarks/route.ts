import { NextRequest, NextResponse } from "next/server";
import {
  checkRateLimit,
  getClientKey,
  hasJsonContentType,
  isAllowedMutationOrigin,
  isValidPatchId,
  parseJsonObject,
  readBookmarks,
  writeBookmarks,
} from "@/lib/data";

export async function GET() {
  try {
    return NextResponse.json(
      { bookmarks: readBookmarks() },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to read bookmarks" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  if (!isAllowedMutationOrigin(req)) {
    return NextResponse.json({ error: "Cross-origin request rejected" }, { status: 403 });
  }
  if (!hasJsonContentType(req)) {
    return NextResponse.json({ error: "Content-Type must be application/json" }, { status: 415 });
  }
  if (!checkRateLimit(getClientKey(req, "bookmarks"), 60, 60_000)) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }

  const body = await parseJsonObject(req);
  if (!body) {
    return NextResponse.json({ error: "Invalid JSON object body" }, { status: 400 });
  }
  const patchId = String(body.patchId ?? "").trim().toUpperCase();
  if (!patchId) {
    return NextResponse.json({ error: "patchId is required" }, { status: 400 });
  }
  if (!isValidPatchId(patchId)) {
    return NextResponse.json({ error: `Unknown patchId: ${patchId}` }, { status: 404 });
  }

  try {
    const current = readBookmarks();
    const next = current.includes(patchId)
      ? current.filter((x) => x !== patchId)
      : [...current, patchId];
    const saved = writeBookmarks(next);
    return NextResponse.json(
      { bookmarks: saved, bookmarked: saved.includes(patchId) },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to persist bookmark" },
      { status: 500 }
    );
  }
}
