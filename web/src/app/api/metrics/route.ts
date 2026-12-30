import { NextResponse } from "next/server";
import { getAllMetrics } from "@/lib/data";

export async function GET() {
  return NextResponse.json(getAllMetrics());
}
