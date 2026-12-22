import { AdminHeader } from "@/components/layout/AdminHeader";
import { StorefrontClient } from "@/components/admin/StorefrontClient";
import { getStorefrontProducts, getBrandWithProductCount, getHeroText } from "@/lib/db";
import { DEFAULT_HERO_TEXT } from "@/lib/storefront";

export const dynamic = "force-dynamic";

export default async function StorefrontPage() {
  // Same numbers the homepage hero shows, so the preview matches the live site
  const [productsData, brands, heroText] = await Promise.all([
    getStorefrontProducts({ limit: 1 }).catch(() => ({ products: [], total: 0, pages: 1 })),
    getBrandWithProductCount().catch(() => []),
    getHeroText().catch(() => DEFAULT_HERO_TEXT),
  ]);

  return (
    <>
      <AdminHeader title="Storefront" breadcrumb="Admin / Storefront" />
      <StorefrontClient
        totalProducts={productsData.total}
        brandCount={brands.filter(b => b.product_count > 0).length}
        initialHeroText={heroText}
      />
    </>
  );
}
