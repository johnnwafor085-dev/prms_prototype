import type { LaboratoryStatus } from "@/types/laboratory";

export function isAllowedLaboratoryTransition(
  from: LaboratoryStatus,
  to: LaboratoryStatus
): boolean {
  if (to === "Cancelled") {
    return from === "Requested" || from === "Sample Collected" || from === "In Progress";
  }
  if (from === "Requested" && to === "Sample Collected") return true;
  return from === "Sample Collected" && to === "In Progress";
}
