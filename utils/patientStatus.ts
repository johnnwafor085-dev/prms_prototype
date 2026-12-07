import { PatientStatus } from "@/types/patient";

export function isAllowedPatientStatusTransition(
  current: PatientStatus,
  next: PatientStatus
): boolean {
  return current !== next;
}
