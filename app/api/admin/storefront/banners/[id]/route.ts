import { NextRequest, NextResponse } from "next/server";
import { del } from "@vercel/blob";
import { updateBanner, deleteBanner, type BannerPosition } from "@/lib/db";
import { isAdminRequest } from "@/lib/admin-auth";
import { BANNER_POSITIONS, sanitizeLinkUrl } from "@/lib/storefront";

export const dynamic = "force-dynamic";

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!(await isAdminRequest())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const { id } = await params;
    const body = await request.json();
    const banner = await updateBanner(parseInt(id), {
      alt_text: typeof body.alt_text === "string" ? body.alt_text.trim().slice(0, 200) : undefined,
      link_url: "link_url" in body ? sanitizeLinkUrl(body.link_url) : undefined,
      object_position: BANNER_POSITIONS.includes(body.object_position) ? (body.object_position as BannerPosition) : undefined,
    });
    if (!banner) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return NextResponse.json({ banner });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export async function DELETE(_: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!(await isAdminRequest())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const { id } = await params;
    const banner = await deleteBanner(parseInt(id));
    if (!banner) return NextResponse.json({ error: "Not found" }, { status: 404 });
    // Best-effort cleanup of the stored image; the DB row is already gone.
    await del(banner.image_url).catch(e => console.error("Blob delete failed", e));
    return NextResponse.json({ ok: true, wasActive: banner.is_active });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
