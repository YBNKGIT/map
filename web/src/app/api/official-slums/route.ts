import { NextResponse } from "next/server";
import { getOfficialSlums } from "@/lib/data";

export async function GET() {
  return NextResponse.json(getOfficialSlums(), {
    headers: { "Cache-Control": "public, max-age=300" },
  });
}
