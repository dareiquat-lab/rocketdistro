import { NextRequest, NextResponse } from "next/server";
import { listBanners, createBanner, type BannerPosition } from "@/lib/db";
import { isAdminRequest } from "@/lib/admin-auth";
import { BANNER_POSITIONS, isBlobUrl, sanitizeLinkUrl } from "@/lib/storefront";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!(await isAdminRequest())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    return NextResponse.json({ banners: await listBanners() });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  if (!(await isAdminRequest())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const body = await request.json();
    if (!isBlobUrl(body.image_url)) return NextResponse.json({ error: "Invalid image URL" }, { status: 400 });
    const position: BannerPosition = BANNER_POSITIONS.includes(body.object_position) ? body.object_position : "center";
    const banner = await createBanner({
      image_url: body.image_url,
      alt_text: typeof body.alt_text === "string" ? body.alt_text.trim().slice(0, 200) : "",
      link_url: sanitizeLinkUrl(body.link_url),
      object_position: position,
      activate: body.activate !== false,
    });
    return NextResponse.json({ banner });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
