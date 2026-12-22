import { cookies } from "next/headers";
import { ADMIN_COOKIE, computeAdminToken } from "@/lib/auth-utils";

/** Admin-only check for route handlers (staff are rejected). */
export async function isAdminRequest(): Promise<boolean> {
  const token = (await cookies()).get(ADMIN_COOKIE)?.value;
  const expected = await computeAdminToken(process.env.ADMIN_PASSWORD || "");
  return !!token && token === expected;
}
