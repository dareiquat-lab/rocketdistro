import Link from "next/link";
import { ArrowRight, Bookmark, Rocket } from "lucide-react";

/** The original built-in hero. Shown whenever no custom banner is active. */
export function DefaultHero({ totalProducts, brandCount }: { totalProducts: number; brandCount: number }) {
  return (
    <section className="relative overflow-hidden" style={{ background: "var(--surface)", borderBottom: "1px solid var(--border)" }}>
      {/* Grid background pattern */}
      <div
        className="absolute inset-0 opacity-5"
        style={{
          backgroundImage: "linear-gradient(var(--border) 1px, transparent 1px), linear-gradient(90deg, var(--border) 1px, transparent 1px)",
          backgroundSize: "40px 40px",
        }}
      />
      <div className="relative max-w-7xl mx-auto px-4 py-20 md:py-28">
        <div className="grid lg:grid-cols-2 gap-12 items-center">
        <div>
          {/* Live badge */}
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-medium mb-6" style={{ background: "rgba(22,163,74,0.1)", color: "var(--success)", border: "1px solid rgba(22,163,74,0.2)" }}>
            <span className="w-2 h-2 rounded-full animate-pulse" style={{ background: "var(--success)" }} />
            Official Wholesale Distributor
          </div>
          <h1 className="text-4xl md:text-6xl font-black leading-tight mb-6" style={{ color: "var(--text)" }}>
            <span style={{ color: "var(--accent)" }}>ROCKET</span>{" "}
            DISTRO WHOLESALE
          </h1>
          <p className="text-lg md:text-xl mb-8 max-w-xl" style={{ color: "var(--text-muted)" }}>
            Browse our full catalog of wholesale products. Submit your order request and we'll confirm availability and pricing.
          </p>
          {/* Stats */}
          <div className="flex gap-8 mb-10">
            {[
              { value: totalProducts.toLocaleString(), label: "Products" },
              { value: brandCount.toString(), label: "Brands" },
            ].map(s => (
              <div key={s.label}>
                <p className="text-2xl font-black" style={{ color: "var(--text)" }}>{s.value}</p>
                <p className="text-xs" style={{ color: "var(--text-muted)" }}>{s.label}</p>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-3">
            <Link href="/products" className="btn-primary text-base px-6 py-3">
              Browse Products <ArrowRight size={16} />
            </Link>
            <Link href="/brands" className="btn-secondary text-base px-6 py-3">
              <Bookmark size={16} /> Shop by Brand
            </Link>
          </div>
        </div>

        {/* Decorative rocket */}
        <div className="hidden lg:flex items-center justify-center">
          <div className="hero-rocket">
            <Rocket size={220} strokeWidth={0.75} />
          </div>
        </div>

        </div>
      </div>
    </section>
  );
}
