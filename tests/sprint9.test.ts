import assert from "node:assert/strict";
import test from "node:test";
import { isBillingRoleAllowed } from "../lib/billingPolicy";
import { UserRole } from "../types";
import {
  InvoiceCreateSchema,
  PaymentCreateSchema,
  ServiceChargeCreateSchema,
  ServiceChargeUpdateSchema,
} from "../types/billing";
import { ReportRangeSchema } from "../types/report";
import {
  AccountUpdateSchema,
  UserAccountCreateSchema,
} from "../types/staff";
import {
  calculateInvoiceTotal,
  canVoidInvoice,
  validatePaymentAllocations,
} from "../services/billingService";
import { reconcilesCurrencyTotals } from "../services/reportingService";

test("Sprint 9 preserves exactly five roles and the approved billing policy", () => {
  assert.deepEqual(Object.values(UserRole).sort(), [
    "ADMIN",
    "DOCTOR",
    "LABORATORY_TECHNICIAN",
    "PHARMACIST",
    "RECEPTIONIST",
  ]);
  const operations = [
    "serviceCharges.read",
    "serviceCharges.manage",
    "invoices.read",
    "invoices.create",
    "invoices.issue",
    "invoices.void",
    "payments.read",
    "payments.record",
    "reports.financial",
    "reports.operational",
  ] as const;
  for (const operation of operations) {
    assert.equal(isBillingRoleAllowed(UserRole.DOCTOR, operation), false);
    assert.equal(isBillingRoleAllowed(UserRole.PHARMACIST, operation), false);
    assert.equal(isBillingRoleAllowed(UserRole.LABORATORY_TECHNICIAN, operation), false);
  }
  for (const operation of ["invoices.read", "invoices.create", "invoices.issue", "invoices.void", "payments.read", "payments.record"] as const) {
    assert.equal(isBillingRoleAllowed(UserRole.RECEPTIONIST, operation), true);
  }
  assert.equal(isBillingRoleAllowed(UserRole.RECEPTIONIST, "serviceCharges.read"), true);
  assert.equal(isBillingRoleAllowed(UserRole.RECEPTIONIST, "serviceCharges.manage"), false);
  assert.equal(isBillingRoleAllowed(UserRole.RECEPTIONIST, "reports.financial"), false);
  assert.equal(isBillingRoleAllowed(UserRole.RECEPTIONIST, "reports.operational"), false);
  assert.equal(isBillingRoleAllowed(UserRole.ADMIN, "serviceCharges.manage"), true);
  assert.equal(isBillingRoleAllowed(UserRole.ADMIN, "invoices.read"), true);
  assert.equal(isBillingRoleAllowed(UserRole.ADMIN, "payments.read"), true);
  assert.equal(isBillingRoleAllowed(UserRole.ADMIN, "reports.financial"), true);
  assert.equal(isBillingRoleAllowed(UserRole.ADMIN, "reports.operational"), true);
  assert.equal(isBillingRoleAllowed(UserRole.ADMIN, "invoices.create"), false);
  assert.equal(isBillingRoleAllowed(UserRole.ADMIN, "invoices.issue"), false);
  assert.equal(isBillingRoleAllowed(UserRole.ADMIN, "invoices.void"), false);
  assert.equal(isBillingRoleAllowed(UserRole.ADMIN, "payments.record"), false);
});

test("staff account create and update contracts reject removed and unknown roles", () => {
  assert.equal(UserAccountCreateSchema.safeParse({
    username: "test-billing",
    email: "billing@example.test",
    password: "SyntheticPassword123",
    role: UserRole.RECEPTIONIST,
  }).success, true);
  assert.equal(UserAccountCreateSchema.safeParse({
    username: "test-billing",
    email: "billing@example.test",
    password: "SyntheticPassword123",
    role: "BILLING_CLERK",
  }).success, false);
  assert.equal(AccountUpdateSchema.safeParse({ role: "BILLING_CLERK" }).success, false);
  assert.equal(AccountUpdateSchema.safeParse({ role: UserRole.ADMIN }).success, true);
});

test("Sprint 9 service-charge contracts reject unknown or invalid values", () => {
  assert.equal(ServiceChargeCreateSchema.safeParse({
    code: "CONSULT",
    name: "Synthetic Consultation",
    amountMinor: 10000,
    currency: "NGN",
  }).success, true);
  assert.equal(ServiceChargeCreateSchema.safeParse({
    code: "CONSULT",
    name: "Synthetic Consultation",
    amountMinor: 0,
    currency: "NGN",
  }).success, false);
  assert.equal(ServiceChargeCreateSchema.safeParse({
    code: "CONSULT",
    name: "Synthetic Consultation",
    amountMinor: 10000,
    currency: "NGN",
    unexpected: true,
  }).success, false);
  assert.equal(ServiceChargeUpdateSchema.safeParse({}).success, false);
});

test("Sprint 9 invoice and payment contracts are strict", () => {
  assert.equal(InvoiceCreateSchema.safeParse({
    patientId: "PAT-SYNTHETIC",
    currency: "NGN",
    items: [{ chargeId: "CHG-abcdefghijkl", quantity: 2 }],
  }).success, true);
  assert.equal(InvoiceCreateSchema.safeParse({
    patientId: "PAT-SYNTHETIC",
    currency: "NGN",
    items: [{ chargeId: "bad", quantity: 2 }],
  }).success, false);
  assert.equal(PaymentCreateSchema.safeParse({
    amountMinor: 100,
    currency: "NGN",
    method: "CASH",
    idempotencyKey: "synthetic-key",
    allocations: [{ invoiceId: "INV-abcdefghijkl", amountMinor: 100 }],
  }).success, true);
  assert.equal(PaymentCreateSchema.safeParse({
    amountMinor: 100,
    currency: "NGN",
    method: "CASH",
    idempotencyKey: "synthetic-key",
    allocations: [{ invoiceId: "INV-abcdefghijkl", amountMinor: 100 }],
    externalGateway: true,
  }).success, false);
});

test("Sprint 9 report date range rejects reversed UTC boundaries", () => {
  assert.equal(ReportRangeSchema.safeParse({
    from: "2026-12-08T10:00:00.000Z",
    to: "2026-12-07T10:00:00.000Z",
  }).success, false);
  assert.equal(ReportRangeSchema.safeParse({
    from: "2026-12-07T10:00:00.000Z",
    to: "2026-12-08T10:00:00.000Z",
  }).success, true);
});

test("Sprint 9 monetary helpers protect totals, allocations, voiding, and reconciliation", () => {
  assert.equal(calculateInvoiceTotal([
    { unitAmountMinor: 5000, quantity: 2 },
  ]), 10000);
  assert.equal(calculateInvoiceTotal([
    { unitAmountMinor: Number.MAX_SAFE_INTEGER, quantity: 2 },
  ]), null);
  assert.equal(validatePaymentAllocations(10000, [
    { invoiceId: "INV-abcdefghijkl", amountMinor: 4000 },
    { invoiceId: "INV-bcdefghijklmn", amountMinor: 6000 },
  ]), null);
  assert.equal(validatePaymentAllocations(10000, [
    { invoiceId: "INV-abcdefghijkl", amountMinor: 4000 },
  ]), "Allocation total must equal the payment amount.");
  assert.equal(validatePaymentAllocations(10000, [
    { invoiceId: "INV-abcdefghijkl", amountMinor: 5000 },
    { invoiceId: "INV-abcdefghijkl", amountMinor: 5000 },
  ]), "Each invoice may be allocated only once per payment.");
  assert.equal(canVoidInvoice({ status: "Draft", paidMinor: 0 }), true);
  assert.equal(canVoidInvoice({ status: "Issued", paidMinor: 0 }), true);
  assert.equal(canVoidInvoice({ status: "Partially Paid", paidMinor: 4000 }), false);
  assert.equal(canVoidInvoice({ status: "Paid", paidMinor: 10000 }), false);
  assert.equal(reconcilesCurrencyTotals(
    { NGN: 10000, USD: 200 },
    { USD: 200, NGN: 10000 }
  ), true);
  assert.equal(reconcilesCurrencyTotals(
    { NGN: 10000 },
    { NGN: 9000 }
  ), false);
});
