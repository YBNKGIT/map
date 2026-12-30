import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import { readAllNotes, writeAllNotes } from "@/lib/data";
import type { FieldNote } from "@/lib/types";

export async function GET(req: NextRequest) {
  const patchId = (req.nextUrl.searchParams.get("patchId") || "").trim().toUpperCase();
  const all = readAllNotes();
  if (patchId) {
    return NextResponse.json({ patchId, notes: all[patchId] || [] });
  }
  return NextResponse.json({ notesByPatch: all });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const patchId = String(body.patchId || "").trim().toUpperCase();
  const text = String(body.text || "").trim().slice(0, 600);
  const author = String(body.author || "Field Reviewer").trim().slice(0, 60);
  const verifiedStatus =
    body.verifiedStatus === "confirmed" || body.verifiedStatus === "needs_review"
      ? body.verifiedStatus
      : "unverified";

  if (!patchId || !text) {
    return NextResponse.json({ error: "patchId and text are required" }, { status: 400 });
  }

  const all = readAllNotes();
  const note: FieldNote = {
    id: crypto.randomUUID(),
    patchId,
    author,
    text,
    verifiedStatus,
    createdAt: new Date().toISOString(),
  };
  all[patchId] = [note, ...(all[patchId] || [])];
  writeAllNotes(all);
  return NextResponse.json({ note, notes: all[patchId] }, { status: 201 });
}

export async function DELETE(req: NextRequest) {
  const patchId = (req.nextUrl.searchParams.get("patchId") || "").trim().toUpperCase();
  const noteId = (req.nextUrl.searchParams.get("id") || "").trim();
  if (!patchId || !noteId) {
    return NextResponse.json({ error: "patchId and id are required" }, { status: 400 });
  }
  const all = readAllNotes();
  all[patchId] = (all[patchId] || []).filter((n) => n.id !== noteId);
  writeAllNotes(all);
  return NextResponse.json({ notes: all[patchId] });
}
