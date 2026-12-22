import { NextRequest, NextResponse } from "next/server";
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { isAdminRequest } from "@/lib/admin-auth";
import { BANNER_CONTENT_TYPES, BANNER_MAX_BYTES } from "@/lib/storefront";

export const dynamic = "force-dynamic";

// Issues short-lived tokens so the browser uploads banner images straight to
// Vercel Blob (bypasses the 4.5 MB function body limit for large banners).
export async function POST(request: NextRequest) {
  if (!(await isAdminRequest())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const body = (await request.json()) as HandleUploadBody;
    const result = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname) => {
        if (!pathname.startsWith("banners/")) throw new Error("Invalid upload path");
        return {
          allowedContentTypes: BANNER_CONTENT_TYPES,
          maximumSizeInBytes: BANNER_MAX_BYTES,
          addRandomSuffix: true,
        };
      },
    });
    return NextResponse.json(result);
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: e instanceof Error ? e.message : "Upload failed" }, { status: 400 });
  }
}
