import { ClinicalEncounterStatus } from "@/types/clinicalEncounter";

const ALLOWED_TRANSITIONS: Record<
  ClinicalEncounterStatus,
  readonly ClinicalEncounterStatus[]
> = {
  Draft: ["In Progress", "Cancelled"],
  "In Progress": ["Completed", "Cancelled"],
  Completed: [],
  Cancelled: [],
};

export function isAllowedClinicalEncounterTransition(
  current: ClinicalEncounterStatus,
  next: ClinicalEncounterStatus
): boolean {
  return ALLOWED_TRANSITIONS[current].includes(next);
}
