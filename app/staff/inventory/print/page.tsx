import { getAllProductsForExport } from "@/lib/db";
import { InventoryPrintClient } from "@/components/admin/InventoryPrintClient";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { ADMIN_COOKIE, STAFF_COOKIE, isAdminOrStaff } from "@/lib/auth-utils";

export const dynamic = "force-dynamic";

export default async function StaffInventoryPrintPage({
  searchParams,
}: {
  searchParams: Promise<{ brand?: string }>;
}) {
  const cookieStore = await cookies();
  const adminToken = cookieStore.get(ADMIN_COOKIE)?.value;
  const staffToken = cookieStore.get(STAFF_COOKIE)?.value;
  if (!(await isAdminOrStaff(adminToken, staffToken))) redirect("/staff/login");

  const { brand } = await searchParams;
  const products = await getAllProductsForExport(brand);

  return <InventoryPrintClient products={products} brand={brand} />;
}
