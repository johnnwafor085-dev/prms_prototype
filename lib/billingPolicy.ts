import { UserRole } from "@/types";

export type BillingOperation =
  | "serviceCharges.read"
  | "serviceCharges.manage"
  | "invoices.read"
  | "invoices.create"
  | "invoices.issue"
  | "invoices.void"
  | "payments.read"
  | "payments.record"
  | "reports.financial"
  | "reports.operational";

const ROLE_POLICY: Record<BillingOperation, readonly UserRole[]> = {
  "serviceCharges.read": [UserRole.ADMIN, UserRole.RECEPTIONIST],
  "serviceCharges.manage": [UserRole.ADMIN],
  "invoices.read": [UserRole.ADMIN, UserRole.RECEPTIONIST],
  "invoices.create": [UserRole.RECEPTIONIST],
  "invoices.issue": [UserRole.RECEPTIONIST],
  "invoices.void": [UserRole.RECEPTIONIST],
  "payments.read": [UserRole.ADMIN, UserRole.RECEPTIONIST],
  "payments.record": [UserRole.RECEPTIONIST],
  "reports.financial": [UserRole.ADMIN],
  "reports.operational": [UserRole.ADMIN],
};

export function isBillingRoleAllowed(role: UserRole, operation: BillingOperation): boolean {
  return ROLE_POLICY[operation].includes(role);
}
