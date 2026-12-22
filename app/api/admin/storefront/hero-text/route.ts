import { NextRequest, NextResponse } from "next/server";
import { getHeroText, setHeroText, resetHeroText } from "@/lib/db";
import { isAdminRequest } from "@/lib/admin-auth";
import { normalizeHeroText } from "@/lib/storefront";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!(await isAdminRequest())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    return NextResponse.json({ text: await getHeroText() });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

// Body: { titleAccent, titleMain, description }. Blank fields fall back to the defaults.
export async function PUT(request: NextRequest) {
  if (!(await isAdminRequest())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const text = normalizeHeroText(await request.json());
    await setHeroText(text);
    return NextResponse.json({ text });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

// Restores the original title and description.
export async function DELETE() {
  if (!(await isAdminRequest())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    await resetHeroText();
    return NextResponse.json({ text: await getHeroText() });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
