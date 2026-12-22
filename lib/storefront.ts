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

export interface HeroText {
  titleAccent: string;
  titleMain: string;
  description: string;
}

export const DEFAULT_HERO_TEXT: HeroText = {
  titleAccent: "ROCKET",
  titleMain: "DISTRO WHOLESALE",
  description: "Browse our full catalog of wholesale products. Submit your order request and we'll confirm availability and pricing.",
};

export const HERO_TEXT_LIMITS: Record<keyof HeroText, number> = {
  titleAccent: 40,
  titleMain: 80,
  description: 300,
};

/** Trim and length-limit; blank fields fall back to the defaults. */
export function normalizeHeroText(raw: Partial<Record<keyof HeroText, unknown>> | null | undefined): HeroText {
  const out = { ...DEFAULT_HERO_TEXT };
  for (const key of Object.keys(DEFAULT_HERO_TEXT) as (keyof HeroText)[]) {
    const v = raw?.[key];
    if (typeof v === "string" && v.trim()) out[key] = v.trim().slice(0, HERO_TEXT_LIMITS[key]);
  }
  return out;
}
