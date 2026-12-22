import { NextRequest, NextResponse } from "next/server";
import { setActiveBanner } from "@/lib/db";
import { isAdminRequest } from "@/lib/admin-auth";

export const dynamic = "force-dynamic";

// Body: { id: number } to show that banner, or { id: null } to revert to the default hero.
export async function PUT(request: NextRequest) {
  if (!(await isAdminRequest())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const { id } = await request.json();
    if (id !== null && !Number.isInteger(id)) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
    await setActiveBanner(id);
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
