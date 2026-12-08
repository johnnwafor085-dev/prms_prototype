import PharmacyConsole from "@/components/sprint8/PharmacyConsole";
import { requireDashboardRole } from "@/lib/requireDashboardRole";
import { UserRole } from "@/types";

export default async function PharmacyPage() {
  await requireDashboardRole([UserRole.ADMIN, UserRole.PHARMACIST]);
  return <PharmacyConsole />;
}
