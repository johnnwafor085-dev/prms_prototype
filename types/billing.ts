import { z } from "zod";

const requiredText = (max: number) => z.string().trim().min(1).max(max);
const positiveInteger = z.number()
  .int()
  .positive()
  .safe()
  .max(1_000_000_000);

export const CURRENCIES = ["NGN", "USD", "EUR", "GBP"] as const;
export type BillingCurrency = (typeof CURRENCIES)[number];

export const INVOICE_STATUSES = ["Draft", "Issued", "Partially Paid", "Paid", "Void"] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

export const PAYMENT_METHODS = ["CASH", "CARD", "BANK_TRANSFER", "CHEQUE", "OTHER"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const ServiceChargeCreateSchema = z.object({
  code: requiredText(40).regex(/^[A-Za-z0-9._-]+$/),
  name: requiredText(160),
  description: z.string().trim().max(1_000).optional(),
  amountMinor: positiveInteger,
  currency: z.enum(CURRENCIES),
}).strict();

export const ServiceChargeUpdateSchema = z.object({
  name: requiredText(160).optional(),
  description: z.string().trim().max(1_000).optional(),
  amountMinor: positiveInteger.optional(),
  currency: z.enum(CURRENCIES).optional(),
  isActive: z.boolean().optional(),
}).strict().refine((value) => Object.keys(value).length > 0);

export const InvoiceCreateSchema = z.object({
  patientId: z.string().regex(/^PAT-[A-Za-z0-9_-]+$/),
  encounterId: z.string().regex(/^ENC-[A-Za-z0-9_-]{12}$/).optional(),
  appointmentId: z.string().regex(/^APT-[A-Za-z0-9_-]{12}$/).optional(),
  currency: z.enum(CURRENCIES),
  idempotencyKey: requiredText(100).optional(),
  items: z.array(z.object({
    chargeId: z.string().regex(/^CHG-[A-Za-z0-9_-]{12}$/),
    quantity: positiveInteger,
  }).strict()).min(1).max(100),
}).strict();

export const PaymentAllocationSchema = z.object({
  invoiceId: z.string().regex(/^INV-[A-Za-z0-9_-]{12}$/),
  amountMinor: positiveInteger,
}).strict();

export const PaymentCreateSchema = z.object({
  amountMinor: positiveInteger,
  currency: z.enum(CURRENCIES),
  method: z.enum(PAYMENT_METHODS),
  reference: z.string().trim().max(120).optional(),
  receivedAt: z.string().datetime().optional(),
  idempotencyKey: requiredText(100),
  allocations: z.array(PaymentAllocationSchema).min(1).max(100),
}).strict();

export type ServiceChargeCreateInput = z.infer<typeof ServiceChargeCreateSchema>;
export type ServiceChargeUpdateInput = z.infer<typeof ServiceChargeUpdateSchema>;
export type InvoiceCreateInput = z.infer<typeof InvoiceCreateSchema>;
export type PaymentCreateInput = z.infer<typeof PaymentCreateSchema>;

export interface ServiceChargeResponse {
  chargeId: string;
  code: string;
  name: string;
  description?: string;
  amountMinor: number;
  currency: BillingCurrency;
  isActive: boolean;
}

export interface InvoiceItemResponse {
  chargeId: string;
  code: string;
  name: string;
  quantity: number;
  unitAmountMinor: number;
  lineTotalMinor: number;
  currency: BillingCurrency;
}

export interface InvoiceResponse {
  invoiceId: string;
  patientId: string;
  patientName: string;
  encounterId?: string;
  appointmentId?: string;
  status: InvoiceStatus;
  currency: BillingCurrency;
  items: InvoiceItemResponse[];
  subtotalMinor: number;
  totalMinor: number;
  paidMinor: number;
  outstandingMinor: number;
  revision: number;
  issuedAt?: string;
  voidedAt?: string;
  createdAt: string;
  history: InvoiceHistoryResponse[];
}

export interface InvoiceHistoryResponse {
  type: "CREATED" | "ISSUED" | "PAYMENT_ALLOCATED" | "VOIDED";
  actorName: string;
  timestamp: string;
  message: string;
}

export interface PaymentAllocationResponse {
  invoiceId: string;
  amountMinor: number;
}

export interface PaymentResponse {
  paymentId: string;
  amountMinor: number;
  currency: BillingCurrency;
  method: PaymentMethod;
  reference?: string;
  receivedAt: string;
  recordedByName: string;
  allocations: PaymentAllocationResponse[];
  createdAt: string;
}
