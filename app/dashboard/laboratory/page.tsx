import LaboratoryConsole from "@/components/sprint8/LaboratoryConsole";
import { requireDashboardRole } from "@/lib/requireDashboardRole";
import { UserRole } from "@/types";

export default async function LaboratoryPage() {
  await requireDashboardRole([
    UserRole.ADMIN,
    UserRole.DOCTOR,
    UserRole.LABORATORY_TECHNICIAN,
  ]);
  return <LaboratoryConsole />;
}
