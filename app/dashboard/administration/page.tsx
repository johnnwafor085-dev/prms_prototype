import AdminConsole from "@/components/sprint8/AdminConsole";
import { requireDashboardRole } from "@/lib/requireDashboardRole";
import { UserRole } from "@/types";

export default async function AdministrationPage() {
  await requireDashboardRole([UserRole.ADMIN]);
  return <AdminConsole />;
}
