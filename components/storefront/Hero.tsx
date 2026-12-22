import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Bookmark, Rocket } from "lucide-react";
import type { BannerPosition } from "@/lib/db";
import { DEFAULT_HERO_TEXT, type HeroText } from "@/lib/storefront";

export interface HeroBanner {
  src: string;
  alt: string;
  position: BannerPosition;
  linkUrl?: string | null;
  /** Preload the image (homepage only, since it's the largest above-the-fold element). */
  preload?: boolean;
  /** For local (blob:) previews in the admin that the image optimizer can't fetch. */
  unoptimized?: boolean;
}

const POSITION_CLASS: Record<BannerPosition, string> = {
  center: "object-center",
  top: "object-top",
  bottom: "object-bottom",
};

/**
 * Storefront hero. With no banner it renders the built-in default design.
 * With a banner, the image fills the hero as a background (cropped, never
 * stretched) under a dark scrim, and the same title, copy, stats and buttons
 * sit on top in light text so they stay readable on any photo.
 */
export function Hero({
  totalProducts,
  brandCount,
  banner,
  text = DEFAULT_HERO_TEXT,
}: {
  totalProducts: number;
  brandCount: number;
  banner?: HeroBanner | null;
  /** Admin-editable title and description; defaults to the original copy. */
  text?: HeroText;
}) {
  const onImage = !!banner;
  const fg = onImage ? "#ffffff" : "var(--text)";
  const muted = onImage ? "rgba(255,255,255,0.85)" : "var(--text-muted)";

  return (
    <section
      className="relative overflow-hidden"
      style={{ background: onImage ? "#0b0b0f" : "var(--surface)", borderBottom: "1px solid var(--border)" }}
    >
      {banner ? (
        <>
          <Image
            src={banner.src}
            alt={banner.alt}
            fill
            preload={!!banner.preload}
            unoptimized={banner.unoptimized}
            sizes="100vw"
            className={`object-cover ${POSITION_CLASS[banner.position] ?? "object-center"}`}
          />
          {/* Scrim: even on phones (text spans full width), left-weighted on wider screens */}
          <div className="absolute inset-0 md:hidden" style={{ background: "rgba(0,0,0,0.55)" }} />
          <div
            className="absolute inset-0 hidden md:block"
            style={{ background: "linear-gradient(90deg, rgba(0,0,0,0.78) 0%, rgba(0,0,0,0.5) 50%, rgba(0,0,0,0.15) 100%)" }}
          />
          {banner.linkUrl && (
            <Link href={banner.linkUrl} className="absolute inset-0" aria-label={banner.alt || "Featured promotion"} />
          )}
        </>
      ) : (
        /* Grid background pattern */
        <div
          className="absolute inset-0 opacity-5"
          style={{
            backgroundImage: "linear-gradient(var(--border) 1px, transparent 1px), linear-gradient(90deg, var(--border) 1px, transparent 1px)",
            backgroundSize: "40px 40px",
          }}
        />
      )}

      {/* pointer-events-none lets clicks on empty space reach the banner link; buttons opt back in */}
      <div className="relative max-w-7xl mx-auto px-4 py-20 md:py-28 pointer-events-none">
        <div className="grid lg:grid-cols-2 gap-12 items-center">
          <div>
            {/* Live badge */}
            <div
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-medium mb-6"
              style={onImage
                ? { background: "rgba(0,0,0,0.45)", color: "#4ade80", border: "1px solid rgba(74,222,128,0.4)" }
                : { background: "rgba(22,163,74,0.1)", color: "var(--success)", border: "1px solid rgba(22,163,74,0.2)" }}
            >
              <span className="w-2 h-2 rounded-full animate-pulse" style={{ background: onImage ? "#4ade80" : "var(--success)" }} />
              Official Wholesale Distributor
            </div>
            <h1
              className="text-4xl md:text-6xl font-black leading-tight mb-6"
              style={{ color: fg, textShadow: onImage ? "0 2px 16px rgba(0,0,0,0.45)" : undefined }}
            >
              <span style={{ color: "var(--accent)" }}>{text.titleAccent}</span>{" "}
              {text.titleMain}
            </h1>
            <p className="text-lg md:text-xl mb-8 max-w-xl" style={{ color: muted }}>
              {text.description}
            </p>
            {/* Stats */}
            <div className="flex gap-8 mb-10">
              {[
                { value: totalProducts.toLocaleString(), label: "Products" },
                { value: brandCount.toString(), label: "Brands" },
              ].map(s => (
                <div key={s.label}>
                  <p className="text-2xl font-black" style={{ color: fg }}>{s.value}</p>
                  <p className="text-xs" style={{ color: muted }}>{s.label}</p>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap gap-3 pointer-events-auto">
              <Link href="/products" className="btn-primary text-base px-6 py-3">
                Browse Products <ArrowRight size={16} />
              </Link>
              <Link href="/brands" className="btn-secondary text-base px-6 py-3">
                <Bookmark size={16} /> Shop by Brand
              </Link>
            </div>
          </div>

          {/* Decorative rocket (default design only; the banner image takes this space) */}
          {!onImage && (
            <div className="hidden lg:flex items-center justify-center">
              <div className="hero-rocket">
                <Rocket size={220} strokeWidth={0.75} />
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
