import { nanoid } from "nanoid";
import {
  Types,
  UpdateQuery,
  UpdateWithAggregationPipeline,
} from "mongoose";
import { connectToDatabase } from "@/lib/mongodb";
import { ClinicalEncounterActor } from "@/lib/clinicalEncounterAuthorization";
import ClinicalEncounterModel from "@/models/ClinicalEncounter";
import PatientModel from "@/models/Patient";
import UserModel from "@/models/User";
import { UserRole } from "@/types";
import {
  ClinicalAmendmentInput,
  ClinicalAmendmentResponse,
  ClinicalEncounterIdSchema,
  ClinicalEncounterStatus,
  ClinicalRecordResponse,
  ClinicalHistoryEncounterResponse,
  ClinicalHistoryResponse,
  ClinicalEncounterListQuerySchema,
  ConsultationNoteIdSchema,
  DiagnosisCreateSchema,
  DiagnosisCreateInput,
  DiagnosisUpdateSchema,
  DiagnosisUpdateInput,
  ConsultationNoteCreateSchema,
  ConsultationNoteCreateInput,
  ConsultationNoteUpdateSchema,
  ConsultationNoteUpdateInput,
  TreatmentPlanCreateSchema,
  TreatmentPlanCreateInput,
  TreatmentPlanUpdateSchema,
  TreatmentPlanUpdateInput,
  PrescriptionCreateSchema,
  PrescriptionCreateInput,
  PrescriptionIdSchema,
  PrescriptionUpdateSchema,
  PrescriptionUpdateInput,
  PrescriptionContentSchema,
  ClinicalAmendmentSchema,
  DiagnosisContentSchema,
  DiagnosisIdSchema,
  ConsultationNoteContentSchema,
  TreatmentPlanContentSchema,
  TreatmentPlanIdSchema,
} from "@/types/clinicalEncounter";
import type { ClinicalEncounterFailureReason } from "@/services/clinicalEncounterService";

export type ClinicalRecordResult =
  | { success: true; record: ClinicalRecordResponse }
  | {
      success: false;
      reason: ClinicalEncounterFailureReason;
      message: string;
      fieldErrors?: Record<string, string[]>;
    };

export interface StoredAuthorship {
  createdByName: string;
  updatedByName: string;
  createdAt: Date | string;
  updatedAt: Date | string;
}

export interface StoredDiagnosis extends StoredAuthorship {
  diagnosisId: string;
  description: string;
  code?: string;
  codeSystem?: string;
  isPrimary: boolean;
}

export interface StoredConsultationNote extends StoredAuthorship {
  noteId: string;
  noteType: "Initial" | "Progress";
  presentingConcern?: string;
  history?: string;
  examination?: string;
  assessment: string;
  planSummary?: string;
}

export interface StoredTreatmentPlan extends StoredAuthorship {
  planId: string;
  title: string;
  details: string;
  rationale?: string;
  reviewDate?: Date | string;
}

export interface StoredPrescription extends StoredAuthorship {
  prescriptionId: string;
  medicationName: string;
  strength?: string;
  dosage: string;
  route: ClinicalRecordResponse["prescriptions"][number]["route"];
  frequency: ClinicalRecordResponse["prescriptions"][number]["frequency"];
  durationDays?: number;
  quantity?: number;
  quantityUnit?: string;
  instructions?: string;
  prescribedByName: string;
}

export interface StoredAmendment {
  amendmentId: string;
  targetType: ClinicalAmendmentInput["targetType"];
  targetId: string;
  reason: string;
  correctedContent: unknown;
  authorName: string;
  createdAt: Date | string;
}

export interface ClinicalRecordSnapshot {
  encounterId: string;
  attendingDoctor: string;
  status: ClinicalEncounterStatus;
  revision?: number;
  diagnoses: StoredDiagnosis[];
  consultationNotes: StoredConsultationNote[];
  treatmentPlans: StoredTreatmentPlan[];
  prescriptions: StoredPrescription[];
  amendments: StoredAmendment[];
}

export interface ClinicalHistorySnapshot extends ClinicalRecordSnapshot {
  patientObjectId: string;
  encounterDate: Date | string;
  attendingDoctorName: string;
  createdAt: Date | string;
  updatedAt: Date | string;
}

export interface ClinicalUser {
  id: string;
  username: string;
  role: UserRole;
  isActive?: boolean;
}

interface NewAuthoredEntry {
  createdBy: string;
  createdByName: string;
  updatedBy: string;
  updatedByName: string;
  createdAt: Date;
  updatedAt: Date;
}

export type ClinicalMutation =
  | {
      kind: "addDiagnosis";
      entry: Omit<StoredDiagnosis, keyof StoredAuthorship> & NewAuthoredEntry;
    }
  | {
      kind: "updateDiagnosis";
      diagnosisId: string;
      patch: Omit<DiagnosisUpdateInput, "expectedRevision">;
      updatedBy: string;
      updatedByName: string;
      updatedAt: Date;
    }
  | {
      kind: "addConsultationNote";
      entry: Omit<StoredConsultationNote, keyof StoredAuthorship> & NewAuthoredEntry;
    }
  | {
      kind: "updateConsultationNote";
      noteId: string;
      patch: Omit<ConsultationNoteUpdateInput, "expectedRevision">;
      updatedBy: string;
      updatedByName: string;
      updatedAt: Date;
    }
  | {
      kind: "addTreatmentPlan";
      entry: Omit<StoredTreatmentPlan, keyof StoredAuthorship> & NewAuthoredEntry;
    }
  | {
      kind: "updateTreatmentPlan";
      planId: string;
      patch: Omit<TreatmentPlanUpdateInput, "expectedRevision">;
      updatedBy: string;
      updatedByName: string;
      updatedAt: Date;
    }
  | {
      kind: "addPrescription";
      entry: Omit<StoredPrescription, keyof StoredAuthorship> &
        NewAuthoredEntry & { prescribedBy: string };
    }
  | {
      kind: "updatePrescription";
      prescriptionId: string;
      patch: Omit<PrescriptionUpdateInput, "expectedRevision">;
      updatedBy: string;
      updatedByName: string;
      updatedAt: Date;
    }
  | {
      kind: "appendAmendment";
      amendment: Omit<ClinicalAmendmentInput, "expectedRevision"> & {
        amendmentId: string;
        authorId: string;
        authorName: string;
        createdAt: Date;
      };
    };

export interface ClinicalRecordStore {
  connect(): Promise<void>;
  findUserById(userId: string): Promise<ClinicalUser | null>;
  findRecord(encounterId: string): Promise<ClinicalRecordSnapshot | null>;
  findPatientObjectIdByPatientId(patientId: string): Promise<string | null>;
  listRecordsForPatient(
    patientObjectId: string,
    attendingDoctorId?: string
  ): Promise<ClinicalHistorySnapshot[]>;
  mutate(input: {
    encounterId: string;
    authorId: string;
    expectedRevision: number;
    mutation: ClinicalMutation;
  }): Promise<ClinicalRecordSnapshot | null>;
}

interface LeanClinicalRecord {
  encounterId: string;
  attendingDoctor: Types.ObjectId;
  status: ClinicalEncounterStatus;
  revision?: number;
  diagnoses?: StoredDiagnosis[];
  consultationNotes?: StoredConsultationNote[];
  treatmentPlans?: StoredTreatmentPlan[];
  prescriptions?: StoredPrescription[];
  amendments?: StoredAmendment[];
  patient?: Types.ObjectId;
  encounterDate?: Date;
  createdAt?: Date;
  updatedAt?: Date;
}

const mongoStore: ClinicalRecordStore = {
  async connect() {
    await connectToDatabase();
  },

  async findUserById(userId) {
    if (!Types.ObjectId.isValid(userId)) return null;
    const user = await UserModel.findById(userId)
      .select("_id username role isActive")
      .lean<{ _id: Types.ObjectId; username: string; role: UserRole; isActive?: boolean }>()
      .exec();
    return user
      ? {
          id: String(user._id),
          username: user.username,
          role: user.role,
          isActive: user.isActive,
        }
      : null;
  },

  async findRecord(encounterId) {
    const record = await ClinicalEncounterModel.findOne({ encounterId })
      .select(
        "encounterId attendingDoctor status revision diagnoses consultationNotes treatmentPlans prescriptions amendments"
      )
      .lean<LeanClinicalRecord>()
      .exec();
    return record ? normalizeSnapshot(record) : null;
  },

  async findPatientObjectIdByPatientId(patientId) {
    const patient = await PatientModel.findOne({ patientId })
      .select("_id")
      .lean<{ _id: Types.ObjectId }>()
      .exec();
    return patient ? String(patient._id) : null;
  },

  async listRecordsForPatient(patientObjectId, attendingDoctorId) {
    const filter: Record<string, Types.ObjectId> = {
      patient: new Types.ObjectId(patientObjectId),
    };
    if (attendingDoctorId) {
      filter.attendingDoctor = new Types.ObjectId(attendingDoctorId);
    }
    const records = await ClinicalEncounterModel.find(filter)
      .select(
        "encounterId attendingDoctor status revision diagnoses consultationNotes treatmentPlans prescriptions amendments encounterDate createdAt updatedAt"
      )
      .sort({ encounterDate: -1, createdAt: -1 })
      .lean<LeanClinicalRecord[]>()
      .exec();
    const doctorIds = [...new Set(records.map((record) => String(record.attendingDoctor)))];
    const doctors = await UserModel.find({ _id: { $in: doctorIds } })
      .select("_id username")
      .lean<{ _id: Types.ObjectId; username: string }[]>()
      .exec();
    const doctorNames = new Map(
      doctors.map((doctor) => [String(doctor._id), doctor.username])
    );

    return records.map((record) => {
      const attendingDoctorName = doctorNames.get(String(record.attendingDoctor));
      if (!attendingDoctorName || !record.encounterDate || !record.createdAt || !record.updatedAt) {
        throw new Error("Clinical history references incomplete encounter data.");
      }
      return {
        ...normalizeSnapshot(record),
        patientObjectId,
        encounterDate: record.encounterDate,
        attendingDoctorName,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
      };
    });
  },

  async mutate({ encounterId, authorId, expectedRevision, mutation }) {
    const filter: Record<string, unknown> = {
      encounterId,
      attendingDoctor: new Types.ObjectId(authorId),
      revision: expectedRevision,
    };
    const update: Record<string, unknown> = { $inc: { revision: 1 } };
    const set: Record<string, unknown> = {};
    const arrayFilters: Record<string, unknown>[] = [];
    let pipelineUpdate: UpdateWithAggregationPipeline | undefined;

    switch (mutation.kind) {
      case "addDiagnosis":
        filter.status = { $in: ["Draft", "In Progress"] };
        if (mutation.entry.isPrimary) {
          pipelineUpdate = createPrimaryDiagnosisPipeline(mutation.entry);
        } else {
          update.$push = { diagnoses: toMongoAuthoredEntry(mutation.entry) };
        }
        break;
      case "updateDiagnosis":
        filter.status = { $in: ["Draft", "In Progress"] };
        filter.diagnoses = { $elemMatch: { diagnosisId: mutation.diagnosisId } };
        applyEntryUpdate({
          set,
          arrayFilters,
          path: "diagnoses",
          idField: "diagnosisId",
          id: mutation.diagnosisId,
          patch: mutation.patch,
          metadata: mutation,
          demotePrimary: mutation.patch.isPrimary === true,
        });
        break;
      case "addConsultationNote":
        filter.status = { $in: ["Draft", "In Progress"] };
        update.$push = {
          consultationNotes: toMongoAuthoredEntry(mutation.entry),
        };
        break;
      case "updateConsultationNote":
        filter.status = { $in: ["Draft", "In Progress"] };
        filter.consultationNotes = {
          $elemMatch: { noteId: mutation.noteId },
        };
        applyEntryUpdate({
          set,
          arrayFilters,
          path: "consultationNotes",
          idField: "noteId",
          id: mutation.noteId,
          patch: mutation.patch,
          metadata: mutation,
        });
        break;
      case "addTreatmentPlan":
        filter.status = { $in: ["Draft", "In Progress"] };
        update.$push = {
          treatmentPlans: toMongoAuthoredEntry(mutation.entry),
        };
        break;
      case "updateTreatmentPlan":
        filter.status = { $in: ["Draft", "In Progress"] };
        filter.treatmentPlans = { $elemMatch: { planId: mutation.planId } };
        applyEntryUpdate({
          set,
          arrayFilters,
          path: "treatmentPlans",
          idField: "planId",
          id: mutation.planId,
          patch: mutation.patch,
          metadata: mutation,
          dateField: "reviewDate",
        });
        break;
      case "addPrescription": {
        filter.status = { $in: ["Draft", "In Progress"] };
        const { prescribedBy, ...entry } = mutation.entry;
        update.$push = {
          prescriptions: {
            ...toMongoAuthoredEntry(entry),
            prescribedBy: new Types.ObjectId(prescribedBy),
          },
        };
        break;
      }
      case "updatePrescription":
        filter.status = { $in: ["Draft", "In Progress"] };
        filter.prescriptions = {
          $elemMatch: { prescriptionId: mutation.prescriptionId },
        };
        applyEntryUpdate({
          set,
          arrayFilters,
          path: "prescriptions",
          idField: "prescriptionId",
          id: mutation.prescriptionId,
          patch: mutation.patch,
          metadata: mutation,
        });
        break;
      case "appendAmendment":
        filter.status = "Completed";
        filter[amendmentTargetArray(mutation.amendment.targetType)] = {
          $elemMatch: {
            [amendmentTargetIdField(mutation.amendment.targetType)]:
              mutation.amendment.targetId,
          },
        };
        update.$push = {
          amendments: {
            ...mutation.amendment,
            authorId: new Types.ObjectId(mutation.amendment.authorId),
          },
        };
        break;
    }

    if (Object.keys(set).length > 0) update.$set = set;
    const updated = await ClinicalEncounterModel.findOneAndUpdate(
      filter,
      pipelineUpdate ?? (update as UpdateQuery<unknown>),
      {
        new: true,
        runValidators: true,
        ...(arrayFilters.length > 0 ? { arrayFilters } : {}),
      }
    )
      .select(
        "encounterId attendingDoctor status revision diagnoses consultationNotes treatmentPlans prescriptions amendments"
      )
      .lean<LeanClinicalRecord>()
      .exec();
    return updated ? normalizeSnapshot(updated) : null;
  },
};

function normalizeSnapshot(record: LeanClinicalRecord): ClinicalRecordSnapshot {
  return {
    encounterId: record.encounterId,
    attendingDoctor: String(record.attendingDoctor),
    status: record.status,
    revision: record.revision,
    diagnoses: record.diagnoses ?? [],
    consultationNotes: record.consultationNotes ?? [],
    treatmentPlans: record.treatmentPlans ?? [],
    prescriptions: record.prescriptions ?? [],
    amendments: record.amendments ?? [],
  };
}

function toMongoAuthoredEntry<T extends StoredAuthorship>(
  entry: T & { createdBy: string; updatedBy: string }
): Omit<T, "createdBy" | "updatedBy"> & {
  createdBy: Types.ObjectId;
  updatedBy: Types.ObjectId;
} {
  return {
    ...entry,
    createdBy: new Types.ObjectId(entry.createdBy),
    updatedBy: new Types.ObjectId(entry.updatedBy),
  };
}

function createPrimaryDiagnosisPipeline(
  entry: Extract<ClinicalMutation, { kind: "addDiagnosis" }>["entry"]
): UpdateWithAggregationPipeline {
  const mongoEntry = toMongoAuthoredEntry(entry);
  const validatedContent = DiagnosisContentSchema.parse({
    description: mongoEntry.description,
    code: mongoEntry.code,
    codeSystem: mongoEntry.codeSystem,
  });
  if (typeof mongoEntry.isPrimary !== "boolean") {
    throw new Error("Primary diagnosis flag must be a boolean.");
  }

  const diagnosis = { ...mongoEntry, ...validatedContent };
  return [
    {
      $set: {
        diagnoses: {
          $concatArrays: [
            {
              $map: {
                input: { $ifNull: ["$diagnoses", []] },
                as: "diagnosis",
                in: {
                  $cond: [
                    { $eq: ["$$diagnosis.isPrimary", true] },
                    {
                      $mergeObjects: [
                        "$$diagnosis",
                        { isPrimary: false },
                      ],
                    },
                    "$$diagnosis",
                  ],
                },
              },
            },
            [{ $literal: diagnosis }],
          ],
        },
        revision: { $add: ["$revision", 1] },
      },
    },
  ];
}

function applyEntryUpdate(input: {
  set: Record<string, unknown>;
  arrayFilters: Record<string, unknown>[];
  path: string;
  idField: string;
  id: string;
  patch: Record<string, unknown>;
  metadata: { updatedBy: string; updatedByName: string; updatedAt: Date };
  demotePrimary?: boolean;
  dateField?: string;
}): void {
  const { set, arrayFilters, path, idField, id, patch, metadata } = input;
  const target = `${path}.$[target]`;
  arrayFilters.push({ [`target.${idField}`]: id });
  for (const [field, value] of Object.entries(patch)) {
    set[`${target}.${field}`] =
      field === input.dateField && typeof value === "string"
        ? new Date(`${value}T00:00:00.000Z`)
        : value;
  }
  set[`${target}.updatedBy`] = new Types.ObjectId(metadata.updatedBy);
  set[`${target}.updatedByName`] = metadata.updatedByName;
  set[`${target}.updatedAt`] = metadata.updatedAt;

  if (input.demotePrimary) {
    set[`${path}.$[otherPrimary].isPrimary`] = false;
    arrayFilters.push({
      "otherPrimary.isPrimary": true,
      [`otherPrimary.${idField}`]: { $ne: id },
    });
  }
}

function amendmentTargetArray(targetType: ClinicalAmendmentInput["targetType"]): string {
  switch (targetType) {
    case "Diagnosis":
      return "diagnoses";
    case "ConsultationNote":
      return "consultationNotes";
    case "TreatmentPlan":
      return "treatmentPlans";
    case "Prescription":
      return "prescriptions";
  }
}

function amendmentTargetIdField(
  targetType: ClinicalAmendmentInput["targetType"]
): string {
  switch (targetType) {
    case "Diagnosis":
      return "diagnosisId";
    case "ConsultationNote":
      return "noteId";
    case "TreatmentPlan":
      return "planId";
    case "Prescription":
      return "prescriptionId";
  }
}

function isoDate(value: Date | string): string {
  return value instanceof Date
    ? value.toISOString()
    : new Date(value).toISOString();
}

function dateOnly(value: Date | string): string {
  return value instanceof Date ? value.toISOString().slice(0, 10) : value.slice(0, 10);
}

function toResponse(record: ClinicalRecordSnapshot): ClinicalRecordResponse {
  if (record.revision === undefined) {
    throw new Error("Clinical Encounter revision migration is required.");
  }

  const amendments: ClinicalAmendmentResponse[] = record.amendments
    .map((amendment) => toAmendmentResponse(amendment))
    .sort((left, right) => left.createdAt.localeCompare(right.createdAt));

  return {
    encounterId: record.encounterId,
    status: record.status,
    revision: record.revision,
    diagnoses: record.diagnoses.map((entry) => ({
      diagnosisId: entry.diagnosisId,
      description: entry.description,
      ...(entry.code !== undefined ? { code: entry.code } : {}),
      ...(entry.codeSystem !== undefined ? { codeSystem: entry.codeSystem } : {}),
      isPrimary: entry.isPrimary,
      authorName: entry.createdByName,
      createdAt: isoDate(entry.createdAt),
      updatedAt: isoDate(entry.updatedAt),
    })),
    consultationNotes: record.consultationNotes.map((entry) => ({
      noteId: entry.noteId,
      noteType: entry.noteType,
      ...(entry.presentingConcern !== undefined
        ? { presentingConcern: entry.presentingConcern }
        : {}),
      ...(entry.history !== undefined ? { history: entry.history } : {}),
      ...(entry.examination !== undefined
        ? { examination: entry.examination }
        : {}),
      assessment: entry.assessment,
      ...(entry.planSummary !== undefined ? { planSummary: entry.planSummary } : {}),
      authorName: entry.createdByName,
      createdAt: isoDate(entry.createdAt),
      updatedAt: isoDate(entry.updatedAt),
    })),
    treatmentPlans: record.treatmentPlans.map((entry) => ({
      planId: entry.planId,
      title: entry.title,
      details: entry.details,
      ...(entry.rationale !== undefined ? { rationale: entry.rationale } : {}),
      ...(entry.reviewDate !== undefined
        ? { reviewDate: dateOnly(entry.reviewDate) }
        : {}),
      authorName: entry.createdByName,
      createdAt: isoDate(entry.createdAt),
      updatedAt: isoDate(entry.updatedAt),
    })),
    prescriptions: record.prescriptions.map((entry) => ({
      prescriptionId: entry.prescriptionId,
      medicationName: entry.medicationName,
      ...(entry.strength !== undefined ? { strength: entry.strength } : {}),
      dosage: entry.dosage,
      route: entry.route,
      frequency: entry.frequency,
      ...(entry.durationDays !== undefined
        ? { durationDays: entry.durationDays }
        : {}),
      ...(entry.quantity !== undefined ? { quantity: entry.quantity } : {}),
      ...(entry.quantityUnit !== undefined
        ? { quantityUnit: entry.quantityUnit }
        : {}),
      ...(entry.instructions !== undefined
        ? { instructions: entry.instructions }
        : {}),
      prescribedByName: entry.prescribedByName,
      authorName: entry.createdByName,
      createdAt: isoDate(entry.createdAt),
      updatedAt: isoDate(entry.updatedAt),
    })),
    amendments,
  };
}

function toAmendmentResponse(
  amendment: StoredAmendment
): ClinicalAmendmentResponse {
  const common = {
    amendmentId: amendment.amendmentId,
    targetId: amendment.targetId,
    reason: amendment.reason,
    authorName: amendment.authorName,
    createdAt: isoDate(amendment.createdAt),
  };
  switch (amendment.targetType) {
    case "Diagnosis": {
      const parsed = DiagnosisContentSchema.safeParse(amendment.correctedContent);
      if (!parsed.success) throw new Error("Stored diagnosis amendment is invalid.");
      return { ...common, targetType: "Diagnosis", correctedContent: parsed.data };
    }
    case "ConsultationNote": {
      const parsed = ConsultationNoteContentSchema.safeParse(
        amendment.correctedContent
      );
      if (!parsed.success) throw new Error("Stored consultation amendment is invalid.");
      return {
        ...common,
        targetType: "ConsultationNote",
        correctedContent: parsed.data,
      };
    }
    case "TreatmentPlan": {
      const parsed = TreatmentPlanContentSchema.safeParse(
        amendment.correctedContent
      );
      if (!parsed.success) throw new Error("Stored treatment amendment is invalid.");
      return {
        ...common,
        targetType: "TreatmentPlan",
        correctedContent: parsed.data,
      };
    }
    case "Prescription": {
      const parsed = PrescriptionContentSchema.safeParse(amendment.correctedContent);
      if (!parsed.success) throw new Error("Stored prescription amendment is invalid.");
      return {
        ...common,
        targetType: "Prescription",
        correctedContent: parsed.data,
      };
    }
  }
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
): ClinicalRecordResult {
  return { success: false, reason, message, fieldErrors };
}

async function authorizedRecord(
  encounterId: string,
  actor: ClinicalEncounterActor,
  store: ClinicalRecordStore,
  expectedRevision: number,
  requiredStatus: "Open" | "Completed"
): Promise<
  | { success: true; record: ClinicalRecordSnapshot; user: ClinicalUser }
  | { success: false; result: ClinicalRecordResult }
> {
  if (!isDoctorActor(actor)) {
    return {
      success: false,
      result: failure("FORBIDDEN", "Only the authoring Doctor may modify clinical records."),
    };
  }
  if (!ClinicalEncounterIdSchema.safeParse(encounterId).success) {
    return { success: false, result: failure("VALIDATION", "Encounter ID is invalid.") };
  }

  await store.connect();
  const user = await store.findUserById(actor.userId);
  if (!isDoctorUser(user, actor)) {
    return { success: false, result: failure("FORBIDDEN", "A valid Doctor account is required.") };
  }
  const record = await store.findRecord(encounterId);
  if (!record) {
    return { success: false, result: failure("NOT_FOUND", "Encounter not found.") };
  }
  const recordFailure = validateMutationTarget(
    record,
    user,
    expectedRevision,
    requiredStatus
  );
  if (recordFailure) return { success: false, result: recordFailure };
  return { success: true, record, user };
}

function isDoctorActor(actor: ClinicalEncounterActor): boolean {
  return actor.role === UserRole.DOCTOR;
}

function isDoctorUser(
  user: ClinicalUser | null,
  actor: ClinicalEncounterActor
): user is ClinicalUser {
  return user !== null && user.role === actor.role && user.isActive !== false;
}

function validateMutationTarget(
  record: ClinicalRecordSnapshot,
  user: ClinicalUser,
  expectedRevision: number,
  requiredStatus: "Open" | "Completed"
): ClinicalRecordResult | null {
  if (record.attendingDoctor !== user.id) {
    return failure("FORBIDDEN", "You are not authorized to update this encounter.");
  }
  if (record.revision === undefined) {
    return failure(
      "MIGRATION_REQUIRED",
      "Clinical Encounter revision migration is required before records can be updated."
    );
  }
  const permittedStatus =
    requiredStatus === "Completed"
      ? record.status === "Completed"
      : record.status === "Draft" || record.status === "In Progress";
  if (!permittedStatus) {
    return failure("CONFLICT", "Encounter lifecycle does not permit this write.");
  }
  if (record.revision !== expectedRevision) {
    return failure("CONFLICT", "Encounter changed during this update. Reload and retry.");
  }
  return null;
}

async function writeValidated<T extends { expectedRevision: number }>(
  schema: {
    safeParse(input: unknown):
      | { success: true; data: T }
      | { success: false; error: { issues: Array<{ path: PropertyKey[]; message: string }> } };
  },
  input: unknown,
  encounterId: string,
  actor: ClinicalEncounterActor,
  store: ClinicalRecordStore,
  requiredStatus: "Open" | "Completed",
  createMutation: (data: T, user: ClinicalUser) => ClinicalMutation
): Promise<ClinicalRecordResult> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    return failure(
      "VALIDATION",
      "Please correct the clinical record details.",
      validationErrors(parsed.error.issues)
    );
  }

  try {
    const authorized = await authorizedRecord(
      encounterId,
      actor,
      store,
      parsed.data.expectedRevision,
      requiredStatus
    );
    if (!authorized.success) return authorized.result;

    const mutation = createMutation(parsed.data, authorized.user);
    const targetFailure = validateMutationEntryTarget(
      authorized.record,
      mutation
    );
    if (targetFailure) return targetFailure;

    const updated = await store.mutate({
      encounterId,
      authorId: authorized.user.id,
      expectedRevision: parsed.data.expectedRevision,
      mutation,
    });
    if (!updated) {
      return failure("CONFLICT", "Encounter changed during this update. Reload and retry.");
    }
    if (updated.revision === undefined) {
      return failure(
        "MIGRATION_REQUIRED",
        "Clinical Encounter revision migration is required before records can be updated."
      );
    }
    return { success: true, record: toResponse(updated) };
  } catch (error) {
    console.error("[writeClinicalRecord]", error);
    return failure("SERVER_ERROR", "Unable to update the clinical record.");
  }
}

function validateMutationEntryTarget(
  record: ClinicalRecordSnapshot,
  mutation: ClinicalMutation
): ClinicalRecordResult | null {
  if (
    mutation.kind === "updateDiagnosis" &&
    !record.diagnoses.some((entry) => entry.diagnosisId === mutation.diagnosisId)
  ) {
    return failure("NOT_FOUND", "Diagnosis not found.");
  }
  if (
    mutation.kind === "updateConsultationNote" &&
    !record.consultationNotes.some((entry) => entry.noteId === mutation.noteId)
  ) {
    return failure("NOT_FOUND", "Consultation note not found.");
  }
  if (
    mutation.kind === "updateTreatmentPlan" &&
    !record.treatmentPlans.some((entry) => entry.planId === mutation.planId)
  ) {
    return failure("NOT_FOUND", "Treatment plan not found.");
  }
  if (
    mutation.kind === "updatePrescription" &&
    !record.prescriptions.some(
      (entry) => entry.prescriptionId === mutation.prescriptionId
    )
  ) {
    return failure("NOT_FOUND", "Prescription not found.");
  }
  if (
    mutation.kind === "appendAmendment" &&
    !hasAmendmentTarget(record, mutation.amendment)
  ) {
    return failure("NOT_FOUND", "The clinical record being amended was not found.");
  }
  return null;
}

function hasAmendmentTarget(
  record: ClinicalRecordSnapshot,
  amendment: Extract<ClinicalMutation, { kind: "appendAmendment" }>["amendment"]
): boolean {
  switch (amendment.targetType) {
    case "Diagnosis":
      return record.diagnoses.some((entry) => entry.diagnosisId === amendment.targetId);
    case "ConsultationNote":
      return record.consultationNotes.some((entry) => entry.noteId === amendment.targetId);
    case "TreatmentPlan":
      return record.treatmentPlans.some((entry) => entry.planId === amendment.targetId);
    case "Prescription":
      return record.prescriptions.some(
        (entry) => entry.prescriptionId === amendment.targetId
      );
  }
}

function authoredFields(user: ClinicalUser, now: Date): NewAuthoredEntry {
  return {
    createdBy: user.id,
    createdByName: user.username,
    updatedBy: user.id,
    updatedByName: user.username,
    createdAt: now,
    updatedAt: now,
  };
}

function withNewId(prefix: string): string {
  return `${prefix}-${nanoid(12)}`;
}

export async function getClinicalRecord(
  encounterId: string,
  actor: ClinicalEncounterActor,
  store: ClinicalRecordStore = mongoStore
): Promise<ClinicalRecordResult> {
  if (actor.role !== UserRole.DOCTOR && actor.role !== UserRole.ADMIN) {
    return failure("FORBIDDEN", "You are not authorized to view clinical records.");
  }
  if (!ClinicalEncounterIdSchema.safeParse(encounterId).success) {
    return failure("VALIDATION", "Encounter ID is invalid.");
  }

  try {
    await store.connect();
    const user = await store.findUserById(actor.userId);
    if (!user || user.role !== actor.role || user.isActive === false) {
      return failure("FORBIDDEN", "Your account is not authorized.");
    }
    const record = await store.findRecord(encounterId);
    if (!record) return failure("NOT_FOUND", "Encounter not found.");
    if (
      actor.role === UserRole.DOCTOR &&
      record.attendingDoctor !== user.id
    ) {
      return failure("FORBIDDEN", "You are not authorized to view this encounter.");
    }
    if (record.revision === undefined) {
      return failure(
        "MIGRATION_REQUIRED",
        "Clinical Encounter revision migration is required before records can be read."
      );
    }
    return { success: true, record: toResponse(record) };
  } catch (error) {
    console.error("[getClinicalRecord]", error);
    return failure("SERVER_ERROR", "Unable to retrieve the clinical record.");
  }
}

export type ClinicalHistoryResult =
  | { success: true; history: ClinicalHistoryResponse }
  | {
      success: false;
      reason: ClinicalEncounterFailureReason;
      message: string;
      fieldErrors?: Record<string, string[]>;
    };

function clinicalHistoryFailure(
  reason: ClinicalEncounterFailureReason,
  message: string,
  fieldErrors?: Record<string, string[]>
): ClinicalHistoryResult {
  return { success: false, reason, message, fieldErrors };
}

function toClinicalHistoryEncounter(
  record: ClinicalHistorySnapshot,
  patientId: string
): ClinicalHistoryEncounterResponse {
  return {
    ...toResponse(record),
    patientId,
    encounterDate: dateOnly(record.encounterDate),
    attendingDoctorName: record.attendingDoctorName,
    createdAt: isoDate(record.createdAt),
    updatedAt: isoDate(record.updatedAt),
  };
}

export async function getPatientClinicalHistory(
  patientId: string,
  actor: ClinicalEncounterActor,
  store: ClinicalRecordStore = mongoStore
): Promise<ClinicalHistoryResult> {
  if (actor.role !== UserRole.DOCTOR && actor.role !== UserRole.ADMIN) {
    return clinicalHistoryFailure(
      "FORBIDDEN",
      "You are not authorized to view clinical history."
    );
  }
  const parsedPatientId = ClinicalEncounterListQuerySchema.safeParse({ patientId });
  if (!parsedPatientId.success) {
    return clinicalHistoryFailure(
      "VALIDATION",
      "Patient ID is invalid.",
      validationErrors(parsedPatientId.error.issues)
    );
  }

  try {
    await store.connect();
    const user = await store.findUserById(actor.userId);
    if (!user || user.role !== actor.role || user.isActive === false) {
      return clinicalHistoryFailure("FORBIDDEN", "Your account is not authorized.");
    }
    const patientObjectId = await store.findPatientObjectIdByPatientId(patientId);
    if (!patientObjectId) {
      return clinicalHistoryFailure("NOT_FOUND", "Patient not found.");
    }
    const records = await store.listRecordsForPatient(
      patientObjectId,
      actor.role === UserRole.DOCTOR ? user.id : undefined
    );
    if (records.some((record) => record.revision === undefined)) {
      return clinicalHistoryFailure(
        "MIGRATION_REQUIRED",
        "Clinical Encounter revision migration is required before history can be read."
      );
    }
    const encounters = records
      .sort(
        (left, right) =>
          new Date(right.encounterDate).getTime() -
          new Date(left.encounterDate).getTime()
      )
      .map((record) => toClinicalHistoryEncounter(record, patientId));
    return { success: true, history: { patientId, encounters } };
  } catch (error) {
    console.error("[getPatientClinicalHistory]", error);
    return clinicalHistoryFailure("SERVER_ERROR", "Unable to retrieve clinical history.");
  }
}

export function addDiagnosis(
  encounterId: string,
  input: unknown,
  actor: ClinicalEncounterActor,
  store: ClinicalRecordStore = mongoStore
): Promise<ClinicalRecordResult> {
  return writeValidated<DiagnosisCreateInput>(
    DiagnosisCreateSchema,
    input,
    encounterId,
    actor,
    store,
    "Open",
    (data, user) => {
      const now = new Date();
      const { expectedRevision: _expectedRevision, ...content } = data;
      void _expectedRevision;
      return {
        kind: "addDiagnosis",
        entry: {
          diagnosisId: withNewId("DGN"),
          ...content,
          isPrimary: content.isPrimary ?? false,
          ...authoredFields(user, now),
        },
      };
    }
  );
}

export function updateDiagnosis(
  encounterId: string,
  diagnosisId: string,
  input: unknown,
  actor: ClinicalEncounterActor,
  store: ClinicalRecordStore = mongoStore
): Promise<ClinicalRecordResult> {
  if (!DiagnosisIdSchema.safeParse(diagnosisId).success) {
    return Promise.resolve(failure("VALIDATION", "Diagnosis ID is invalid."));
  }
  return writeValidated<DiagnosisUpdateInput>(
    DiagnosisUpdateSchema,
    input,
    encounterId,
    actor,
    store,
    "Open",
    (data, user) => {
      const { expectedRevision: _expectedRevision, ...patch } = data;
      void _expectedRevision;
      return {
        kind: "updateDiagnosis",
        diagnosisId,
        patch,
        updatedBy: user.id,
        updatedByName: user.username,
        updatedAt: new Date(),
      };
    }
  );
}

export function addConsultationNote(
  encounterId: string,
  input: unknown,
  actor: ClinicalEncounterActor,
  store: ClinicalRecordStore = mongoStore
): Promise<ClinicalRecordResult> {
  return writeValidated<ConsultationNoteCreateInput>(
    ConsultationNoteCreateSchema,
    input,
    encounterId,
    actor,
    store,
    "Open",
    (data, user) => {
      const now = new Date();
      const { expectedRevision: _expectedRevision, ...content } = data;
      void _expectedRevision;
      return {
        kind: "addConsultationNote",
        entry: {
          noteId: withNewId("NOTE"),
          ...content,
          ...authoredFields(user, now),
        },
      };
    }
  );
}

export function updateConsultationNote(
  encounterId: string,
  noteId: string,
  input: unknown,
  actor: ClinicalEncounterActor,
  store: ClinicalRecordStore = mongoStore
): Promise<ClinicalRecordResult> {
  if (!ConsultationNoteIdSchema.safeParse(noteId).success) {
    return Promise.resolve(failure("VALIDATION", "Consultation note ID is invalid."));
  }
  return writeValidated<ConsultationNoteUpdateInput>(
    ConsultationNoteUpdateSchema,
    input,
    encounterId,
    actor,
    store,
    "Open",
    (data, user) => {
      const { expectedRevision: _expectedRevision, ...patch } = data;
      void _expectedRevision;
      return {
        kind: "updateConsultationNote",
        noteId,
        patch,
        updatedBy: user.id,
        updatedByName: user.username,
        updatedAt: new Date(),
      };
    }
  );
}

export function addTreatmentPlan(
  encounterId: string,
  input: unknown,
  actor: ClinicalEncounterActor,
  store: ClinicalRecordStore = mongoStore
): Promise<ClinicalRecordResult> {
  return writeValidated<TreatmentPlanCreateInput>(
    TreatmentPlanCreateSchema,
    input,
    encounterId,
    actor,
    store,
    "Open",
    (data, user) => {
      const now = new Date();
      const { expectedRevision: _expectedRevision, ...content } = data;
      void _expectedRevision;
      return {
        kind: "addTreatmentPlan",
        entry: {
          planId: withNewId("PLAN"),
          ...content,
          reviewDate: content.reviewDate
            ? new Date(`${content.reviewDate}T00:00:00.000Z`)
            : undefined,
          ...authoredFields(user, now),
        },
      };
    }
  );
}

export function updateTreatmentPlan(
  encounterId: string,
  planId: string,
  input: unknown,
  actor: ClinicalEncounterActor,
  store: ClinicalRecordStore = mongoStore
): Promise<ClinicalRecordResult> {
  if (!TreatmentPlanIdSchema.safeParse(planId).success) {
    return Promise.resolve(failure("VALIDATION", "Treatment-plan ID is invalid."));
  }
  return writeValidated<TreatmentPlanUpdateInput>(
    TreatmentPlanUpdateSchema,
    input,
    encounterId,
    actor,
    store,
    "Open",
    (data, user) => {
      const { expectedRevision: _expectedRevision, ...patch } = data;
      void _expectedRevision;
      return {
        kind: "updateTreatmentPlan",
        planId,
        patch,
        updatedBy: user.id,
        updatedByName: user.username,
        updatedAt: new Date(),
      };
    }
  );
}

export function addPrescription(
  encounterId: string,
  input: unknown,
  actor: ClinicalEncounterActor,
  store: ClinicalRecordStore = mongoStore
): Promise<ClinicalRecordResult> {
  return writeValidated<PrescriptionCreateInput>(
    PrescriptionCreateSchema,
    input,
    encounterId,
    actor,
    store,
    "Open",
    (data, user) => {
      const now = new Date();
      const { expectedRevision: _expectedRevision, ...content } = data;
      void _expectedRevision;
      return {
        kind: "addPrescription",
        entry: {
          prescriptionId: withNewId("RX"),
          ...content,
          prescribedBy: user.id,
          prescribedByName: user.username,
          ...authoredFields(user, now),
        },
      };
    }
  );
}

export function updatePrescription(
  encounterId: string,
  prescriptionId: string,
  input: unknown,
  actor: ClinicalEncounterActor,
  store: ClinicalRecordStore = mongoStore
): Promise<ClinicalRecordResult> {
  if (!PrescriptionIdSchema.safeParse(prescriptionId).success) {
    return Promise.resolve(failure("VALIDATION", "Prescription ID is invalid."));
  }
  return writeValidated<PrescriptionUpdateInput>(
    PrescriptionUpdateSchema,
    input,
    encounterId,
    actor,
    store,
    "Open",
    (data, user) => {
      const { expectedRevision: _expectedRevision, ...patch } = data;
      void _expectedRevision;
      return {
        kind: "updatePrescription",
        prescriptionId,
        patch,
        updatedBy: user.id,
        updatedByName: user.username,
        updatedAt: new Date(),
      };
    }
  );
}

export function appendClinicalAmendment(
  encounterId: string,
  input: unknown,
  actor: ClinicalEncounterActor,
  store: ClinicalRecordStore = mongoStore
): Promise<ClinicalRecordResult> {
  return writeValidated<ClinicalAmendmentInput>(
    ClinicalAmendmentSchema,
    input,
    encounterId,
    actor,
    store,
    "Completed",
    (data, user) => {
      const { expectedRevision: _expectedRevision, ...amendment } = data;
      void _expectedRevision;
      return {
        kind: "appendAmendment",
        amendment: {
          amendmentId: withNewId("AMD"),
          ...amendment,
          authorId: user.id,
          authorName: user.username,
          createdAt: new Date(),
        },
      };
    }
  );
}
