import { NextRequest, NextResponse } from "next/server";
import { getPatchesCollection, readAllNotes, readBookmarks } from "@/lib/data";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const cleanId = id.trim().toUpperCase();
  const { features } = getPatchesCollection();
  const found = features.find((f) => f.properties.patch_id.toUpperCase() === cleanId);
  if (!found) {
    return NextResponse.json({ error: `Patch ${cleanId} not found` }, { status: 404 });
  }
  let bookmarks: string[] = [];
  let notes = [] as ReturnType<typeof readAllNotes>[string];
  try {
    bookmarks = readBookmarks();
    notes = readAllNotes()[found.properties.patch_id] || [];
  } catch {
    // keep read endpoint resilient
  }
  return NextResponse.json(
    { feature: found, bookmarked: bookmarks.includes(found.properties.patch_id), notes },
    { headers: { "Cache-Control": "no-store" } }
  );
}
