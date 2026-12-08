import { requireDashboardRole } from "@/lib/requireDashboardRole";
import { UserRole } from "@/types";
import ManagementReportConsole from "@/components/sprint9/ManagementReportConsole";

export default async function ManagementReportPage() {
  await requireDashboardRole([UserRole.ADMIN, UserRole.BILLING_CLERK]);
  return <ManagementReportConsole />;
}
