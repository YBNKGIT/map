import { NextRequest, NextResponse } from "next/server";
import { readBookmarks, writeBookmarks } from "@/lib/data";

export async function GET() {
  return NextResponse.json({ bookmarks: readBookmarks() });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const patchId = String(body.patchId || "").trim().toUpperCase();
  if (!patchId) {
    return NextResponse.json({ error: "patchId is required" }, { status: 400 });
  }
  const current = readBookmarks();
  const next = current.includes(patchId)
    ? current.filter((x) => x !== patchId)
    : [...current, patchId];
  const saved = writeBookmarks(next);
  return NextResponse.json({ bookmarks: saved, bookmarked: saved.includes(patchId) });
}
