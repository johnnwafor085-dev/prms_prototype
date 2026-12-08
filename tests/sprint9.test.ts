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
  calculateInvoiceTotal,
  canVoidInvoice,
  validatePaymentAllocations,
} from "../services/billingService";
import { reconcilesCurrencyTotals } from "../services/reportingService";

test("Sprint 9 finance and reporting role policy is restrictive", () => {
  assert.equal(isBillingRoleAllowed(UserRole.BILLING_CLERK, "billing.manage"), true);
  assert.equal(isBillingRoleAllowed(UserRole.ADMIN, "billing.manage"), false);
  assert.equal(isBillingRoleAllowed(UserRole.RECEPTIONIST, "billing.manage"), false);
  assert.equal(isBillingRoleAllowed(UserRole.DOCTOR, "billing.read"), false);
  assert.equal(isBillingRoleAllowed(UserRole.ADMIN, "billing.read"), true);
  assert.equal(isBillingRoleAllowed(UserRole.BILLING_CLERK, "reports.financial"), true);
  assert.equal(isBillingRoleAllowed(UserRole.ADMIN, "reports.operational"), true);
  assert.equal(isBillingRoleAllowed(UserRole.PHARMACIST, "reports.financial"), false);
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
