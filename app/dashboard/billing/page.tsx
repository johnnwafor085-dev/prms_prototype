import { requireDashboardRole } from "@/lib/requireDashboardRole";
import { UserRole } from "@/types";
import BillingConsole from "@/components/sprint9/BillingConsole";

export default async function BillingPage() {
  await requireDashboardRole([UserRole.ADMIN, UserRole.RECEPTIONIST]);
  return <BillingConsole />;
}
