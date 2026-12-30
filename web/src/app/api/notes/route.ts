import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import {
  checkRateLimit,
  getClientKey,
  hasJsonContentType,
  isAllowedMutationOrigin,
  isValidPatchId,
  parseJsonObject,
  readAllNotes,
  writeAllNotes,
} from "@/lib/data";
import type { FieldNote } from "@/lib/types";

const ALLOWED_STATUSES = new Set(["unverified", "confirmed", "needs_review"]);

export async function GET(req: NextRequest) {
  try {
    const patchId = (req.nextUrl.searchParams.get("patchId") || "").trim().toUpperCase();
    const all = readAllNotes();
    if (patchId) {
      return NextResponse.json(
        { patchId, notes: all[patchId] || [] },
        { headers: { "Cache-Control": "no-store" } }
      );
    }
    return NextResponse.json(
      { notesByPatch: all },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to read notes" },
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
  if (!checkRateLimit(getClientKey(req, "notes"), 30, 60_000)) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }

  const body = await parseJsonObject(req);
  if (!body) {
    return NextResponse.json({ error: "Invalid JSON object body" }, { status: 400 });
  }

  const patchId = String(body.patchId ?? "").trim().toUpperCase();
  const text = String(body.text ?? "").trim().slice(0, 600);
  const rawAuthor = String(body.author ?? "").trim().slice(0, 60);
  const author = rawAuthor || "Field Reviewer";
  const rawStatus = body.verifiedStatus == null ? "unverified" : String(body.verifiedStatus).trim();

  if (!patchId || !text) {
    return NextResponse.json({ error: "patchId and text are required" }, { status: 400 });
  }
  if (!isValidPatchId(patchId)) {
    return NextResponse.json({ error: `Unknown patchId: ${patchId}` }, { status: 404 });
  }
  if (!ALLOWED_STATUSES.has(rawStatus)) {
    return NextResponse.json(
      { error: "verifiedStatus must be unverified, confirmed, or needs_review" },
      { status: 400 }
    );
  }

  try {
    const all = readAllNotes();
    const note: FieldNote = {
      id: crypto.randomUUID(),
      patchId,
      author,
      text,
      verifiedStatus: rawStatus as FieldNote["verifiedStatus"],
      createdAt: new Date().toISOString(),
    };
    all[patchId] = [note, ...(all[patchId] || [])].slice(0, 100);
    writeAllNotes(all);
    return NextResponse.json(
      { note, notes: all[patchId] },
      { status: 201, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to persist note" },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  if (!isAllowedMutationOrigin(req)) {
    return NextResponse.json({ error: "Cross-origin request rejected" }, { status: 403 });
  }
  const patchId = (req.nextUrl.searchParams.get("patchId") || "").trim().toUpperCase();
  const noteId = (req.nextUrl.searchParams.get("id") || "").trim();
  if (!patchId || !noteId) {
    return NextResponse.json({ error: "patchId and id are required" }, { status: 400 });
  }

  try {
    const all = readAllNotes();
    const existing = all[patchId];
    if (!existing) {
      return NextResponse.json({ error: `No notes found for ${patchId}` }, { status: 404 });
    }
    const next = existing.filter((n) => n.id !== noteId);
    if (next.length === existing.length) {
      return NextResponse.json({ error: `Note ${noteId} not found` }, { status: 404 });
    }
    if (next.length === 0) {
      delete all[patchId];
    } else {
      all[patchId] = next;
    }
    writeAllNotes(all);
    return NextResponse.json(
      { notes: next },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to delete note" },
      { status: 500 }
    );
  }
}
