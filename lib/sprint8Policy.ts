import { UserRole } from "@/types";

export type Sprint8Operation =
  | "administration"
  | "pharmacy.read"
  | "pharmacy.manage"
  | "laboratory.read"
  | "laboratory.tests.manage"
  | "laboratory.requests.create"
  | "laboratory.requests.manage";

const ROLE_POLICY: Record<Sprint8Operation, readonly UserRole[]> = {
  administration: [UserRole.ADMIN],
  "pharmacy.read": [UserRole.ADMIN, UserRole.PHARMACIST],
  "pharmacy.manage": [UserRole.PHARMACIST],
  "laboratory.read": [
    UserRole.ADMIN,
    UserRole.DOCTOR,
    UserRole.LABORATORY_TECHNICIAN,
  ],
  "laboratory.tests.manage": [UserRole.LABORATORY_TECHNICIAN],
  "laboratory.requests.create": [UserRole.DOCTOR],
  "laboratory.requests.manage": [UserRole.LABORATORY_TECHNICIAN],
};

export function isSprint8RoleAllowed(
  role: UserRole,
  operation: Sprint8Operation
): boolean {
  return ROLE_POLICY[operation].includes(role);
}
