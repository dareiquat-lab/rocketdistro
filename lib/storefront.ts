import type { BannerPosition } from "@/lib/db";

export const BANNER_POSITIONS: BannerPosition[] = ["center", "top", "bottom"];
export const BANNER_MAX_BYTES = 15 * 1024 * 1024; // 15 MB
export const BANNER_CONTENT_TYPES = ["image/jpeg", "image/png", "image/webp", "image/avif"];

/** Only allow site-relative paths or http(s) URLs as banner links. */
export function sanitizeLinkUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const v = raw.trim();
  if (!v) return null;
  if (v.startsWith("/") && !v.startsWith("//")) return v;
  try {
    const u = new URL(v);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}

export function isBlobUrl(raw: unknown): raw is string {
  if (typeof raw !== "string") return false;
  try {
    const u = new URL(raw);
    return u.protocol === "https:" && u.hostname.endsWith(".public.blob.vercel-storage.com");
  } catch {
    return false;
  }
}
