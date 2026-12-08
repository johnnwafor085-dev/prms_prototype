import mongoose, { ClientSession, Types } from "mongoose";
import { connectToDatabase } from "@/lib/mongodb";
import {
  AppointmentActor,
  AppointmentOperation,
  isAppointmentRoleAllowed,
} from "@/lib/appointmentAuthorization";
import AppointmentModel from "@/models/Appointment";
import PatientModel from "@/models/Patient";
import UserModel from "@/models/User";
import { UserRole } from "@/types";
import {
  APPOINTMENT_SLOT_BLOCKING_STATUSES,
  AppointmentCancelSchema,
  AppointmentCreateSchema,
  AppointmentDoctorOption,
  AppointmentHistoryResponse,
  AppointmentIdSchema,
  AppointmentListQuery,
  AppointmentListQuerySchema,
  AppointmentResponse,
  AppointmentRescheduleSchema,
  AppointmentScheduleResponse,
  AppointmentStatus,
  AppointmentStatusUpdateSchema,
} from "@/types/appointment";
import { generateAppointmentId } from "@/utils/generateAppointmentId";

export type AppointmentFailureReason =
  | "VALIDATION"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "SERVER_ERROR";

export interface AppointmentFailure {
  success: false;
  reason: AppointmentFailureReason;
  message: string;
  fieldErrors?: Record<string, string[]>;
}

export type AppointmentResult =
  | { success: true; appointment: AppointmentResponse }
  | AppointmentFailure;

export type AppointmentListResult =
  | { success: true; appointments: AppointmentResponse[] }
  | AppointmentFailure;

export type AppointmentDoctorsResult =
  | { success: true; doctors: AppointmentDoctorOption[] }
  | AppointmentFailure;

export interface AppointmentUser {
  id: string;
  username: string;
  role: UserRole;
  isActive?: boolean;
}

export interface AppointmentHistoryRecord {
  type: "RESCHEDULED" | "CANCELLED";
  actorName: string;
  timestamp: Date;
  previous: {
    startsAt: Date;
    endsAt: Date;
    durationMinutes: number;
    status: "Scheduled" | "Cancelled";
  };
  next: {
    startsAt: Date;
    endsAt: Date;
    durationMinutes: number;
    status: "Scheduled" | "Cancelled";
  };
  cancellationReason?: string;
}

export interface AppointmentRecord {
  appointmentId: string;
  patientObjectId: string;
  patientId: string;
  patientName: string;
  doctorObjectId: string;
  doctorName: string;
  startsAt: Date;
  endsAt: Date;
  durationMinutes: number;
  status: AppointmentStatus;
  revision: number;
  history: AppointmentHistoryRecord[];
}

export type AppointmentTransactionOutcome =
  | { kind: "SUCCESS"; appointment: AppointmentRecord }
  | {
      kind:
        | "NOT_FOUND"
        | "PATIENT_NOT_FOUND"
        | "INACTIVE_PATIENT"
        | "INVALID_DOCTOR"
        | "FORBIDDEN"
        | "CONFLICT"
        | "SLOT_TAKEN";
    };

export interface AppointmentStore {
  connect(): Promise<void>;
  findUserById(userId: string): Promise<AppointmentUser | null>;
  listAppointments(
    query: AppointmentListQuery,
    doctorId?: string
  ): Promise<AppointmentRecord[]>;
  findAppointmentById(appointmentId: string): Promise<AppointmentRecord | null>;
  listDoctors(): Promise<AppointmentDoctorOption[]>;
  createTransactional(input: {
    patientId: string;
    doctorId: string;
    actor: AppointmentActor;
    startsAt: Date;
    endsAt: Date;
    durationMinutes: number;
  }): Promise<AppointmentTransactionOutcome>;
  rescheduleTransactional(input: {
    appointmentId: string;
    expectedRevision: number;
    actor: AppointmentActor;
    startsAt: Date;
    endsAt: Date;
    durationMinutes: number;
  }): Promise<AppointmentTransactionOutcome>;
  cancelTransactional(input: {
    appointmentId: string;
    expectedRevision: number;
    actor: AppointmentActor;
    cancellationReason: string;
  }): Promise<AppointmentTransactionOutcome>;
  updateStatusTransactional(input: {
    appointmentId: string;
    expectedRevision: number;
    actor: AppointmentActor;
    status: "Completed" | "No-show";
  }): Promise<AppointmentTransactionOutcome>;
}

interface StoredAppointment {
  appointmentId: string;
  patient: Types.ObjectId;
  doctor: Types.ObjectId;
  startsAt: Date;
  endsAt: Date;
  durationMinutes: number;
  status: AppointmentStatus;
  revision: number;
  history: Array<{
    type: "RESCHEDULED" | "CANCELLED";
    actor: Types.ObjectId;
    actorName: string;
    timestamp: Date;
    previous: AppointmentHistoryRecord["previous"];
    next: AppointmentHistoryRecord["next"];
    cancellationReason?: string;
  }>;
}

interface StoredPatientSummary {
  _id: Types.ObjectId;
  patientId: string;
  firstName: string;
  lastName: string;
  status?: "Active" | "Inactive";
}

interface StoredUserSummary {
  _id: Types.ObjectId;
  username: string;
  role: UserRole;
  isActive?: boolean;
}

function mapHistory(history: StoredAppointment["history"]): AppointmentHistoryRecord[] {
  return history.map((entry) => ({
    type: entry.type,
    actorName: entry.actorName,
    timestamp: entry.timestamp,
    previous: entry.previous,
    next: entry.next,
    cancellationReason: entry.cancellationReason,
  }));
}

function mapStoredAppointment(
  appointment: StoredAppointment,
  patient: StoredPatientSummary | undefined,
  doctor: StoredUserSummary | undefined
): AppointmentRecord {
  return {
    appointmentId: appointment.appointmentId,
    patientObjectId: String(appointment.patient),
    patientId: patient?.patientId ?? "Unavailable",
    patientName: patient
      ? `${patient.firstName} ${patient.lastName}`
      : "Patient record unavailable",
    doctorObjectId: String(appointment.doctor),
    doctorName: doctor?.username ?? "Doctor account unavailable",
    startsAt: appointment.startsAt,
    endsAt: appointment.endsAt,
    durationMinutes: appointment.durationMinutes,
    status: appointment.status,
    revision: appointment.revision,
    history: mapHistory(appointment.history),
  };
}

async function resolveAppointments(
  appointments: StoredAppointment[]
): Promise<AppointmentRecord[]> {
  const patientIds = [...new Set(appointments.map((item) => String(item.patient)))];
  const doctorIds = [...new Set(appointments.map((item) => String(item.doctor)))];
  const [patients, doctors] = await Promise.all([
    PatientModel.find({ _id: { $in: patientIds } })
      .select("_id patientId firstName lastName status")
      .lean<StoredPatientSummary[]>()
      .exec(),
    UserModel.find({ _id: { $in: doctorIds } })
      .select("_id username role")
      .lean<StoredUserSummary[]>()
      .exec(),
  ]);
  const patientById = new Map(patients.map((patient) => [String(patient._id), patient]));
  const doctorById = new Map(doctors.map((doctor) => [String(doctor._id), doctor]));

  return appointments.map((appointment) =>
    mapStoredAppointment(
      appointment,
      patientById.get(String(appointment.patient)),
      doctorById.get(String(appointment.doctor))
    )
  );
}

async function findTransactionUser(
  session: ClientSession,
  actor: AppointmentActor,
  requiredRole: UserRole
): Promise<StoredUserSummary | null> {
  if (!Types.ObjectId.isValid(actor.userId) || actor.role !== requiredRole) {
    return null;
  }
  const user = await UserModel.findById(actor.userId)
    .select("_id username role isActive")
    .session(session)
    .lean<StoredUserSummary>()
    .exec();
  if (!user || user.role !== requiredRole || user.isActive === false) return null;
  return user;
}

async function lockDoctorSchedule(
  doctorId: Types.ObjectId,
  session: ClientSession
): Promise<boolean> {
  const doctor = await UserModel.findOneAndUpdate(
    { _id: doctorId, role: UserRole.DOCTOR, isActive: { $ne: false } },
    { $inc: { appointmentScheduleVersion: 1 } },
    { new: true, session, runValidators: true }
  )
    .select("_id")
    .lean<{ _id: Types.ObjectId }>()
    .exec();
  return doctor !== null;
}

function hasSlotConflict(
  doctorId: Types.ObjectId,
  startsAt: Date,
  endsAt: Date,
  session: ClientSession,
  excludingAppointmentId?: string
): Promise<StoredAppointment | null> {
  const filter: Record<string, unknown> = {
    doctor: doctorId,
    status: { $in: APPOINTMENT_SLOT_BLOCKING_STATUSES },
    startsAt: { $lt: endsAt },
    endsAt: { $gt: startsAt },
  };
  if (excludingAppointmentId) filter.appointmentId = { $ne: excludingAppointmentId };
  return AppointmentModel.findOne(filter)
    .select("appointmentId")
    .session(session)
    .lean<StoredAppointment>()
    .exec();
}

async function findTransactionReferences(
  appointment: StoredAppointment,
  session: ClientSession
): Promise<{ patient: StoredPatientSummary | null; doctor: StoredUserSummary | null }> {
  const [patient, doctor] = await Promise.all([
    PatientModel.findById(appointment.patient)
      .select("_id patientId firstName lastName status")
      .session(session)
      .lean<StoredPatientSummary>()
      .exec(),
    UserModel.findById(appointment.doctor)
      .select("_id username role")
      .session(session)
      .lean<StoredUserSummary>()
      .exec(),
  ]);
  return { patient, doctor };
}

function recordFromTransaction(
  appointment: StoredAppointment,
  patient: StoredPatientSummary | null,
  doctor: StoredUserSummary | null
): AppointmentRecord {
  return mapStoredAppointment(appointment, patient ?? undefined, doctor ?? undefined);
}

async function executeTransaction<T>(
  work: (session: ClientSession) => Promise<T>
): Promise<T> {
  const session = await mongoose.startSession();
  let outcome: T | undefined;
  try {
    await session.withTransaction(async () => {
      outcome = await work(session);
    });
    if (outcome === undefined) {
      throw new Error("Appointment transaction completed without a result.");
    }
    return outcome;
  } finally {
    await session.endSession();
  }
}

const mongoStore: AppointmentStore = {
  async connect() {
    await connectToDatabase();
  },

  async findUserById(userId) {
    if (!Types.ObjectId.isValid(userId)) return null;
    const user = await UserModel.findById(userId)
      .select("_id username role isActive")
      .lean<StoredUserSummary>()
      .exec();
    if (!user) return null;
    return {
      id: String(user._id),
      username: user.username,
      role: user.role,
      isActive: user.isActive,
    };
  },

  async listAppointments(query, doctorId) {
    const filter: Record<string, unknown> = {};
    if (doctorId) filter.doctor = new Types.ObjectId(doctorId);
    if (query.status) filter.status = query.status;
    if (query.date) {
      const start = new Date(`${query.date}T00:00:00.000Z`);
      const nextDay = new Date(start.getTime() + 24 * 60 * 60 * 1_000);
      filter.startsAt = { $gte: start, $lt: nextDay };
    }
    const appointments = await AppointmentModel.find(filter)
      .sort({ startsAt: 1, appointmentId: 1 })
      .lean<StoredAppointment[]>()
      .exec();
    return resolveAppointments(appointments);
  },

  async findAppointmentById(appointmentId) {
    const appointment = await AppointmentModel.findOne({ appointmentId })
      .lean<StoredAppointment>()
      .exec();
    if (!appointment) return null;
    const [record] = await resolveAppointments([appointment]);
    return record;
  },

  async listDoctors() {
    const doctors = await UserModel.find({
      role: UserRole.DOCTOR,
      isActive: { $ne: false },
    })
      .select("_id username")
      .sort({ username: 1 })
      .lean<Array<{ _id: Types.ObjectId; username: string }>>()
      .exec();
    return doctors.map((doctor) => ({
      id: String(doctor._id),
      username: doctor.username,
    }));
  },

  async createTransactional(input) {
    return executeTransaction(async (session) => {
      const actor = await findTransactionUser(session, input.actor, UserRole.RECEPTIONIST);
      if (!actor) return { kind: "FORBIDDEN" };

      const patient = await PatientModel.findOne({ patientId: input.patientId })
        .select("_id patientId firstName lastName status")
        .session(session)
        .lean<StoredPatientSummary>()
        .exec();
      if (!patient) return { kind: "PATIENT_NOT_FOUND" };
      if (patient.status === "Inactive") return { kind: "INACTIVE_PATIENT" };

      if (!Types.ObjectId.isValid(input.doctorId)) return { kind: "INVALID_DOCTOR" };
      const doctor = await UserModel.findById(input.doctorId)
        .select("_id username role")
        .session(session)
        .lean<StoredUserSummary>()
        .exec();
      if (!doctor || doctor.role !== UserRole.DOCTOR) {
        return { kind: "INVALID_DOCTOR" };
      }

      const fencedPatient = await PatientModel.findOneAndUpdate(
        { _id: patient._id },
        { $inc: { appointmentReferenceWriteVersion: 1 } },
        { new: true, session, runValidators: true }
      )
        .select("_id")
        .lean<{ _id: Types.ObjectId }>()
        .exec();
      if (!fencedPatient) return { kind: "PATIENT_NOT_FOUND" };

      if (!(await lockDoctorSchedule(doctor._id, session))) {
        return { kind: "INVALID_DOCTOR" };
      }
      if (await hasSlotConflict(doctor._id, input.startsAt, input.endsAt, session)) {
        return { kind: "SLOT_TAKEN" };
      }

      const [created] = await AppointmentModel.create(
        [{
          appointmentId: generateAppointmentId(),
          patient: patient._id,
          doctor: doctor._id,
          createdBy: actor._id,
          startsAt: input.startsAt,
          endsAt: input.endsAt,
          durationMinutes: input.durationMinutes,
          status: "Scheduled",
          revision: 0,
          history: [],
        }],
        { session }
      );
      return {
        kind: "SUCCESS",
        appointment: recordFromTransaction(
          {
            appointmentId: created.appointmentId,
            patient: created.patient,
            doctor: created.doctor,
            startsAt: created.startsAt,
            endsAt: created.endsAt,
            durationMinutes: created.durationMinutes,
            status: created.status,
            revision: created.revision,
            history: [],
          },
          patient,
          doctor
        ),
      };
    });
  },

  async rescheduleTransactional(input) {
    return executeTransaction(async (session) => {
      const actor = await findTransactionUser(session, input.actor, UserRole.RECEPTIONIST);
      if (!actor) return { kind: "FORBIDDEN" };

      const current = await AppointmentModel.findOne({
        appointmentId: input.appointmentId,
      })
        .session(session)
        .lean<StoredAppointment>()
        .exec();
      if (!current) return { kind: "NOT_FOUND" };
      if (
        current.status !== "Scheduled" ||
        current.revision !== input.expectedRevision
      ) {
        return { kind: "CONFLICT" };
      }
      const { patient, doctor } = await findTransactionReferences(current, session);
      if (!doctor || doctor.role !== UserRole.DOCTOR) return { kind: "INVALID_DOCTOR" };
      if (!(await lockDoctorSchedule(current.doctor, session))) {
        return { kind: "INVALID_DOCTOR" };
      }
      if (
        await hasSlotConflict(
          current.doctor,
          input.startsAt,
          input.endsAt,
          session,
          input.appointmentId
        )
      ) {
        return { kind: "SLOT_TAKEN" };
      }

      const now = new Date();
      const updated = await AppointmentModel.findOneAndUpdate(
        {
          appointmentId: input.appointmentId,
          status: "Scheduled",
          revision: input.expectedRevision,
        },
        {
          $set: {
            startsAt: input.startsAt,
            endsAt: input.endsAt,
            durationMinutes: input.durationMinutes,
          },
          $inc: { revision: 1 },
          $push: {
            history: {
              type: "RESCHEDULED",
              actor: actor._id,
              actorName: actor.username,
              timestamp: now,
              previous: {
                startsAt: current.startsAt,
                endsAt: current.endsAt,
                durationMinutes: current.durationMinutes,
                status: "Scheduled",
              },
              next: {
                startsAt: input.startsAt,
                endsAt: input.endsAt,
                durationMinutes: input.durationMinutes,
                status: "Scheduled",
              },
            },
          },
        },
        { new: true, session, runValidators: true }
      )
        .lean<StoredAppointment>()
        .exec();
      if (!updated) return { kind: "CONFLICT" };
      return {
        kind: "SUCCESS",
        appointment: recordFromTransaction(updated, patient, doctor),
      };
    });
  },

  async cancelTransactional(input) {
    return executeTransaction(async (session) => {
      const actor = await findTransactionUser(session, input.actor, UserRole.RECEPTIONIST);
      if (!actor) return { kind: "FORBIDDEN" };

      const current = await AppointmentModel.findOne({
        appointmentId: input.appointmentId,
      })
        .session(session)
        .lean<StoredAppointment>()
        .exec();
      if (!current) return { kind: "NOT_FOUND" };
      if (
        current.status !== "Scheduled" ||
        current.revision !== input.expectedRevision
      ) {
        return { kind: "CONFLICT" };
      }
      const { patient, doctor } = await findTransactionReferences(current, session);
      if (!doctor || doctor.role !== UserRole.DOCTOR) return { kind: "INVALID_DOCTOR" };
      if (!(await lockDoctorSchedule(current.doctor, session))) {
        return { kind: "INVALID_DOCTOR" };
      }

      const updated = await AppointmentModel.findOneAndUpdate(
        {
          appointmentId: input.appointmentId,
          status: "Scheduled",
          revision: input.expectedRevision,
        },
        {
          $set: { status: "Cancelled" },
          $inc: { revision: 1 },
          $push: {
            history: {
              type: "CANCELLED",
              actor: actor._id,
              actorName: actor.username,
              timestamp: new Date(),
              cancellationReason: input.cancellationReason,
              previous: {
                startsAt: current.startsAt,
                endsAt: current.endsAt,
                durationMinutes: current.durationMinutes,
                status: "Scheduled",
              },
              next: {
                startsAt: current.startsAt,
                endsAt: current.endsAt,
                durationMinutes: current.durationMinutes,
                status: "Cancelled",
              },
            },
          },
        },
        { new: true, session, runValidators: true }
      )
        .lean<StoredAppointment>()
        .exec();
      if (!updated) return { kind: "CONFLICT" };
      return {
        kind: "SUCCESS",
        appointment: recordFromTransaction(updated, patient, doctor),
      };
    });
  },

  async updateStatusTransactional(input) {
    return executeTransaction(async (session) => {
      const actor = await findTransactionUser(session, input.actor, UserRole.DOCTOR);
      if (!actor) return { kind: "FORBIDDEN" };

      const current = await AppointmentModel.findOne({
        appointmentId: input.appointmentId,
      })
        .session(session)
        .lean<StoredAppointment>()
        .exec();
      if (!current) return { kind: "NOT_FOUND" };
      if (String(current.doctor) !== String(actor._id)) return { kind: "FORBIDDEN" };
      if (
        current.status !== "Scheduled" ||
        current.revision !== input.expectedRevision
      ) {
        return { kind: "CONFLICT" };
      }
      const { patient, doctor } = await findTransactionReferences(current, session);
      if (!doctor || doctor.role !== UserRole.DOCTOR) return { kind: "INVALID_DOCTOR" };

      const updated = await AppointmentModel.findOneAndUpdate(
        {
          appointmentId: input.appointmentId,
          doctor: actor._id,
          status: "Scheduled",
          revision: input.expectedRevision,
        },
        { $set: { status: input.status }, $inc: { revision: 1 } },
        { new: true, session, runValidators: true }
      )
        .lean<StoredAppointment>()
        .exec();
      if (!updated) return { kind: "CONFLICT" };
      return {
        kind: "SUCCESS",
        appointment: recordFromTransaction(updated, patient, doctor),
      };
    });
  },
};

function failure(
  reason: AppointmentFailureReason,
  message: string,
  fieldErrors?: Record<string, string[]>
): AppointmentFailure {
  return { success: false, reason, message, fieldErrors };
}

function issuesToFieldErrors(
  issues: Array<{ path: PropertyKey[]; message: string }>
): Record<string, string[]> {
  const errors: Record<string, string[]> = {};
  for (const issue of issues) {
    const field = issue.path[0];
    if (typeof field !== "string") continue;
    errors[field] = [...(errors[field] ?? []), issue.message];
  }
  return errors;
}

function toScheduleResponse(
  schedule: AppointmentHistoryRecord["previous"]
): AppointmentScheduleResponse {
  return {
    startAt: schedule.startsAt.toISOString(),
    endAt: schedule.endsAt.toISOString(),
    durationMinutes: schedule.durationMinutes,
    status: schedule.status,
  };
}

function toHistoryResponse(
  entry: AppointmentHistoryRecord
): AppointmentHistoryResponse {
  return {
    type: entry.type,
    actorName: entry.actorName,
    timestamp: entry.timestamp.toISOString(),
    previous: toScheduleResponse(entry.previous),
    next: toScheduleResponse(entry.next),
    cancellationReason: entry.cancellationReason,
  };
}

export function toAppointmentResponse(
  appointment: AppointmentRecord
): AppointmentResponse {
  return {
    appointmentId: appointment.appointmentId,
    patient: {
      patientId: appointment.patientId,
      displayName: appointment.patientName,
    },
    doctorName: appointment.doctorName,
    startAt: appointment.startsAt.toISOString(),
    endAt: appointment.endsAt.toISOString(),
    durationMinutes: appointment.durationMinutes,
    status: appointment.status,
    revision: appointment.revision,
    history: appointment.history.map(toHistoryResponse),
  };
}

async function authorizeServiceActor(
  actor: AppointmentActor,
  operation: AppointmentOperation,
  store: AppointmentStore
): Promise<AppointmentUser | null> {
  if (!isAppointmentRoleAllowed(actor.role, operation)) return null;
  await store.connect();
  const user = await store.findUserById(actor.userId);
  if (!user || user.role !== actor.role || user.isActive === false) return null;
  return user;
}

function toStartsAt(appointmentDate: string, startTime: string): Date {
  return new Date(`${appointmentDate}T${startTime}:00.000Z`);
}

function mapTransactionFailure(
  kind: Exclude<AppointmentTransactionOutcome["kind"], "SUCCESS">
): AppointmentFailure {
  switch (kind) {
    case "NOT_FOUND":
    case "PATIENT_NOT_FOUND":
      return failure("NOT_FOUND", "The requested patient or appointment was not found.");
    case "INACTIVE_PATIENT":
      return failure("CONFLICT", "Inactive patients cannot be scheduled.");
    case "INVALID_DOCTOR":
      return failure("VALIDATION", "Select an existing Doctor account.");
    case "FORBIDDEN":
      return failure("FORBIDDEN", "You are not authorized to perform this operation.");
    case "SLOT_TAKEN":
      return failure("CONFLICT", "The selected Doctor already has an overlapping appointment.");
    case "CONFLICT":
      return failure("CONFLICT", "The appointment changed or is no longer Scheduled. Reload and try again.");
  }
}

function parseAppointmentId(appointmentId: string): AppointmentFailure | null {
  if (AppointmentIdSchema.safeParse(appointmentId).success) return null;
  return failure("VALIDATION", "Appointment ID is invalid.");
}

export async function getAppointments(
  actor: AppointmentActor,
  query: unknown = {},
  store: AppointmentStore = mongoStore
): Promise<AppointmentListResult> {
  const parsed = AppointmentListQuerySchema.safeParse(query);
  if (!parsed.success) {
    return failure(
      "VALIDATION",
      "Invalid appointment search parameters.",
      issuesToFieldErrors(parsed.error.issues)
    );
  }

  try {
    const user = await authorizeServiceActor(actor, "list", store);
    if (!user) return failure("FORBIDDEN", "You are not authorized to view appointments.");
    const doctorId = user.role === UserRole.DOCTOR ? user.id : undefined;
    const appointments = await store.listAppointments(parsed.data, doctorId);
    return { success: true, appointments: appointments.map(toAppointmentResponse) };
  } catch (error) {
    console.error("[getAppointments]", error);
    return failure("SERVER_ERROR", "Unable to retrieve appointments.");
  }
}

export async function getAssignableDoctors(
  actor: AppointmentActor,
  store: AppointmentStore = mongoStore
): Promise<AppointmentDoctorsResult> {
  try {
    const user = await authorizeServiceActor(actor, "listDoctors", store);
    if (!user) return failure("FORBIDDEN", "You are not authorized to view Doctor options.");
    return { success: true, doctors: await store.listDoctors() };
  } catch (error) {
    console.error("[getAssignableDoctors]", error);
    return failure("SERVER_ERROR", "Unable to retrieve Doctor options.");
  }
}

export async function createAppointment(
  input: unknown,
  actor: AppointmentActor,
  store: AppointmentStore = mongoStore
): Promise<AppointmentResult> {
  const parsed = AppointmentCreateSchema.safeParse(input);
  if (!parsed.success) {
    return failure(
      "VALIDATION",
      "Please correct the appointment details.",
      issuesToFieldErrors(parsed.error.issues)
    );
  }

  try {
    const user = await authorizeServiceActor(actor, "create", store);
    if (!user) return failure("FORBIDDEN", "Only Receptionists may create appointments.");
    const startsAt = toStartsAt(parsed.data.appointmentDate, parsed.data.startTime);
    const endsAt = new Date(startsAt.getTime() + parsed.data.durationMinutes * 60_000);
    const outcome = await store.createTransactional({
      patientId: parsed.data.patientId,
      doctorId: parsed.data.doctorId,
      actor,
      startsAt,
      endsAt,
      durationMinutes: parsed.data.durationMinutes,
    });
    if (outcome.kind !== "SUCCESS") return mapTransactionFailure(outcome.kind);
    return { success: true, appointment: toAppointmentResponse(outcome.appointment) };
  } catch (error) {
    console.error("[createAppointment]", error);
    return failure("SERVER_ERROR", "Unable to create the appointment.");
  }
}

export async function rescheduleAppointment(
  appointmentId: string,
  input: unknown,
  actor: AppointmentActor,
  store: AppointmentStore = mongoStore
): Promise<AppointmentResult> {
  const invalidId = parseAppointmentId(appointmentId);
  if (invalidId) return invalidId;
  const parsed = AppointmentRescheduleSchema.safeParse(input);
  if (!parsed.success) {
    return failure(
      "VALIDATION",
      "Please correct the reschedule details.",
      issuesToFieldErrors(parsed.error.issues)
    );
  }

  try {
    const user = await authorizeServiceActor(actor, "reschedule", store);
    if (!user) return failure("FORBIDDEN", "Only Receptionists may reschedule appointments.");
    const current = await store.findAppointmentById(appointmentId);
    if (!current) return failure("NOT_FOUND", "Appointment not found.");
    if (current.status !== "Scheduled" || current.revision !== parsed.data.expectedRevision) {
      return failure("CONFLICT", "The appointment changed or is no longer Scheduled. Reload and try again.");
    }
    const startsAt = toStartsAt(parsed.data.appointmentDate, parsed.data.startTime);
    const endsAt = new Date(startsAt.getTime() + parsed.data.durationMinutes * 60_000);
    const outcome = await store.rescheduleTransactional({
      appointmentId,
      expectedRevision: parsed.data.expectedRevision,
      actor,
      startsAt,
      endsAt,
      durationMinutes: parsed.data.durationMinutes,
    });
    if (outcome.kind !== "SUCCESS") return mapTransactionFailure(outcome.kind);
    return { success: true, appointment: toAppointmentResponse(outcome.appointment) };
  } catch (error) {
    console.error("[rescheduleAppointment]", error);
    return failure("SERVER_ERROR", "Unable to reschedule the appointment.");
  }
}

export async function cancelAppointment(
  appointmentId: string,
  input: unknown,
  actor: AppointmentActor,
  store: AppointmentStore = mongoStore
): Promise<AppointmentResult> {
  const invalidId = parseAppointmentId(appointmentId);
  if (invalidId) return invalidId;
  const parsed = AppointmentCancelSchema.safeParse(input);
  if (!parsed.success) {
    return failure(
      "VALIDATION",
      "Please provide a cancellation reason.",
      issuesToFieldErrors(parsed.error.issues)
    );
  }

  try {
    const user = await authorizeServiceActor(actor, "cancel", store);
    if (!user) return failure("FORBIDDEN", "Only Receptionists may cancel appointments.");
    const current = await store.findAppointmentById(appointmentId);
    if (!current) return failure("NOT_FOUND", "Appointment not found.");
    if (current.status !== "Scheduled" || current.revision !== parsed.data.expectedRevision) {
      return failure("CONFLICT", "The appointment changed or is no longer Scheduled. Reload and try again.");
    }
    const outcome = await store.cancelTransactional({
      appointmentId,
      expectedRevision: parsed.data.expectedRevision,
      actor,
      cancellationReason: parsed.data.cancellationReason,
    });
    if (outcome.kind !== "SUCCESS") return mapTransactionFailure(outcome.kind);
    return { success: true, appointment: toAppointmentResponse(outcome.appointment) };
  } catch (error) {
    console.error("[cancelAppointment]", error);
    return failure("SERVER_ERROR", "Unable to cancel the appointment.");
  }
}

export async function updateAppointmentStatus(
  appointmentId: string,
  input: unknown,
  actor: AppointmentActor,
  store: AppointmentStore = mongoStore
): Promise<AppointmentResult> {
  const invalidId = parseAppointmentId(appointmentId);
  if (invalidId) return invalidId;
  const parsed = AppointmentStatusUpdateSchema.safeParse(input);
  if (!parsed.success) {
    return failure(
      "VALIDATION",
      "Only Completed or No-show may be selected.",
      issuesToFieldErrors(parsed.error.issues)
    );
  }

  try {
    const user = await authorizeServiceActor(actor, "updateStatus", store);
    if (!user) return failure("FORBIDDEN", "Only Doctors may update appointment status.");
    const current = await store.findAppointmentById(appointmentId);
    if (!current) return failure("NOT_FOUND", "Appointment not found.");
    if (current.doctorObjectId !== user.id) {
      return failure("FORBIDDEN", "Doctors may update only their own appointments.");
    }
    if (current.status !== "Scheduled" || current.revision !== parsed.data.expectedRevision) {
      return failure("CONFLICT", "The appointment changed or is no longer Scheduled. Reload and try again.");
    }
    const outcome = await store.updateStatusTransactional({
      appointmentId,
      expectedRevision: parsed.data.expectedRevision,
      actor,
      status: parsed.data.status,
    });
    if (outcome.kind !== "SUCCESS") return mapTransactionFailure(outcome.kind);
    return { success: true, appointment: toAppointmentResponse(outcome.appointment) };
  } catch (error) {
    console.error("[updateAppointmentStatus]", error);
    return failure("SERVER_ERROR", "Unable to update appointment status.");
  }
}
