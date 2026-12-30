import { NextRequest, NextResponse } from "next/server";
import { getPatchesCollection, readAllNotes, readBookmarks } from "@/lib/data";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const { features } = getPatchesCollection();
  const found = features.find((f) => f.properties.patch_id.toUpperCase() === id.toUpperCase());
  if (!found) {
    return NextResponse.json({ error: `Patch ${id} not found` }, { status: 404 });
  }
  const bookmarks = readBookmarks();
  const notes = readAllNotes()[found.properties.patch_id] || [];
  return NextResponse.json({
    feature: found,
    bookmarked: bookmarks.includes(found.properties.patch_id),
    notes,
  });
}
