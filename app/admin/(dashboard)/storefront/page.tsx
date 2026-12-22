import { AdminHeader } from "@/components/layout/AdminHeader";
import { StorefrontClient } from "@/components/admin/StorefrontClient";

export default function StorefrontPage() {
  return (
    <>
      <AdminHeader title="Storefront" breadcrumb="Admin / Storefront" />
      <StorefrontClient />
    </>
  );
}
