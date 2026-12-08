import { CurrentUser } from "@/lib/currentUser";
import { isBillingRoleAllowed } from "@/lib/billingPolicy";
import { connectToDatabase } from "@/lib/mongodb";
import AppointmentModel from "@/models/Appointment";
import DispenseModel from "@/models/Dispense";
import InvoiceModel from "@/models/Invoice";
import LaboratoryRequestModel from "@/models/LaboratoryRequest";
import PatientModel from "@/models/Patient";
import PaymentModel from "@/models/Payment";
import UserModel from "@/models/User";
import { ReportRangeSchema, ManagementReportResponse } from "@/types/report";
import { UserRole } from "@/types";

export type ReportingFailureReason = "VALIDATION" | "FORBIDDEN" | "NOT_FOUND" | "CONFLICT" | "SERVER_ERROR";
export interface ReportingFailure {
  success: false;
  reason: ReportingFailureReason;
  message: string;
}
export type ReportingResult<T> = { success: true; value: T } | ReportingFailure;

function failure(reason: ReportingFailureReason, message: string): ReportingFailure {
  return { success: false, reason, message };
}

async function authorizeReport(actor: CurrentUser, financialOnly: boolean): Promise<boolean> {
  await connectToDatabase();
  if (!["ADMIN", "BILLING_CLERK"].includes(actor.role)) return false;
  const user = await UserModel.findById(actor.userId)
    .select("_id role isActive")
    .lean<{ role: UserRole; isActive?: boolean }>()
    .exec();
  if (!user || user.isActive === false || user.role !== actor.role) return false;
  if (financialOnly) return isBillingRoleAllowed(user.role, "reports.financial");
  return isBillingRoleAllowed(user.role, "reports.operational");
}

function sumByCurrency(items: Array<{ currency: string; amountMinor: number }>): Record<string, number> {
  const totals: Record<string, number> = {};
  for (const item of items) totals[item.currency] = (totals[item.currency] ?? 0) + item.amountMinor;
  return totals;
}

export function reconcilesCurrencyTotals(
  recorded: Record<string, number>,
  allocated: Record<string, number>
): boolean {
  const currencies = new Set([...Object.keys(recorded), ...Object.keys(allocated)]);
  for (const currency of currencies) {
    if ((recorded[currency] ?? 0) !== (allocated[currency] ?? 0)) return false;
  }
  return true;
}

async function getOperationalMetrics(dateFilter: { createdAt: { $gte: Date; $lte: Date } }) {
  const [
    registered,
    activePatients,
    appointmentTotal,
    appointmentScheduled,
    appointmentCompleted,
    appointmentNoShow,
    appointmentCancelled,
    dispenseCount,
    laboratoryRequests,
    laboratoryCompleted,
    laboratoryCancelled,
  ] = await Promise.all([
    PatientModel.countDocuments(dateFilter),
    PatientModel.countDocuments({ ...dateFilter, status: "Active" }),
    AppointmentModel.countDocuments(dateFilter),
    AppointmentModel.countDocuments({ ...dateFilter, status: "Scheduled" }),
    AppointmentModel.countDocuments({ ...dateFilter, status: "Completed" }),
    AppointmentModel.countDocuments({ ...dateFilter, status: "No-show" }),
    AppointmentModel.countDocuments({ ...dateFilter, status: "Cancelled" }),
    DispenseModel.countDocuments(dateFilter),
    LaboratoryRequestModel.countDocuments(dateFilter),
    LaboratoryRequestModel.countDocuments({ ...dateFilter, status: "Completed" }),
    LaboratoryRequestModel.countDocuments({ ...dateFilter, status: "Cancelled" }),
  ]);
  const dispenseQuantities = await DispenseModel.aggregate<{ _id: null; total: number }>([
    { $match: dateFilter },
    { $group: { _id: null, total: { $sum: "$quantity" } } },
  ]);
  return {
    registered,
    activePatients,
    appointmentTotal,
    appointmentScheduled,
    appointmentCompleted,
    appointmentNoShow,
    appointmentCancelled,
    dispenseCount,
    dispensedUnits: dispenseQuantities[0]?.total ?? 0,
    laboratoryRequests,
    laboratoryCompleted,
    laboratoryCancelled,
  };
}

async function getFinancialMetrics(dateFilter: { createdAt: { $gte: Date; $lte: Date } }) {
  const [invoiceTotals, paymentTotals, outstandingTotals, payments] = await Promise.all([
    InvoiceModel.aggregate<{ _id: string; amountMinor: number }>([
      { $match: { createdAt: dateFilter.createdAt, status: { $ne: "Void" } } },
      { $group: { _id: "$currency", amountMinor: { $sum: "$totalMinor" } } },
    ]),
    PaymentModel.aggregate<{ _id: string; amountMinor: number }>([
      { $match: { receivedAt: dateFilter.createdAt } },
      { $group: { _id: "$currency", amountMinor: { $sum: "$amountMinor" } } },
    ]),
    InvoiceModel.aggregate<{ _id: string; amountMinor: number }>([
      { $match: { createdAt: dateFilter.createdAt, status: { $in: ["Issued", "Partially Paid"] } } },
      { $group: { _id: "$currency", amountMinor: { $sum: "$outstandingMinor" } } },
    ]),
    PaymentModel.find({ receivedAt: dateFilter.createdAt })
      .select("amountMinor currency allocations")
      .lean<Array<{ amountMinor: number; currency: string; allocations: Array<{ amountMinor: number }> }>>()
      .exec(),
  ]);
  const recorded = sumByCurrency(payments.map((item) => ({
    currency: item.currency,
    amountMinor: item.amountMinor,
  })));
  const allocated = sumByCurrency(payments.flatMap((item) =>
    item.allocations.map((allocation) => ({
      currency: item.currency,
      amountMinor: allocation.amountMinor,
    }))
  ));
  return {
    invoicedMinorByCurrency: Object.fromEntries(invoiceTotals.map((item) => [item._id, item.amountMinor])),
    paidMinorByCurrency: Object.fromEntries(paymentTotals.map((item) => [item._id, item.amountMinor])),
    outstandingMinorByCurrency: Object.fromEntries(outstandingTotals.map((item) => [item._id, item.amountMinor])),
    paymentCount: payments.length,
    recordedPaidMinorByCurrency: recorded,
    allocatedPaidMinorByCurrency: allocated,
  };
}

export async function getManagementReport(
  input: unknown,
  actor: CurrentUser
): Promise<ReportingResult<ManagementReportResponse>> {
  const parsed = ReportRangeSchema.safeParse(input ?? {});
  if (!parsed.success) return failure("VALIDATION", "Report filters are invalid.");
  const from = parsed.data.from ? new Date(parsed.data.from) : new Date("1970-01-01T00:00:00.000Z");
  const to = parsed.data.to ? new Date(parsed.data.to) : new Date();
  const category = parsed.data.category;
  const requestedOperational = category !== "financial";
  const requestedFinancial = category === "financial" || category === undefined;
  const canReadOperational = requestedOperational && await authorizeReport(actor, false);
  const canReadFinancial = requestedFinancial && await authorizeReport(actor, true);
  if (!canReadOperational && !canReadFinancial) {
    return failure("FORBIDDEN", "Report access is required.");
  }

  const dateFilter = { createdAt: { $gte: from, $lte: to } };
  const operational = canReadOperational
    ? await getOperationalMetrics(dateFilter)
    : null;
  const financial = canReadFinancial
    ? await getFinancialMetrics(dateFilter)
    : null;

  const reconciles =
    financial
      ? reconcilesCurrencyTotals(
          financial.recordedPaidMinorByCurrency,
          financial.allocatedPaidMinorByCurrency
        )
      : true;

  return {
    success: true,
    value: {
      from: from.toISOString(),
      to: to.toISOString(),
      patientRegistration: {
        registered: operational?.registered ?? 0,
        active: operational?.activePatients ?? 0,
      },
      appointments: {
        total: operational?.appointmentTotal ?? 0,
        scheduled: operational?.appointmentScheduled ?? 0,
        completed: operational?.appointmentCompleted ?? 0,
        noShow: operational?.appointmentNoShow ?? 0,
        cancelled: operational?.appointmentCancelled ?? 0,
      },
      pharmacy: {
        dispenses: operational?.dispenseCount ?? 0,
        dispensedUnits: operational?.dispensedUnits ?? 0,
      },
      laboratory: {
        requests: operational?.laboratoryRequests ?? 0,
        completed: operational?.laboratoryCompleted ?? 0,
        cancelled: operational?.laboratoryCancelled ?? 0,
      },
      financial: {
        invoicedMinorByCurrency: financial?.invoicedMinorByCurrency ?? {},
        paidMinorByCurrency: financial?.paidMinorByCurrency ?? {},
        outstandingMinorByCurrency: financial?.outstandingMinorByCurrency ?? {},
        paymentCount: financial?.paymentCount ?? 0,
      },
      reconciliation: {
        recordedPaidMinorByCurrency: financial?.recordedPaidMinorByCurrency ?? {},
        allocatedPaidMinorByCurrency: financial?.allocatedPaidMinorByCurrency ?? {},
        reconciles,
      },
    },
  };
}
