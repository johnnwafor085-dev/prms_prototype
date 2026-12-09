import { z } from "zod";

export const ReportRangeSchema = z.object({
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  category: z.enum([
    "patient_registration",
    "appointment_operational",
    "pharmacy",
    "laboratory",
    "financial",
  ]).optional(),
}).strict().refine((value) => {
  if (!value.from || !value.to) return true;
  return new Date(value.from).getTime() <= new Date(value.to).getTime();
});

export type ReportRangeInput = z.infer<typeof ReportRangeSchema>;

export interface ManagementReportResponse {
  from: string;
  to: string;
  patientRegistration: {
    registered: number;
    active: number;
  };
  appointments: {
    total: number;
    scheduled: number;
    completed: number;
    noShow: number;
    cancelled: number;
  };
  pharmacy: {
    dispenses: number;
    dispensedUnits: number;
  };
  laboratory: {
    requests: number;
    completed: number;
    cancelled: number;
  };
  financial: {
    invoicedMinorByCurrency: Record<string, number>;
    paidMinorByCurrency: Record<string, number>;
    outstandingMinorByCurrency: Record<string, number>;
    paymentCount: number;
  };
  reconciliation: {
    recordedPaidMinorByCurrency: Record<string, number>;
    allocatedPaidMinorByCurrency: Record<string, number>;
    reconciles: boolean;
  };
}
