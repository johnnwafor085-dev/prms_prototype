import { Types } from "mongoose";
import {
  endDemoAwareSession,
  runDemoAwareTransaction,
  startDemoAwareSession,
} from "@/lib/demoAwareTransaction";
import { connectToDatabase } from "@/lib/mongodb";
import { ClinicalEncounterActor } from "@/lib/clinicalEncounterAuthorization";
import ClinicalEncounterModel from "@/models/ClinicalEncounter";
import PatientModel from "@/models/Patient";
import UserModel from "@/models/User";
import {
  ClinicalEncounterCreateSchema,
  ClinicalEncounterIdSchema,
  ClinicalEncounterListQuerySchema,
  ClinicalEncounterResponse,
  ClinicalEncounterStatus,
  ClinicalEncounterUpdateInput,
  ClinicalEncounterUpdateSchema,
} from "@/types/clinicalEncounter";
import { UserRole } from "@/types";
import { isAllowedClinicalEncounterTransition } from "@/utils/clinicalEncounterStatus";
import { generateClinicalEncounterId } from "@/utils/generateClinicalEncounterId";

export type ClinicalEncounterFailureReason =
  | "VALIDATION"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "MIGRATION_REQUIRED"
  | "SERVER_ERROR";

interface ClinicalEncounterFailure {
  success: false;
  reason: ClinicalEncounterFailureReason;
  message: string;
  fieldErrors?: Record<string, string[]>;
}

export type ClinicalEncounterResult =
  | { success: true; encounter: ClinicalEncounterResponse }
  | ClinicalEncounterFailure;

export type ClinicalEncounterListResult =
  | { success: true; encounters: ClinicalEncounterResponse[] }
  | ClinicalEncounterFailure;

export type ClinicalEncounterTransactionResult =
  | { kind: "CREATED"; encounter: ClinicalEncounterRecord }
  | { kind: "NOT_FOUND" }
  | { kind: "FORBIDDEN" }
  | { kind: "SERVER_ERROR" };

export interface ClinicalPatientReference {
  id: string;
  patientId: string;
}

export interface ClinicalUserReference {
  id: string;
  username: string;
  role: UserRole;
  isActive?: boolean;
}

export interface ClinicalEncounterRecord {
  encounterId: string;
  patientObjectId: string;
  patientId: string;
  attendingDoctorObjectId: string;
  attendingDoctorName: string;
  encounterDate: Date;
  status: ClinicalEncounterStatus;
  revision: number | null;
  consultationNoteCount: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface ClinicalEncounterStore {
  connect(): Promise<void>;
  findPatientByPatientId(patientId: string): Promise<ClinicalPatientReference | null>;
  findUserById(userId: string): Promise<ClinicalUserReference | null>;
  createTransactional(input: {
    patientId: string;
    actor: ClinicalEncounterActor;
    encounterDate: Date;
  }): Promise<ClinicalEncounterTransactionResult>;
  findByEncounterId(encounterId: string): Promise<ClinicalEncounterRecord | null>;
  listAll(): Promise<ClinicalEncounterRecord[]>;
  listByPatient(
    patientObjectId: string,
    attendingDoctorObjectId?: string
  ): Promise<ClinicalEncounterRecord[]>;
  listByDoctor(attendingDoctorObjectId: string): Promise<ClinicalEncounterRecord[]>;
  updateOwnedOpen(input: {
    encounterId: string;
    attendingDoctorObjectId: string;
    expectedStatus: ClinicalEncounterStatus;
    expectedRevision: number;
    requiresConsultationNote?: boolean;
    encounterDate?: Date;
    status?: ClinicalEncounterStatus;
  }): Promise<ClinicalEncounterRecord | null>;
}

interface StoredEncounter {
  encounterId: string;
  patient: Types.ObjectId;
  attendingDoctor: Types.ObjectId;
  encounterDate: Date;
  status: ClinicalEncounterStatus;
  revision?: number;
  consultationNotes?: Array<{ noteId: string }>;
  createdAt: Date;
  updatedAt: Date;
}

const mongoStore: ClinicalEncounterStore = {
  async connect() {
    await connectToDatabase();
  },

  async findPatientByPatientId(patientId) {
    const patient = await PatientModel.findOne({ patientId })
      .select("_id patientId")
      .lean<{ _id: Types.ObjectId; patientId: string }>()
      .exec();
    if (!patient) return null;
    return { id: String(patient._id), patientId: patient.patientId };
  },

  async findUserById(userId) {
    if (!Types.ObjectId.isValid(userId)) return null;
    const user = await UserModel.findById(userId)
      .select("_id username role isActive")
      .lean<{ _id: Types.ObjectId; username: string; role: UserRole; isActive?: boolean }>()
      .exec();
    if (!user) return null;
    return {
      id: String(user._id),
      username: user.username,
      role: user.role,
      isActive: user.isActive,
    };
  },

  async createTransactional({ patientId, actor, encounterDate }) {
    await connectToDatabase();
    const session = await startDemoAwareSession();
    let outcome: ClinicalEncounterTransactionResult = { kind: "SERVER_ERROR" };

    try {
      await runDemoAwareTransaction(session, async () => {
        const patient = await PatientModel.findOne({ patientId })
          .select("_id patientId")
          .session(session)
          .lean<{ _id: Types.ObjectId; patientId: string }>()
          .exec();
        if (!patient) {
          outcome = { kind: "NOT_FOUND" };
          return;
        }

        if (!Types.ObjectId.isValid(actor.userId)) {
          outcome = { kind: "FORBIDDEN" };
          return;
        }
        const doctor = await UserModel.findById(actor.userId)
          .select("_id username role isActive")
          .session(session)
          .lean<{ _id: Types.ObjectId; username: string; role: UserRole; isActive?: boolean }>()
          .exec();
        if (
          !doctor ||
          doctor.role !== UserRole.DOCTOR ||
          doctor.isActive === false ||
          actor.role !== UserRole.DOCTOR
        ) {
          outcome = { kind: "FORBIDDEN" };
          return;
        }

        const fencedPatient = await PatientModel.findOneAndUpdate(
          { _id: patient._id },
          { $inc: { clinicalEncounterWriteVersion: 1 } },
          { new: true, session, runValidators: true }
        )
          .select("_id")
          .lean<{ _id: Types.ObjectId }>()
          .exec();
        if (!fencedPatient) {
          outcome = { kind: "NOT_FOUND" };
          return;
        }

        const created = await ClinicalEncounterModel.create(
          [{
            encounterId: generateClinicalEncounterId(),
            patient: patient._id,
            attendingDoctor: doctor._id,
            encounterDate,
            status: "Draft",
            revision: 0,
          }],
          { session }
        );
        const document = created[0];

        outcome = {
          kind: "CREATED",
          encounter: {
            encounterId: document.encounterId,
            patientObjectId: String(patient._id),
            patientId: patient.patientId,
            attendingDoctorObjectId: String(doctor._id),
            attendingDoctorName: doctor.username,
            encounterDate: document.encounterDate,
            status: document.status,
            revision: document.revision,
            consultationNoteCount: 0,
            createdAt: document.createdAt,
            updatedAt: document.updatedAt,
          },
        };
      });
      return outcome;
    } catch (error) {
      console.error("[mongoStore.createTransactional]", error);
      return { kind: "SERVER_ERROR" };
    } finally {
      await endDemoAwareSession(session);
    }
  },

  async findByEncounterId(encounterId) {
    const encounter = await ClinicalEncounterModel.findOne({ encounterId })
      .lean<StoredEncounter>()
      .exec();
    if (!encounter) return null;
    const [resolved] = await resolveEncounterReferences([encounter]);
    return resolved;
  },

  async listAll() {
    const encounters = await ClinicalEncounterModel.find({})
      .sort({ encounterDate: -1 })
      .lean<StoredEncounter[]>()
      .exec();
    return resolveEncounterReferences(encounters);
  },

  async listByPatient(patientObjectId, attendingDoctorObjectId) {
    const filter: Record<string, Types.ObjectId> = {
      patient: new Types.ObjectId(patientObjectId),
    };
    if (attendingDoctorObjectId) {
      filter.attendingDoctor = new Types.ObjectId(attendingDoctorObjectId);
    }

    const encounters = await ClinicalEncounterModel.find(filter)
      .sort({ encounterDate: -1 })
      .lean<StoredEncounter[]>()
      .exec();
    return resolveEncounterReferences(encounters);
  },

  async listByDoctor(attendingDoctorObjectId) {
    const encounters = await ClinicalEncounterModel.find({
      attendingDoctor: new Types.ObjectId(attendingDoctorObjectId),
    })
      .sort({ encounterDate: -1 })
      .lean<StoredEncounter[]>()
      .exec();
    return resolveEncounterReferences(encounters);
  },

  async updateOwnedOpen({
    encounterId,
    attendingDoctorObjectId,
    expectedStatus,
    expectedRevision,
    requiresConsultationNote,
    encounterDate,
    status,
  }) {
    const updates: {
      encounterDate?: Date;
      status?: ClinicalEncounterStatus;
    } = {};
    if (encounterDate) updates.encounterDate = encounterDate;
    if (status) updates.status = status;

    const filter: Record<string, unknown> = {
      encounterId,
      attendingDoctor: new Types.ObjectId(attendingDoctorObjectId),
      status: expectedStatus,
      revision: expectedRevision,
    };
    if (requiresConsultationNote) {
      filter.consultationNotes = {
        $elemMatch: {
          noteType: { $in: ["Initial", "Progress"] },
          assessment: { $type: "string", $regex: /\S/ },
        },
      };
    }

    const updated = await ClinicalEncounterModel.findOneAndUpdate(
      filter,
      { $set: updates, $inc: { revision: 1 } },
      { new: true, runValidators: true }
    )
      .lean<StoredEncounter>()
      .exec();

    if (!updated) return null;
    const [resolved] = await resolveEncounterReferences([updated]);
    return resolved;
  },
};

async function resolveEncounterReferences(
  encounters: StoredEncounter[]
): Promise<ClinicalEncounterRecord[]> {
  if (encounters.length === 0) return [];

  const patientIds = [...new Set(encounters.map(({ patient }) => String(patient)))];
  const doctorIds = [
    ...new Set(encounters.map(({ attendingDoctor }) => String(attendingDoctor))),
  ];
  const [patients, doctors] = await Promise.all([
    PatientModel.find({ _id: { $in: patientIds } })
      .select("_id patientId")
      .lean<{ _id: Types.ObjectId; patientId: string }[]>()
      .exec(),
    UserModel.find({ _id: { $in: doctorIds } })
      .select("_id username")
      .lean<{ _id: Types.ObjectId; username: string }[]>()
      .exec(),
  ]);
  const patientsById = new Map(
    patients.map((patient) => [String(patient._id), patient.patientId])
  );
  const doctorsById = new Map(
    doctors.map((doctor) => [String(doctor._id), doctor.username])
  );

  return encounters.map((encounter) => {
    const patientObjectId = String(encounter.patient);
    const attendingDoctorObjectId = String(encounter.attendingDoctor);
    const patientId = patientsById.get(patientObjectId);
    const attendingDoctorName = doctorsById.get(attendingDoctorObjectId);
    if (!patientId || !attendingDoctorName) {
      throw new Error("Encounter references a missing patient or doctor.");
    }

    return {
      encounterId: encounter.encounterId,
      patientObjectId,
      patientId,
      attendingDoctorObjectId,
      attendingDoctorName,
      encounterDate: encounter.encounterDate,
      status: encounter.status,
      revision:
        typeof encounter.revision === "number" ? encounter.revision : null,
      consultationNoteCount: encounter.consultationNotes?.length ?? 0,
      createdAt: encounter.createdAt,
      updatedAt: encounter.updatedAt,
    };
  });
}

function toResponse(record: ClinicalEncounterRecord): ClinicalEncounterResponse {
  if (record.revision === null) {
    throw new Error("Clinical Encounter revision migration is required.");
  }
  return {
    encounterId: record.encounterId,
    patientId: record.patientId,
    attendingDoctorName: record.attendingDoctorName,
    encounterDate: record.encounterDate.toISOString().slice(0, 10),
    status: record.status,
    revision: record.revision,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

function validationErrors(
  issues: Array<{ path: PropertyKey[]; message: string }>
): Record<string, string[]> {
  const errors: Record<string, string[]> = {};
  for (const issue of issues) {
    const field = String(issue.path[0] ?? "request");
    errors[field] = [...(errors[field] ?? []), issue.message];
  }
  return errors;
}

function failure(
  reason: ClinicalEncounterFailureReason,
  message: string,
  fieldErrors?: Record<string, string[]>
): ClinicalEncounterFailure {
  return { success: false, reason, message, fieldErrors };
}

async function findAuthorizedUser(
  actor: ClinicalEncounterActor,
  store: ClinicalEncounterStore
): Promise<ClinicalUserReference | null> {
  const user = await store.findUserById(actor.userId);
  if (!user || user.role !== actor.role || user.isActive === false) return null;
  return user;
}

function hasMissingRevision(
  encounters: readonly ClinicalEncounterRecord[]
): boolean {
  return encounters.some((encounter) => encounter.revision === null);
}

function validateUpdateTarget(
  existing: ClinicalEncounterRecord,
  doctor: ClinicalUserReference,
  update: ClinicalEncounterUpdateInput
): ClinicalEncounterFailure | null {
  if (existing.attendingDoctorObjectId !== doctor.id) {
    return failure("FORBIDDEN", "You are not authorized to update this encounter.");
  }
  if (existing.revision === null) {
    return failure(
      "MIGRATION_REQUIRED",
      "Clinical Encounter revision migration is required before records can be updated."
    );
  }
  if (update.expectedRevision !== existing.revision) {
    return failure("CONFLICT", "Encounter changed during this update. Reload and retry.");
  }
  if (existing.status === "Completed" || existing.status === "Cancelled") {
    return failure("CONFLICT", "This encounter is no longer editable.");
  }
  if (
    update.status &&
    !isAllowedClinicalEncounterTransition(existing.status, update.status)
  ) {
    return failure("CONFLICT", "The requested status transition is not permitted.");
  }
  if (update.status === "Completed" && existing.consultationNoteCount < 1) {
    return failure(
      "CONFLICT",
      "Add at least one valid consultation note before completing this encounter."
    );
  }
  return null;
}

export async function createClinicalEncounter(
  input: unknown,
  actor: ClinicalEncounterActor,
  store: ClinicalEncounterStore = mongoStore
): Promise<ClinicalEncounterResult> {
  if (actor.role !== UserRole.DOCTOR) {
    return failure("FORBIDDEN", "You are not authorized to create encounters.");
  }

  const parsed = ClinicalEncounterCreateSchema.safeParse(input);
  if (!parsed.success) {
    return failure(
      "VALIDATION",
      "Please correct the encounter details.",
      validationErrors(parsed.error.issues)
    );
  }

  try {
    const transaction = await store.createTransactional({
      patientId: parsed.data.patientId,
      actor,
      encounterDate: new Date(`${parsed.data.encounterDate}T00:00:00.000Z`),
    });
    if (transaction.kind === "NOT_FOUND") {
      return failure("NOT_FOUND", "Patient not found.");
    }
    if (transaction.kind === "FORBIDDEN") {
      return failure("FORBIDDEN", "A valid Doctor account is required.");
    }
    if (transaction.kind === "SERVER_ERROR") {
      return failure("SERVER_ERROR", "Unable to create the encounter.");
    }
    return { success: true, encounter: toResponse(transaction.encounter) };
  } catch (error) {
    console.error("[createClinicalEncounter]", error);
    return failure("SERVER_ERROR", "Unable to create the encounter.");
  }
}

export async function getClinicalEncounters(
  actor: ClinicalEncounterActor,
  patientId?: string,
  store: ClinicalEncounterStore = mongoStore
): Promise<ClinicalEncounterListResult> {
  if (actor.role !== UserRole.DOCTOR && actor.role !== UserRole.ADMIN) {
    return failure("FORBIDDEN", "You are not authorized to view encounters.");
  }
  const parsedQuery = ClinicalEncounterListQuerySchema.safeParse({ patientId });
  if (!parsedQuery.success) {
    return failure(
      "VALIDATION",
      "Invalid encounter search parameters.",
      validationErrors(parsedQuery.error.issues)
    );
  }

  try {
    await store.connect();
    const user = await findAuthorizedUser(actor, store);
    if (!user) return failure("FORBIDDEN", "Your account is not authorized.");

    let encounters: ClinicalEncounterRecord[];
    if (parsedQuery.data.patientId) {
      const patient = await store.findPatientByPatientId(parsedQuery.data.patientId);
      if (!patient) return failure("NOT_FOUND", "Patient not found.");
      encounters = await store.listByPatient(
        patient.id,
        actor.role === UserRole.DOCTOR ? user.id : undefined
      );
    } else if (actor.role === UserRole.DOCTOR) {
      encounters = await store.listByDoctor(user.id);
    } else {
      encounters = await store.listAll();
    }

    if (hasMissingRevision(encounters)) {
      return failure(
        "MIGRATION_REQUIRED",
        "Clinical Encounter revision migration is required before records can be read."
      );
    }
    return { success: true, encounters: encounters.map(toResponse) };
  } catch (error) {
    console.error("[getClinicalEncounters]", error);
    return failure("SERVER_ERROR", "Unable to retrieve encounters.");
  }
}

export async function getClinicalEncounter(
  encounterId: string,
  actor: ClinicalEncounterActor,
  store: ClinicalEncounterStore = mongoStore
): Promise<ClinicalEncounterResult> {
  if (actor.role !== UserRole.DOCTOR && actor.role !== UserRole.ADMIN) {
    return failure("FORBIDDEN", "You are not authorized to view encounters.");
  }
  if (!ClinicalEncounterIdSchema.safeParse(encounterId).success) {
    return failure("VALIDATION", "Encounter ID is invalid.");
  }

  try {
    await store.connect();
    const user = await findAuthorizedUser(actor, store);
    if (!user) return failure("FORBIDDEN", "Your account is not authorized.");

    const encounter = await store.findByEncounterId(encounterId);
    if (!encounter) return failure("NOT_FOUND", "Encounter not found.");
    if (encounter.revision === null) {
      return failure(
        "MIGRATION_REQUIRED",
        "Clinical Encounter revision migration is required before records can be read."
      );
    }
    if (
      actor.role === UserRole.DOCTOR &&
      encounter.attendingDoctorObjectId !== user.id
    ) {
      return failure("FORBIDDEN", "You are not authorized to view this encounter.");
    }

    return { success: true, encounter: toResponse(encounter) };
  } catch (error) {
    console.error("[getClinicalEncounter]", error);
    return failure("SERVER_ERROR", "Unable to retrieve the encounter.");
  }
}

export async function updateClinicalEncounter(
  encounterId: string,
  input: unknown,
  actor: ClinicalEncounterActor,
  store: ClinicalEncounterStore = mongoStore
): Promise<ClinicalEncounterResult> {
  if (actor.role !== UserRole.DOCTOR) {
    return failure("FORBIDDEN", "You are not authorized to update encounters.");
  }

  if (!ClinicalEncounterIdSchema.safeParse(encounterId).success) {
    return failure("VALIDATION", "Encounter ID is invalid.");
  }

  const parsed = ClinicalEncounterUpdateSchema.safeParse(input);
  if (!parsed.success) {
    return failure(
      "VALIDATION",
      "Please correct the encounter update.",
      validationErrors(parsed.error.issues)
    );
  }

  try {
    await store.connect();
    const doctor = await findAuthorizedUser(actor, store);
    if (!doctor) {
      return failure("FORBIDDEN", "A valid Doctor account is required.");
    }

    const existing = await store.findByEncounterId(encounterId);
    if (!existing) return failure("NOT_FOUND", "Encounter not found.");
    const targetFailure = validateUpdateTarget(existing, doctor, parsed.data);
    if (targetFailure) return targetFailure;

    const updated = await store.updateOwnedOpen({
      encounterId,
      attendingDoctorObjectId: doctor.id,
      expectedStatus: existing.status,
      expectedRevision: parsed.data.expectedRevision,
      requiresConsultationNote: parsed.data.status === "Completed",
      encounterDate: parsed.data.encounterDate
        ? new Date(`${parsed.data.encounterDate}T00:00:00.000Z`)
        : undefined,
      status: parsed.data.status,
    });
    if (!updated) {
      return failure("CONFLICT", "Encounter changed during this update. Reload and retry.");
    }

    return { success: true, encounter: toResponse(updated) };
  } catch (error) {
    console.error("[updateClinicalEncounter]", error);
    return failure("SERVER_ERROR", "Unable to update the encounter.");
  }
}
