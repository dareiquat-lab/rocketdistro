import Image from "next/image";
import type { BannerPosition } from "@/lib/db";

const POSITION_CLASS: Record<BannerPosition, string> = {
  center: "object-center",
  top: "object-top",
  bottom: "object-bottom",
};

/**
 * Fixed-ratio frame for custom banners: 2:1 on phones, 3:1 on tablet/desktop.
 * The image fills the frame (cropped, never stretched), so any upload lands
 * cleanly. Shared by the storefront and the admin preview so they match.
 */
export function BannerFrame({
  src,
  alt,
  position = "center",
  preload = false,
  unoptimized = false,
  forceRatio,
}: {
  src: string;
  alt: string;
  position?: BannerPosition;
  preload?: boolean;
  /** For local (blob:) previews that the image optimizer can't fetch. */
  unoptimized?: boolean;
  /** Pin one ratio regardless of screen size (used for the admin phone preview). */
  forceRatio?: "2/1" | "3/1";
}) {
  const ratio = forceRatio === "2/1" ? "aspect-[2/1]" : forceRatio === "3/1" ? "aspect-[3/1]" : "aspect-[2/1] md:aspect-[3/1]";
  return (
    <div className={`relative w-full ${ratio} overflow-hidden`} style={{ background: "var(--muted)" }}>
      <Image
        src={src}
        alt={alt}
        fill
        preload={preload}
        unoptimized={unoptimized}
        sizes="100vw"
        className={`object-cover ${POSITION_CLASS[position] ?? "object-center"}`}
      />
    </div>
  );
}
