import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { CurrentUser, getCurrentUser } from "@/lib/currentUser";
import { verifyToken } from "@/lib/jwt";
import { UserRole } from "@/types";
import { AUTH_COOKIE_NAME } from "@/utils/constants";

export async function requireDashboardRole(
  allowedRoles: readonly UserRole[]
): Promise<CurrentUser> {
  const cookieStore = await cookies();
  const token = cookieStore.get(AUTH_COOKIE_NAME)?.value ?? "";
  const verification = await verifyToken(token);
  if (!verification.valid) redirect("/login");
  const user = await getCurrentUser(verification.payload.userId);
  if (!user) redirect("/login");
  if (!allowedRoles.includes(user.role)) redirect("/dashboard");
  return user;
}
