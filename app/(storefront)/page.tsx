import Image from "next/image";
import Link from "next/link";
import { getStorefrontProducts, getBrandWithProductCount, getActiveBanner } from "@/lib/db";
import { BannerFrame } from "@/components/storefront/BannerFrame";
import { DefaultHero } from "@/components/storefront/DefaultHero";
import { ProductCard } from "@/components/storefront/ProductCard";
import { ArrowRight, Bookmark } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const [productsData, brands, banner] = await Promise.all([
    getStorefrontProducts({ limit: 8 }).catch(() => ({ products: [], total: 0, pages: 1 })),
    getBrandWithProductCount().catch(() => []),
    // Any failure falls back to the default hero rather than breaking the page
    getActiveBanner().catch(() => null),
  ]);

  const products = productsData.products;
  const totalProducts = productsData.total;
  const activeBrands = brands.filter((b) => b.product_count > 0);

  return (
    <div>
      {/* Hero: admin-uploaded banner, or the built-in default */}
      {banner ? (
        <section style={{ borderBottom: "1px solid var(--border)" }}>
          {banner.link_url ? (
            <Link href={banner.link_url} className="block" aria-label={banner.alt_text || "Featured banner"}>
              <BannerFrame src={banner.image_url} alt={banner.alt_text} position={banner.object_position} preload />
            </Link>
          ) : (
            <BannerFrame src={banner.image_url} alt={banner.alt_text} position={banner.object_position} preload />
          )}
        </section>
      ) : (
        <DefaultHero totalProducts={totalProducts} brandCount={activeBrands.length} />
      )}

      {/* Featured Products */}
      {products.length > 0 && (
        <section className="max-w-7xl mx-auto px-4 py-8">
          <div className="flex items-center justify-between mb-6">
            <h2 className="text-2xl font-bold" style={{ color: "var(--text)" }}>Featured Products</h2>
            <Link href="/products" className="text-sm font-medium flex items-center gap-1" style={{ color: "var(--accent)", textDecoration: "none" }}>
              View all <ArrowRight size={14} />
            </Link>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
            {products.map(p => (
              <ProductCard key={p.id} product={p as Parameters<typeof ProductCard>[0]["product"]} />
            ))}
          </div>
        </section>
      )}

      {/* Shop by Brand — featured box */}
      <section className="max-w-7xl mx-auto px-4 py-12">
        <div className="rounded-2xl overflow-hidden" style={{ background: "var(--surface)", border: "1px solid var(--border)", boxShadow: "var(--shadow-md)" }}>
          {/* Header */}
          <div className="flex items-center justify-between px-8 pt-8 pb-6" style={{ borderBottom: "1px solid var(--border)" }}>
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ background: "var(--accent)" }}>
                <Bookmark size={18} color="white" />
              </div>
              <div>
                <h2 className="text-xl font-black" style={{ color: "var(--text)" }}>Shop by Brand</h2>
                <p className="text-xs" style={{ color: "var(--text-muted)" }}>{activeBrands.length} brand{activeBrands.length !== 1 ? "s" : ""} available</p>
              </div>
            </div>
            <Link
              href="/brands"
              className="btn-primary"
            >
              All Brands <ArrowRight size={14} />
            </Link>
          </div>

          {/* Brand grid */}
          {activeBrands.length === 0 ? (
            <div className="px-8 py-12 text-center">
              <p className="text-3xl mb-3">🏷️</p>
              <p className="text-sm" style={{ color: "var(--text-muted)" }}>Brands will appear here once products are imported.</p>
            </div>
          ) : (
            <div className="p-6 grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-3">
              {activeBrands.slice(0, 16).map((brand) => (
                <Link
                  key={brand.id}
                  href={`/products?brand=${encodeURIComponent(brand.name)}`}
                  className="group flex flex-col items-center text-center gap-2 p-3 rounded-xl transition-all hover:shadow-sm"
                  style={{ textDecoration: "none", background: "var(--muted)" }}
                >
                  <div className="relative w-14 h-14 rounded-lg overflow-hidden" style={{ background: "var(--surface)" }}>
                    {brand.image_url ? (
                      <Image src={brand.image_url} alt={brand.name} fill className="object-contain p-1" sizes="56px" />
                    ) : (
                      <div className="absolute inset-0 flex items-center justify-center text-xl">🏷️</div>
                    )}
                  </div>
                  <p className="font-semibold text-xs leading-tight" style={{ color: "var(--text)" }}>{brand.name}</p>
                </Link>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* CTA */}
      <section className="max-w-7xl mx-auto px-4 py-12">
        <div className="rounded-2xl p-10 text-center" style={{ background: "var(--accent)" }}>
          <h2 className="text-2xl md:text-3xl font-black text-white mb-3">Ready to Order?</h2>
          <p className="text-white/80 mb-6 max-w-md mx-auto">Browse our catalog, add products to your cart, and submit your wholesale order request today.</p>
          <Link href="/products" className="inline-flex items-center gap-2 px-6 py-3 rounded-lg font-semibold text-sm transition-opacity hover:opacity-90" style={{ background: "white", color: "var(--accent)" }}>
            Shop Now <ArrowRight size={16} />
          </Link>
        </div>
      </section>
    </div>
  );
}
