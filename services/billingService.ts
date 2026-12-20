import { ClientSession, Types } from "mongoose";
import {
  endDemoAwareSession,
  runDemoAwareTransaction,
  startDemoAwareSession,
} from "@/lib/demoAwareTransaction";
import { nanoid } from "nanoid";
import { CurrentUser } from "@/lib/currentUser";
import { BillingOperation, isBillingRoleAllowed } from "@/lib/billingPolicy";
import { connectToDatabase } from "@/lib/mongodb";
import InvoiceModel from "@/models/Invoice";
import PatientModel from "@/models/Patient";
import PaymentModel from "@/models/Payment";
import ServiceChargeModel from "@/models/ServiceCharge";
import UserModel from "@/models/User";
import AppointmentModel from "@/models/Appointment";
import ClinicalEncounterModel from "@/models/ClinicalEncounter";
import {
  InvoiceCreateSchema,
  InvoiceResponse,
  PaymentCreateSchema,
  PaymentResponse,
  ServiceChargeCreateSchema,
  ServiceChargeResponse,
  ServiceChargeUpdateSchema,
} from "@/types/billing";
import { UserRole } from "@/types";
import {
  demoBlockedMessage,
  isDemoBlockedOperation,
} from "@/lib/demoMode";

export type BillingFailureReason = "VALIDATION" | "FORBIDDEN" | "NOT_FOUND" | "CONFLICT" | "SERVER_ERROR";
export interface BillingFailure {
  success: false;
  reason: BillingFailureReason;
  message: string;
  fieldErrors?: Record<string, string[]>;
}
export type BillingResult<T> = { success: true; value: T } | BillingFailure;

const fail = (reason: BillingFailureReason, message: string, fieldErrors?: Record<string, string[]>): BillingFailure =>
  ({ success: false, reason, message, fieldErrors });

export function validatePaymentAllocations(
  amountMinor: number,
  allocations: Array<{ invoiceId: string; amountMinor: number }>
): string | null {
  const allocationTotal = allocations.reduce((sum, item) => sum + item.amountMinor, 0);
  if (!Number.isSafeInteger(allocationTotal) || allocationTotal !== amountMinor) {
    return "Allocation total must equal the payment amount.";
  }
  const uniqueInvoiceIds = new Set(allocations.map((item) => item.invoiceId));
  if (uniqueInvoiceIds.size !== allocations.length) {
    return "Each invoice may be allocated only once per payment.";
  }
  return null;
}

export function calculateInvoiceTotal(
  items: Array<{ unitAmountMinor: number; quantity: number }>
): number | null {
  const total = items.reduce(
    (sum, item) => sum + item.unitAmountMinor * item.quantity,
    0
  );
  return Number.isSafeInteger(total) && total > 0 ? total : null;
}

export function canVoidInvoice(invoice: {
  status: InvoiceResponse["status"];
  paidMinor: number;
}): boolean {
  return invoice.status === "Draft" ||
    (invoice.status === "Issued" && invoice.paidMinor === 0);
}

function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === 11000;
}

interface StoredActor {
  _id: Types.ObjectId;
  username: string;
  role: UserRole;
  isActive?: boolean;
}

async function findActor(actor: CurrentUser, session?: ClientSession): Promise<StoredActor | null> {
  if (!Types.ObjectId.isValid(actor.userId)) return null;
  let query = UserModel.findById(actor.userId)
    .select("_id username role isActive")
    .lean<StoredActor>();
  if (session) query = query.session(session);
  const user = await query.exec();
  if (!user || user.isActive === false || user.role !== actor.role) return null;
  return user;
}

async function authorize(actor: CurrentUser, operation: BillingOperation): Promise<StoredActor | null> {
  await connectToDatabase();
  const user = await findActor(actor);
  if (!user || !isBillingRoleAllowed(user.role, operation)) return null;
  return user;
}

function mapCharge(item: {
  chargeId: string;
  code: string;
  name: string;
  description?: string;
  amountMinor: number;
  currency: "NGN" | "USD" | "EUR" | "GBP";
  isActive: boolean;
}): ServiceChargeResponse {
  return {
    chargeId: item.chargeId,
    code: item.code,
    name: item.name,
    description: item.description,
    amountMinor: item.amountMinor,
    currency: item.currency,
    isActive: item.isActive,
  };
}

export async function listServiceCharges(actor: CurrentUser): Promise<BillingResult<ServiceChargeResponse[]>> {
  if (!(await authorize(actor, "serviceCharges.read"))) return fail("FORBIDDEN", "Billing read access is required.");
  const items = await ServiceChargeModel.find().sort({ name: 1 }).lean().exec();
  return { success: true, value: items.map((item) => mapCharge(item as never)) };
}

export async function createServiceCharge(input: unknown, actor: CurrentUser): Promise<BillingResult<ServiceChargeResponse>> {
  if (isDemoBlockedOperation("service-charge")) return fail("FORBIDDEN", demoBlockedMessage("service-charge"));
  if (!(await authorize(actor, "serviceCharges.manage"))) return fail("FORBIDDEN", "Administrator access is required.");
  const parsed = ServiceChargeCreateSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Service charge details are invalid.");
  try {
    const created = await ServiceChargeModel.create({
      chargeId: `CHG-${nanoid(12)}`,
      ...parsed.data,
      isActive: true,
      revision: 0,
    });
    return { success: true, value: mapCharge(created.toObject()) };
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === 11000) {
      return fail("CONFLICT", "Service charge code is already in use.");
    }
    throw error;
  }
}

export async function updateServiceCharge(
  chargeId: string,
  input: unknown,
  actor: CurrentUser
): Promise<BillingResult<ServiceChargeResponse>> {
  if (isDemoBlockedOperation("service-charge")) return fail("FORBIDDEN", demoBlockedMessage("service-charge"));
  if (!(await authorize(actor, "serviceCharges.manage"))) return fail("FORBIDDEN", "Administrator access is required.");
  const parsed = ServiceChargeUpdateSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Service charge update is invalid.");
  const updated = await ServiceChargeModel.findOneAndUpdate(
    { chargeId },
    { $set: parsed.data, $inc: { revision: 1 } },
    { new: true, runValidators: true }
  ).lean().exec();
  if (!updated) return fail("NOT_FOUND", "Service charge was not found.");
  return { success: true, value: mapCharge(updated as never) };
}

interface StoredInvoice {
  invoiceId: string;
  patientId: string;
  patientName: string;
  encounterId?: string;
  appointmentId?: string;
  status: InvoiceResponse["status"];
  currency: InvoiceResponse["currency"];
  items: InvoiceResponse["items"];
  subtotalMinor: number;
  totalMinor: number;
  paidMinor: number;
  outstandingMinor: number;
  revision: number;
  issuedAt?: Date;
  voidedAt?: Date;
  createdAt: Date;
  history: Array<{ type: InvoiceResponse["history"][number]["type"]; actorName: string; timestamp: Date; message: string }>;
}

function mapInvoice(item: StoredInvoice): InvoiceResponse {
  return {
    invoiceId: item.invoiceId,
    patientId: item.patientId,
    patientName: item.patientName,
    encounterId: item.encounterId,
    appointmentId: item.appointmentId,
    status: item.status,
    currency: item.currency,
    items: item.items.map((entry) => ({
      chargeId: entry.chargeId,
      code: entry.code,
      name: entry.name,
      quantity: entry.quantity,
      unitAmountMinor: entry.unitAmountMinor,
      lineTotalMinor: entry.lineTotalMinor,
      currency: entry.currency,
    })),
    subtotalMinor: item.subtotalMinor,
    totalMinor: item.totalMinor,
    paidMinor: item.paidMinor,
    outstandingMinor: item.outstandingMinor,
    revision: item.revision,
    issuedAt: item.issuedAt?.toISOString(),
    voidedAt: item.voidedAt?.toISOString(),
    createdAt: item.createdAt.toISOString(),
    history: item.history.map((entry) => ({
      type: entry.type,
      actorName: entry.actorName,
      timestamp: entry.timestamp.toISOString(),
      message: entry.message,
    })),
  };
}

async function resolveInvoicePatient(
  patientId: string,
  encounterId: string | undefined,
  appointmentId: string | undefined,
  session: ClientSession
): Promise<
  | { success: true; patient: { _id: Types.ObjectId; patientId: string; firstName: string; lastName: string } }
  | BillingFailure
> {
  const patient = await PatientModel.findOne({ patientId })
    .session(session)
    .lean<{ _id: Types.ObjectId; patientId: string; firstName: string; lastName: string; status: string }>()
    .exec();
  if (!patient) return fail("NOT_FOUND", "Patient was not found.");
  if (patient.status === "Inactive") return fail("CONFLICT", "Inactive patients cannot be billed.");
  if (encounterId) {
    const encounter = await ClinicalEncounterModel.findOne({
      encounterId,
      patient: patient._id,
    }).session(session).lean<{ _id: Types.ObjectId }>().exec();
    if (!encounter) return fail("NOT_FOUND", "Linked encounter was not found.");
  }
  if (appointmentId) {
    const appointment = await AppointmentModel.findOne({
      appointmentId,
      patient: patient._id,
    }).session(session).lean<{ _id: Types.ObjectId }>().exec();
    if (!appointment) return fail("NOT_FOUND", "Linked appointment was not found.");
  }
  return { success: true, patient };
}

async function resolveInvoiceItems(
  items: Array<{ chargeId: string; quantity: number }>,
  currency: InvoiceResponse["currency"],
  session: ClientSession
): Promise<
  | { success: true; items: Array<Record<string, unknown>>; totalMinor: number }
  | BillingFailure
> {
  const resolvedItems: Array<Record<string, unknown>> = [];
  for (const item of items) {
    const charge = await ServiceChargeModel.findOne({
      chargeId: item.chargeId,
      isActive: true,
    }).session(session).lean<{
      _id: Types.ObjectId;
      chargeId: string;
      code: string;
      name: string;
      amountMinor: number;
      currency: string;
    }>().exec();
    if (!charge) return fail("NOT_FOUND", "One or more service charges were not found.");
    if (charge.currency !== currency) {
      return fail("VALIDATION", "All invoice items must use the invoice currency.");
    }
    resolvedItems.push({
      charge: charge._id,
      chargeId: charge.chargeId,
      code: charge.code,
      name: charge.name,
      quantity: item.quantity,
      unitAmountMinor: charge.amountMinor,
      lineTotalMinor: charge.amountMinor * item.quantity,
      currency,
    });
  }
  const totalMinor = calculateInvoiceTotal(
    resolvedItems.map((item) => ({
      unitAmountMinor: item.unitAmountMinor as number,
      quantity: item.quantity as number,
    }))
  );
  if (totalMinor === null) {
    return fail("VALIDATION", "Invoice total exceeds the supported minor-unit range.");
  }
  return { success: true, items: resolvedItems, totalMinor };
}

async function allocatePaymentToInvoice(
  allocation: { invoiceId: string; amountMinor: number },
  paymentCurrency: InvoiceResponse["currency"],
  billingActor: StoredActor,
  session: ClientSession
): Promise<
  | { success: true; allocation: { invoice: Types.ObjectId; invoiceId: string; amountMinor: number } }
  | BillingFailure
> {
  const invoice = await InvoiceModel.findOne({ invoiceId: allocation.invoiceId })
    .session(session)
    .exec();
  if (!invoice) return fail("NOT_FOUND", "One or more invoices were not found.");
  if (["Draft", "Void", "Paid"].includes(invoice.status)) {
    return fail("CONFLICT", "Payments may only be allocated to issued or partially paid invoices.");
  }
  if (invoice.currency !== paymentCurrency) {
    return fail("VALIDATION", "Payment currency must match the invoice currency.");
  }
  if (allocation.amountMinor > invoice.outstandingMinor) {
    return fail("CONFLICT", "A payment allocation exceeds the invoice outstanding balance.");
  }
  const nextPaidMinor = invoice.paidMinor + allocation.amountMinor;
  const nextOutstandingMinor = invoice.outstandingMinor - allocation.amountMinor;
  const now = new Date();
  const updated = await InvoiceModel.findOneAndUpdate(
    {
      invoiceId: invoice.invoiceId,
      revision: invoice.revision,
      status: { $in: ["Issued", "Partially Paid"] },
      currency: paymentCurrency,
      outstandingMinor: { $gte: allocation.amountMinor },
    },
    {
      $set: {
        paidMinor: nextPaidMinor,
        outstandingMinor: nextOutstandingMinor,
        status: nextOutstandingMinor === 0 ? "Paid" : "Partially Paid",
      },
      $inc: { revision: 1 },
      $push: {
        history: {
          type: "PAYMENT_ALLOCATED",
          actor: billingActor._id,
          actorName: billingActor.username,
          timestamp: now,
          message: `Payment allocated: ${allocation.amountMinor} ${invoice.currency} minor units.`,
        },
      },
    },
    { new: true, runValidators: true, session }
  ).lean<{ invoiceId: string }>().exec();
  if (!updated) {
    return fail("CONFLICT", "An invoice changed concurrently or has insufficient outstanding balance.");
  }
  return {
    success: true,
    allocation: {
      invoice: invoice._id,
      invoiceId: invoice.invoiceId,
      amountMinor: allocation.amountMinor,
    },
  };
}

export async function createInvoice(input: unknown, actor: CurrentUser): Promise<BillingResult<InvoiceResponse>> {
  const billingActor = await authorize(actor, "invoices.create");
  if (!billingActor) return fail("FORBIDDEN", "Receptionist billing access is required.");
  const parsed = InvoiceCreateSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Invoice details are invalid.");

  const session = await startDemoAwareSession();
  try {
    let response: BillingResult<InvoiceResponse>;
    try {
      await runDemoAwareTransaction(session, async () => {
        if (parsed.data.idempotencyKey) {
          const existing = await InvoiceModel.findOne({ idempotencyKey: parsed.data.idempotencyKey })
            .session(session).lean<StoredInvoice>().exec();
          if (existing) {
            response = { success: true, value: mapInvoice(existing) };
            return;
          }
        }
        const patientResult = await resolveInvoicePatient(
          parsed.data.patientId,
          parsed.data.encounterId,
          parsed.data.appointmentId,
          session
        );
        if (!patientResult.success) {
          response = patientResult;
          return;
        }
        const itemResult = await resolveInvoiceItems(
          parsed.data.items,
          parsed.data.currency,
          session
        );
        if (!itemResult.success) {
          response = itemResult;
          return;
        }
        const now = new Date();
      const invoice = await InvoiceModel.create([{
        invoiceId: `INV-${nanoid(12)}`,
        patient: patientResult.patient._id,
        patientId: patientResult.patient.patientId,
        patientName: `${patientResult.patient.firstName} ${patientResult.patient.lastName}`.trim(),
        encounterId: parsed.data.encounterId,
        appointmentId: parsed.data.appointmentId,
        status: "Draft",
        currency: parsed.data.currency,
        items: itemResult.items,
        subtotalMinor: itemResult.totalMinor,
        totalMinor: itemResult.totalMinor,
        paidMinor: 0,
        outstandingMinor: itemResult.totalMinor,
        revision: 0,
        idempotencyKey: parsed.data.idempotencyKey,
        history: [{
          type: "CREATED",
          actor: billingActor._id,
          actorName: billingActor.username,
          timestamp: now,
          message: "Invoice created.",
        }],
      }], { session });
      response = { success: true, value: mapInvoice(invoice[0].toObject() as unknown as StoredInvoice) };
      });
    } catch (error) {
      if (isDuplicateKeyError(error) && parsed.data.idempotencyKey) {
        const existing = await InvoiceModel.findOne({
          idempotencyKey: parsed.data.idempotencyKey,
        }).lean<StoredInvoice>().exec();
        if (existing) {
          response = { success: true, value: mapInvoice(existing) };
        } else {
          response = fail("CONFLICT", "The invoice idempotency key is already in use.");
        }
      } else {
        throw error;
      }
    }
    return response!;
  } finally {
    await endDemoAwareSession(session);
  }
}

export async function listInvoices(actor: CurrentUser): Promise<BillingResult<InvoiceResponse[]>> {
  if (!(await authorize(actor, "invoices.read"))) return fail("FORBIDDEN", "Billing read access is required.");
  const items = await InvoiceModel.find().sort({ createdAt: -1 }).lean<StoredInvoice[]>().exec();
  return { success: true, value: items.map(mapInvoice) };
}

export async function getInvoice(invoiceId: string, actor: CurrentUser): Promise<BillingResult<InvoiceResponse>> {
  if (!(await authorize(actor, "invoices.read"))) return fail("FORBIDDEN", "Billing read access is required.");
  const invoice = await InvoiceModel.findOne({ invoiceId }).lean<StoredInvoice>().exec();
  if (!invoice) return fail("NOT_FOUND", "Invoice was not found.");
  return { success: true, value: mapInvoice(invoice) };
}

async function transitionInvoice(
  invoiceId: string,
  actor: CurrentUser,
  target: "ISSUE" | "VOID"
): Promise<BillingResult<InvoiceResponse>> {
  const operation = target === "ISSUE" ? "invoices.issue" : "invoices.void";
  const billingActor = await authorize(actor, operation);
  if (!billingActor) return fail("FORBIDDEN", "Receptionist billing access is required.");
  const session = await startDemoAwareSession();
  try {
    let response: BillingResult<InvoiceResponse>;
    await runDemoAwareTransaction(session, async () => {
      const invoice = await InvoiceModel.findOne({ invoiceId }).session(session).exec();
      if (!invoice) {
        response = fail("NOT_FOUND", "Invoice was not found.");
        return;
      }
      if (target === "ISSUE" && invoice.status !== "Draft") {
        response = fail("CONFLICT", "Only Draft invoices can be issued.");
        return;
      }
      if (target === "VOID" && !canVoidInvoice(invoice)) {
        response = fail(
          "CONFLICT",
          "Invoices with payments, paid invoices, and already voided invoices cannot be voided."
        );
        return;
      }
      const now = new Date();
      const allowedStatus =
        target === "ISSUE"
          ? "Draft"
          : invoice.status;
      const update =
        target === "ISSUE"
          ? {
              $set: { status: "Issued", issuedAt: now },
              $inc: { revision: 1 },
              $push: { history: {
                type: "ISSUED",
                actor: billingActor._id,
                actorName: billingActor.username,
                timestamp: now,
                message: "Invoice issued.",
              } },
            }
          : {
              $set: {
                status: "Void",
                voidedAt: now,
                outstandingMinor: 0,
              },
              $inc: { revision: 1 },
              $push: { history: {
                type: "VOIDED",
                actor: billingActor._id,
                actorName: billingActor.username,
                timestamp: now,
                message: "Invoice voided.",
              } },
            };
      const updated = await InvoiceModel.findOneAndUpdate(
        { invoiceId, status: target === "ISSUE" ? "Draft" : allowedStatus as never, revision: invoice.revision },
        update,
        { new: true, runValidators: true, session }
      ).lean<StoredInvoice>().exec();
      if (!updated) {
        response = fail("CONFLICT", "The invoice changed concurrently. Retry from the latest state.");
        return;
      }
      response = { success: true, value: mapInvoice(updated) };
    });
    return response!;
  } finally {
    await endDemoAwareSession(session);
  }
}

export async function issueInvoice(invoiceId: string, actor: CurrentUser): Promise<BillingResult<InvoiceResponse>> {
  return transitionInvoice(invoiceId, actor, "ISSUE");
}

export async function voidInvoice(invoiceId: string, actor: CurrentUser): Promise<BillingResult<InvoiceResponse>> {
  return transitionInvoice(invoiceId, actor, "VOID");
}

export async function recordPayment(input: unknown, actor: CurrentUser): Promise<BillingResult<PaymentResponse>> {
  const billingActor = await authorize(actor, "payments.record");
  if (!billingActor) return fail("FORBIDDEN", "Receptionist billing access is required.");
  const parsed = PaymentCreateSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Payment details are invalid.");
  const allocationError = validatePaymentAllocations(
    parsed.data.amountMinor,
    parsed.data.allocations
  );
  if (allocationError) {
    return fail("VALIDATION", allocationError);
  }

  const session = await startDemoAwareSession();
  try {
    let response: BillingResult<PaymentResponse>;
    try {
      await runDemoAwareTransaction(session, async () => {
      const duplicate = await PaymentModel.findOne({ idempotencyKey: parsed.data.idempotencyKey })
        .session(session).lean().exec();
      if (duplicate) {
        response = fail("CONFLICT", "This payment idempotency key has already been used.");
        return;
      }
      const allocationDocs = [];
      for (const allocation of parsed.data.allocations) {
        const allocationResult = await allocatePaymentToInvoice(
          allocation,
          parsed.data.currency,
          billingActor,
          session
        );
        if (!allocationResult.success) {
          response = allocationResult;
          return;
        }
        allocationDocs.push(allocationResult.allocation);
      }
      const receivedAt = parsed.data.receivedAt ? new Date(parsed.data.receivedAt) : new Date();
      const payment = await PaymentModel.create([{
        paymentId: `PAY-${nanoid(12)}`,
        amountMinor: parsed.data.amountMinor,
        currency: parsed.data.currency,
        method: parsed.data.method,
        reference: parsed.data.reference,
        receivedAt,
        recordedBy: billingActor._id,
        recordedByName: billingActor.username,
        allocations: allocationDocs,
        idempotencyKey: parsed.data.idempotencyKey,
      }], { session });
      const created = payment[0].toObject();
      response = {
        success: true,
        value: {
          paymentId: created.paymentId,
          amountMinor: created.amountMinor,
          currency: created.currency,
          method: created.method,
          reference: created.reference,
          receivedAt: created.receivedAt.toISOString(),
          recordedByName: created.recordedByName,
          allocations: created.allocations.map((item: { invoiceId: string; amountMinor: number }) => ({
            invoiceId: item.invoiceId,
            amountMinor: item.amountMinor,
          })),
          createdAt: created.createdAt.toISOString(),
        },
      };
      });
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        response = fail("CONFLICT", "This payment idempotency key has already been used.");
      } else {
        throw error;
      }
    }
    return response!;
  } finally {
    await endDemoAwareSession(session);
  }
}

export async function listPayments(actor: CurrentUser): Promise<BillingResult<PaymentResponse[]>> {
  if (!(await authorize(actor, "payments.read"))) return fail("FORBIDDEN", "Billing read access is required.");
  const items = await PaymentModel.find().sort({ receivedAt: -1 }).lean().exec();
  return {
    success: true,
    value: items.map((item) => ({
      paymentId: (item as never as { paymentId: string }).paymentId,
      amountMinor: (item as never as { amountMinor: number }).amountMinor,
      currency: (item as never as { currency: PaymentResponse["currency"] }).currency,
      method: (item as never as { method: PaymentResponse["method"] }).method,
      reference: (item as never as { reference?: string }).reference,
      receivedAt: (item as never as { receivedAt: Date }).receivedAt.toISOString(),
      recordedByName: (item as never as { recordedByName: string }).recordedByName,
      allocations: (item as never as { allocations: Array<{ invoiceId: string; amountMinor: number }> }).allocations.map((allocation) => ({
        invoiceId: allocation.invoiceId,
        amountMinor: allocation.amountMinor,
      })),
      createdAt: (item as never as { createdAt: Date }).createdAt.toISOString(),
    })),
  };
}
