import { NextResponse } from "next/server";
import { getCorridors } from "@/lib/data";

export async function GET() {
  return NextResponse.json(getCorridors());
}
