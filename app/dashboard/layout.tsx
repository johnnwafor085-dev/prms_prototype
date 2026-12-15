/**
 * app/dashboard/layout.tsx
 *
 * Protected dashboard layout — React Server Component.
 * Reads the verified JWT cookie on the server to supply user role
 * and email to the responsive DashboardShell Client Component.
 */

import { cookies } from "next/headers";
import { verifyToken } from "@/lib/jwt";
import { UserRole } from "@/types";
import { AUTH_COOKIE_NAME } from "@/utils/constants";
import DashboardShell from "@/components/layout/DashboardShell";
import { getCurrentUser } from "@/lib/currentUser";
import { redirect } from "next/navigation";
import { isDemoMode } from "@/lib/demoMode";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const cookieStore = await cookies();
  const token = cookieStore.get(AUTH_COOKIE_NAME)?.value ?? "";
  const tokenResult = await verifyToken(token);
  if (!tokenResult.valid) redirect("/login");
  const user = await getCurrentUser(tokenResult.payload.userId);
  if (!user) redirect("/login");
  const userRole = user.role ?? UserRole.RECEPTIONIST;
  const userEmail = user.email;

  return (
    <DashboardShell userRole={userRole} userEmail={userEmail} demoMode={isDemoMode()}>
      {children}
    </DashboardShell>
  );
}
