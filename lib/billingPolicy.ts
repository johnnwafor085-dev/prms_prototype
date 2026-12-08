import { UserRole } from "@/types";

export type BillingOperation =
  | "billing.manage"
  | "billing.read"
  | "reports.financial"
  | "reports.operational";

const ROLE_POLICY: Record<BillingOperation, readonly UserRole[]> = {
  "billing.manage": [UserRole.BILLING_CLERK],
  "billing.read": [UserRole.ADMIN, UserRole.BILLING_CLERK],
  "reports.financial": [UserRole.ADMIN, UserRole.BILLING_CLERK],
  "reports.operational": [UserRole.ADMIN],
};

export function isBillingRoleAllowed(role: UserRole, operation: BillingOperation): boolean {
  return ROLE_POLICY[operation].includes(role);
}
