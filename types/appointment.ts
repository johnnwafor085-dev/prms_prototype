import { z } from "zod";

export const APPOINTMENT_STATUS_VALUES = [
  "Scheduled",
  "Completed",
  "No-show",
  "Cancelled",
] as const;

export type AppointmentStatus = (typeof APPOINTMENT_STATUS_VALUES)[number];

export const APPOINTMENT_SLOT_BLOCKING_STATUSES = [
  "Scheduled",
  "Completed",
  "No-show",
] as const satisfies readonly AppointmentStatus[];

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(
  (value) => {
    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  },
  "Enter a valid appointment date."
);

const timeSchema = z.string().regex(
  /^(?:[01]\d|2[0-3]):[0-5]\d$/,
  "Enter a valid 24-hour time in UTC."
);

const durationSchema = z.number().int().min(5).max(480).multipleOf(5);
const expectedRevisionSchema = z.number().int().min(0);
const patientIdSchema = z.string().regex(/^PAT-[A-Z0-9]{6}$/);
const doctorIdSchema = z.string().regex(/^[a-f\d]{24}$/i);

export const AppointmentIdSchema = z.string().regex(/^APT-[A-Za-z0-9_-]{12}$/);

const scheduleFields = {
  appointmentDate: dateSchema,
  startTime: timeSchema,
  durationMinutes: durationSchema,
};

export const AppointmentCreateSchema = z.object({
  patientId: patientIdSchema,
  doctorId: doctorIdSchema,
  ...scheduleFields,
}).strict();

export const AppointmentListQuerySchema = z.object({
  date: dateSchema.optional(),
  status: z.enum(APPOINTMENT_STATUS_VALUES).optional(),
}).strict();

export const AppointmentRescheduleSchema = z.object({
  expectedRevision: expectedRevisionSchema,
  ...scheduleFields,
}).strict();

export const AppointmentCancelSchema = z.object({
  expectedRevision: expectedRevisionSchema,
  cancellationReason: z.string().trim().min(1).max(1_000),
}).strict();

export const AppointmentStatusUpdateSchema = z.object({
  expectedRevision: expectedRevisionSchema,
  status: z.enum(["Completed", "No-show"]),
}).strict();

export type AppointmentCreateInput = z.infer<typeof AppointmentCreateSchema>;
export type AppointmentListQuery = z.infer<typeof AppointmentListQuerySchema>;
export type AppointmentRescheduleInput = z.infer<typeof AppointmentRescheduleSchema>;
export type AppointmentCancelInput = z.infer<typeof AppointmentCancelSchema>;
export type AppointmentStatusUpdateInput = z.infer<
  typeof AppointmentStatusUpdateSchema
>;

export interface AppointmentScheduleResponse {
  startAt: string;
  endAt: string;
  durationMinutes: number;
  status: "Scheduled" | "Cancelled";
}

export interface AppointmentHistoryResponse {
  type: "RESCHEDULED" | "CANCELLED";
  actorName: string;
  timestamp: string;
  previous: AppointmentScheduleResponse;
  next: AppointmentScheduleResponse;
  cancellationReason?: string;
}

export interface AppointmentResponse {
  appointmentId: string;
  patient: {
    patientId: string;
    displayName: string;
  };
  doctorName: string;
  startAt: string;
  endAt: string;
  durationMinutes: number;
  status: AppointmentStatus;
  revision: number;
  history: AppointmentHistoryResponse[];
}

export interface AppointmentDoctorOption {
  id: string;
  username: string;
}
