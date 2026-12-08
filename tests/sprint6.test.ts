import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";
import { signToken } from "../lib/jwt";
import ClinicalEncounterModel from "../models/ClinicalEncounter";
import {
  ClinicalEncounterActor,
} from "../lib/clinicalEncounterAuthorization";
import {
  ClinicalEncounterRecord,
  ClinicalEncounterStore,
  ClinicalEncounterTransactionResult,
  ClinicalPatientReference,
  ClinicalUserReference,
  createClinicalEncounter,
  getClinicalEncounter,
  getClinicalEncounters,
  updateClinicalEncounter,
} from "../services/clinicalEncounterService";
import {
  ClinicalRecordSnapshot,
  ClinicalRecordStore,
  ClinicalMutation,
  ClinicalUser,
  addConsultationNote,
  addDiagnosis,
  addTreatmentPlan,
  appendClinicalAmendment,
  getClinicalRecord,
  updateConsultationNote,
  updateDiagnosis,
  updateTreatmentPlan,
} from "../services/clinicalRecordService";
import {
  deletePatient,
  PatientDeleteStore,
} from "../services/patientService";
import { UserRole } from "../types";
import {
  ClinicalEncounterCreateSchema,
  ClinicalEncounterUpdateSchema,
  ClinicalAmendmentSchema,
  ConsultationNoteCreateSchema,
  DiagnosisCreateSchema,
  DiagnosisUpdateSchema,
  TreatmentPlanCreateSchema,
} from "../types/clinicalEncounter";
import { isAllowedClinicalEncounterTransition } from "../utils/clinicalEncounterStatus";
import { GET as getEncounter } from "../app/api/clinical-encounters/[encounterId]/route";
import {
  GET as getEncounters,
  POST as postEncounter,
} from "../app/api/clinical-encounters/route";
import { PUT as putEncounter } from "../app/api/clinical-encounters/[encounterId]/route";
import { GET as getClinicalRecordRoute } from "../app/api/clinical-encounters/[encounterId]/clinical-record/route";
import { POST as postDiagnosisRoute } from "../app/api/clinical-encounters/[encounterId]/diagnoses/route";

const DOCTOR_ID = "507f1f77bcf86cd799439011";
const OTHER_DOCTOR_ID = "507f1f77bcf86cd799439012";
const ADMIN_ID = "507f1f77bcf86cd799439013";
const RECEPTIONIST_ID = "507f1f77bcf86cd799439014";
const PATIENT_ID = "PAT-ABC234";
const ENCOUNTER_ID = "ENC-abcdefghijkl";
const ENCOUNTER_DATE = "2026-11-18";

const doctorActor: ClinicalEncounterActor = {
  userId: DOCTOR_ID,
  role: UserRole.DOCTOR,
};

class MemoryClinicalEncounterStore implements ClinicalEncounterStore {
  readonly patients = new Map<string, ClinicalPatientReference>([
    [PATIENT_ID, { id: "610f1f77bcf86cd799439011", patientId: PATIENT_ID }],
  ]);
  readonly users = new Map<string, ClinicalUserReference>([
    [DOCTOR_ID, { id: DOCTOR_ID, username: "doctor-one", role: UserRole.DOCTOR }],
    [OTHER_DOCTOR_ID, { id: OTHER_DOCTOR_ID, username: "doctor-two", role: UserRole.DOCTOR }],
    [ADMIN_ID, { id: ADMIN_ID, username: "admin-one", role: UserRole.ADMIN }],
    [
      RECEPTIONIST_ID,
      { id: RECEPTIONIST_ID, username: "reception-one", role: UserRole.RECEPTIONIST },
    ],
  ]);
  readonly encounters = new Map<string, ClinicalEncounterRecord>();
  connections = 0;
  private encounterCount = 0;

  async connect(): Promise<void> {
    this.connections += 1;
  }

  async findPatientByPatientId(
    patientId: string
  ): Promise<ClinicalPatientReference | null> {
    return this.patients.get(patientId) ?? null;
  }

  async findUserById(userId: string): Promise<ClinicalUserReference | null> {
    return this.users.get(userId) ?? null;
  }

  async createTransactional(input: {
    patientId: string;
    actor: ClinicalEncounterActor;
    encounterDate: Date;
  }): Promise<ClinicalEncounterTransactionResult> {
    const patient = this.patients.get(input.patientId);
    if (!patient) return { kind: "NOT_FOUND" };
    const doctor = this.users.get(input.actor.userId);
    if (
      !doctor ||
      doctor.role !== UserRole.DOCTOR ||
      input.actor.role !== UserRole.DOCTOR
    ) {
      return { kind: "FORBIDDEN" };
    }

    const now = new Date("2026-12-01T10:00:00.000Z");
    const encounterId = `ENC-${String(++this.encounterCount).padStart(12, "0")}`;
    const record: ClinicalEncounterRecord = {
      encounterId,
      patientObjectId: patient.id,
      patientId: patient.patientId,
      attendingDoctorObjectId: doctor.id,
      attendingDoctorName: doctor.username,
      encounterDate: input.encounterDate,
      status: "Draft",
      revision: 0,
      consultationNoteCount: 0,
      createdAt: now,
      updatedAt: now,
    };
    this.encounters.set(record.encounterId, record);
    return { kind: "CREATED", encounter: record };
  }

  async findByEncounterId(
    encounterId: string
  ): Promise<ClinicalEncounterRecord | null> {
    return this.encounters.get(encounterId) ?? null;
  }

  async listAll(): Promise<ClinicalEncounterRecord[]> {
    return [...this.encounters.values()];
  }

  async listByPatient(
    patientObjectId: string,
    attendingDoctorObjectId?: string
  ): Promise<ClinicalEncounterRecord[]> {
    return [...this.encounters.values()].filter(
      (record) =>
        record.patientObjectId === patientObjectId &&
        (!attendingDoctorObjectId ||
          record.attendingDoctorObjectId === attendingDoctorObjectId)
    );
  }

  async listByDoctor(
    attendingDoctorObjectId: string
  ): Promise<ClinicalEncounterRecord[]> {
    return [...this.encounters.values()].filter(
      (record) => record.attendingDoctorObjectId === attendingDoctorObjectId
    );
  }

  async updateOwnedOpen(input: {
    encounterId: string;
    attendingDoctorObjectId: string;
    expectedStatus: ClinicalEncounterRecord["status"];
    expectedRevision: number;
    requiresConsultationNote?: boolean;
    encounterDate?: Date;
    status?: ClinicalEncounterRecord["status"];
  }): Promise<ClinicalEncounterRecord | null> {
    const record = this.encounters.get(input.encounterId);
    if (
      !record ||
      record.attendingDoctorObjectId !== input.attendingDoctorObjectId ||
      record.status !== input.expectedStatus ||
      record.revision !== input.expectedRevision ||
      (input.requiresConsultationNote && record.consultationNoteCount < 1)
    ) {
      return null;
    }
    if (input.encounterDate) record.encounterDate = input.encounterDate;
    if (input.status) record.status = input.status;
    record.revision += 1;
    record.updatedAt = new Date("2026-12-02T10:00:00.000Z");
    return record;
  }
}

class MemoryClinicalRecordStore implements ClinicalRecordStore {
  readonly users = new Map<string, ClinicalUser>([
    [DOCTOR_ID, { id: DOCTOR_ID, username: "doctor-one", role: UserRole.DOCTOR }],
    [OTHER_DOCTOR_ID, { id: OTHER_DOCTOR_ID, username: "doctor-two", role: UserRole.DOCTOR }],
    [ADMIN_ID, { id: ADMIN_ID, username: "admin-one", role: UserRole.ADMIN }],
    [RECEPTIONIST_ID, { id: RECEPTIONIST_ID, username: "reception-one", role: UserRole.RECEPTIONIST }],
  ]);
  readonly records = new Map<string, ClinicalRecordSnapshot>();
  connections = 0;

  addEncounter(record: ClinicalEncounterRecord): void {
    this.records.set(record.encounterId, {
      encounterId: record.encounterId,
      attendingDoctor: record.attendingDoctorObjectId,
      status: record.status,
      revision: record.revision ?? undefined,
      diagnoses: [],
      consultationNotes: [],
      treatmentPlans: [],
      amendments: [],
    });
  }

  async connect(): Promise<void> {
    this.connections += 1;
  }

  async findUserById(userId: string): Promise<ClinicalUser | null> {
    return this.users.get(userId) ?? null;
  }

  async findRecord(encounterId: string): Promise<ClinicalRecordSnapshot | null> {
    return this.records.get(encounterId) ?? null;
  }

  async mutate(input: {
    encounterId: string;
    authorId: string;
    expectedRevision: number;
    mutation: ClinicalMutation;
  }): Promise<ClinicalRecordSnapshot | null> {
    const record = this.records.get(input.encounterId);
    if (
      !record ||
      record.attendingDoctor !== input.authorId ||
      record.revision !== input.expectedRevision
    ) {
      return null;
    }

    const mutation = input.mutation;
    if (mutation.kind === "appendAmendment") {
      if (record.status !== "Completed") return null;
      const { authorId: _authorId, ...entry } = mutation.amendment;
      void _authorId;
      record.amendments.push(entry);
    } else {
      if (record.status !== "Draft" && record.status !== "In Progress") return null;
      if (mutation.kind === "addDiagnosis") {
        const { createdBy: _createdBy, updatedBy: _updatedBy, ...entry } = mutation.entry;
        void _createdBy;
        void _updatedBy;
        if (entry.isPrimary) {
          record.diagnoses.forEach((diagnosis) => {
            diagnosis.isPrimary = false;
          });
        }
        record.diagnoses.push(entry);
      } else if (mutation.kind === "updateDiagnosis") {
        const diagnosis = record.diagnoses.find(
          (entry) => entry.diagnosisId === mutation.diagnosisId
        );
        if (!diagnosis) return null;
        Object.assign(diagnosis, mutation.patch, {
          updatedByName: mutation.updatedByName,
          updatedAt: mutation.updatedAt,
        });
        if (mutation.patch.isPrimary) {
          record.diagnoses.forEach((entry) => {
            if (entry.diagnosisId !== diagnosis.diagnosisId) entry.isPrimary = false;
          });
        }
      } else if (mutation.kind === "addConsultationNote") {
        const { createdBy: _createdBy, updatedBy: _updatedBy, ...entry } = mutation.entry;
        void _createdBy;
        void _updatedBy;
        record.consultationNotes.push(entry);
      } else if (mutation.kind === "updateConsultationNote") {
        const note = record.consultationNotes.find(
          (entry) => entry.noteId === mutation.noteId
        );
        if (!note) return null;
        Object.assign(note, mutation.patch, {
          updatedByName: mutation.updatedByName,
          updatedAt: mutation.updatedAt,
        });
      } else if (mutation.kind === "addTreatmentPlan") {
        const { createdBy: _createdBy, updatedBy: _updatedBy, ...entry } = mutation.entry;
        void _createdBy;
        void _updatedBy;
        record.treatmentPlans.push(entry);
      } else {
        const plan = record.treatmentPlans.find(
          (entry) => entry.planId === mutation.planId
        );
        if (!plan) return null;
        Object.assign(plan, mutation.patch, {
          updatedByName: mutation.updatedByName,
          updatedAt: mutation.updatedAt,
        });
      }
    }
    record.revision = input.expectedRevision + 1;
    return record;
  }
}

function actor(userId: string, role: UserRole): ClinicalEncounterActor {
  return { userId, role };
}

async function updateEncounter(
  store: MemoryClinicalEncounterStore,
  encounterId: string,
  update: { status?: ClinicalEncounterRecord["status"]; encounterDate?: string }
) {
  const record = store.encounters.get(encounterId);
  if (!record || record.revision === null) throw new Error("Missing test encounter.");
  return updateClinicalEncounter(
    encounterId,
    { ...update, expectedRevision: record.revision },
    doctorActor,
    store
  );
}

async function createDraft(
  store: MemoryClinicalEncounterStore,
  owner: ClinicalEncounterActor = doctorActor
): Promise<ClinicalEncounterRecord> {
  const result = await createClinicalEncounter(
    { patientId: PATIENT_ID, encounterDate: ENCOUNTER_DATE },
    owner,
    store
  );
  if (!result.success) throw new Error(result.message);
  return store.encounters.get(result.encounter.encounterId)!;
}

async function createClinicalRecordFixture(): Promise<{
  encounter: ClinicalEncounterRecord;
  encounterStore: MemoryClinicalEncounterStore;
  recordStore: MemoryClinicalRecordStore;
}> {
  const encounterStore = new MemoryClinicalEncounterStore();
  const encounter = await createDraft(encounterStore);
  const recordStore = new MemoryClinicalRecordStore();
  recordStore.addEncounter(encounter);
  return { encounter, encounterStore, recordStore };
}

async function tokenFor(role: UserRole, userId: string): Promise<string> {
  return signToken({
    userId,
    email: "synthetic@example.com",
    role,
  });
}

function request(
  path: string,
  method: string,
  token?: string,
  body?: string
): NextRequest {
  const headers = new Headers();
  if (token) headers.set("cookie", `prms_token=${token}`);
  if (body !== undefined) headers.set("content-type", "application/json");
  return new NextRequest(`http://localhost${path}`, { method, headers, body });
}

test("validates strict create and update contracts", () => {
  assert.equal(
    ClinicalEncounterCreateSchema.safeParse({
      patientId: PATIENT_ID,
      encounterDate: ENCOUNTER_DATE,
    }).success,
    true
  );
  assert.equal(
    ClinicalEncounterCreateSchema.safeParse({
      patientId: PATIENT_ID,
      encounterDate: ENCOUNTER_DATE,
      attendingDoctor: OTHER_DOCTOR_ID,
    }).success,
    false
  );
  assert.equal(
    ClinicalEncounterCreateSchema.safeParse({
      patientId: PATIENT_ID,
      encounterDate: "2026-02-31",
    }).success,
    false
  );
  assert.equal(
    ClinicalEncounterCreateSchema.safeParse({
      patientId: PATIENT_ID,
      encounterDate: ENCOUNTER_DATE,
      status: "Completed",
    }).success,
    false
  );
  assert.equal(
    ClinicalEncounterUpdateSchema.safeParse({
      patient: "610f1f77bcf86cd799439011",
    }).success,
    false
  );
  assert.equal(
    ClinicalEncounterUpdateSchema.safeParse({
      _id: "610f1f77bcf86cd799439011",
    }).success,
    false
  );
  assert.equal(
    ClinicalEncounterUpdateSchema.safeParse({ status: "Unknown" }).success,
    false
  );
});

test("validates clinical entry limits, optional codes, and typed amendment contracts", () => {
  assert.equal(
    DiagnosisCreateSchema.safeParse({
      expectedRevision: 0,
      description: "x".repeat(500),
      code: "A12",
      codeSystem: "local",
    }).success,
    true
  );
  assert.equal(
    DiagnosisCreateSchema.safeParse({
      expectedRevision: 0,
      description: "x".repeat(501),
    }).success,
    false
  );
  assert.equal(
    DiagnosisCreateSchema.safeParse({
      expectedRevision: 0,
      description: "  ",
    }).success,
    false
  );
  assert.equal(
    DiagnosisCreateSchema.safeParse({
      expectedRevision: 0,
      description: "Synthetic diagnosis",
      code: "A12",
    }).success,
    false
  );
  assert.equal(
    DiagnosisUpdateSchema.safeParse({
      expectedRevision: 3,
      codeSystem: "local",
    }).success,
    false
  );
  assert.equal(
    ConsultationNoteCreateSchema.safeParse({
      expectedRevision: 0,
      noteType: "Initial",
      assessment: "Synthetic assessment",
    }).success,
    true
  );
  assert.equal(
    ConsultationNoteCreateSchema.safeParse({
      expectedRevision: 0,
      noteType: "Progress",
      assessment: " ",
    }).success,
    false
  );
  assert.equal(
    TreatmentPlanCreateSchema.safeParse({
      expectedRevision: 0,
      title: "Synthetic plan",
      details: "Synthetic plan details",
      reviewDate: "2026-02-31",
    }).success,
    false
  );
  assert.equal(
    ClinicalAmendmentSchema.safeParse({
      expectedRevision: 1,
      targetType: "Diagnosis",
      targetId: "DGN-abcdefghijkl",
      reason: "Correcting a documentation error",
      correctedContent: {
        noteType: "Initial",
        assessment: "Wrong target content",
      },
    }).success,
    false
  );
  assert.equal(
    ClinicalAmendmentSchema.safeParse({
      expectedRevision: 1,
      targetType: "ConsultationNote",
      targetId: "NOTE-abcdefghijkl",
      reason: "Correcting a documentation error",
      correctedContent: {
        noteType: "Initial",
        assessment: "Corrected synthetic assessment",
      },
    }).success,
    true
  );
});

test("enforces clinical content limits and amendment types in Mongoose persistence", () => {
  const author = "507f1f77bcf86cd799439011";
  const base = {
    encounterId: ENCOUNTER_ID,
    patient: "610f1f77bcf86cd799439011",
    attendingDoctor: author,
    encounterDate: new Date("2026-11-18T00:00:00.000Z"),
  };
  const authorship = {
    createdBy: author,
    createdByName: "synthetic-doctor",
    updatedBy: author,
    updatedByName: "synthetic-doctor",
    createdAt: new Date("2026-11-18T00:00:00.000Z"),
    updatedAt: new Date("2026-11-18T00:00:00.000Z"),
  };

  const newEncounter = new ClinicalEncounterModel(base);
  assert.equal(newEncounter.revision, 0);

  const unpairedDiagnosisCode = new ClinicalEncounterModel({
    ...base,
    diagnoses: [
      {
        diagnosisId: "DGN-abcdefghijkl",
        description: "Synthetic diagnosis",
        code: "A12",
        ...authorship,
      },
    ],
  });
  assert.ok(unpairedDiagnosisCode.validateSync()?.errors["diagnoses.0.code"]);

  const invalidDiagnosis = new ClinicalEncounterModel({
    ...base,
    diagnoses: [
      {
        diagnosisId: "DGN-abcdefghijkl",
        description: "x".repeat(501),
        ...authorship,
      },
    ],
  });
  assert.ok(invalidDiagnosis.validateSync()?.errors["diagnoses.0.description"]);

  const invalidNote = new ClinicalEncounterModel({
    ...base,
    consultationNotes: [
      {
        noteId: "NOTE-abcdefghijkl",
        noteType: "Initial",
        assessment: "x".repeat(5_001),
        ...authorship,
      },
    ],
  });
  assert.ok(invalidNote.validateSync()?.errors["consultationNotes.0.assessment"]);

  const invalidPlan = new ClinicalEncounterModel({
    ...base,
    treatmentPlans: [
      {
        planId: "PLAN-abcdefghijkl",
        title: "Synthetic plan",
        details: "x".repeat(5_001),
        ...authorship,
      },
    ],
  });
  assert.ok(invalidPlan.validateSync()?.errors["treatmentPlans.0.details"]);

  const invalidAmendment = new ClinicalEncounterModel({
    ...base,
    amendments: [
      {
        amendmentId: "AMD-abcdefghijkl",
        targetType: "Diagnosis",
        targetId: "DGN-abcdefghijkl",
        reason: "Synthetic correction reason",
        correctedContent: {
          noteType: "Initial",
          assessment: "Wrong amendment content type",
        },
        authorId: author,
        authorName: "synthetic-doctor",
        createdAt: new Date("2026-11-18T00:00:00.000Z"),
      },
    ],
  });
  assert.ok(invalidAmendment.validateSync()?.errors["amendments.0.correctedContent"]);
});

test("creates Draft encounters with the authenticated Doctor as author", async () => {
  const store = new MemoryClinicalEncounterStore();
  const result = await createClinicalEncounter(
    { patientId: PATIENT_ID, encounterDate: ENCOUNTER_DATE },
    doctorActor,
    store
  );

  assert.equal(result.success, true);
  if (!result.success) return;
  const persisted = store.encounters.get(result.encounter.encounterId);
  assert.equal(persisted?.attendingDoctorObjectId, DOCTOR_ID);
  assert.equal(persisted?.status, "Draft");
  assert.equal(persisted?.revision, 0);
  assert.equal(result.encounter.revision, 0);
  assert.equal(result.encounter.attendingDoctorName, "doctor-one");
  assert.equal("patientObjectId" in result.encounter, false);
  assert.equal("_id" in result.encounter, false);
});

test("rejects invalid patient references, dates, authors, and internal fields", async () => {
  const store = new MemoryClinicalEncounterStore();
  const missingPatient = await createClinicalEncounter(
    { patientId: "PAT-ZZZZZZ", encounterDate: ENCOUNTER_DATE },
    doctorActor,
    store
  );
  assert.equal(missingPatient.success, false);
  if (!missingPatient.success) assert.equal(missingPatient.reason, "NOT_FOUND");

  const invalidDate = await createClinicalEncounter(
    { patientId: PATIENT_ID, encounterDate: "2026-02-30" },
    doctorActor,
    store
  );
  assert.equal(invalidDate.success, false);
  if (!invalidDate.success) assert.equal(invalidDate.reason, "VALIDATION");

  const suppliedAuthor = await createClinicalEncounter(
    {
      patientId: PATIENT_ID,
      encounterDate: ENCOUNTER_DATE,
      attendingDoctor: OTHER_DOCTOR_ID,
    },
    doctorActor,
    store
  );
  assert.equal(suppliedAuthor.success, false);
  if (!suppliedAuthor.success) assert.equal(suppliedAuthor.reason, "VALIDATION");

  const suppliedMongoId = await updateClinicalEncounter(
    ENCOUNTER_ID,
    {
      expectedRevision: 0,
      _id: "610f1f77bcf86cd799439011",
      status: "In Progress",
    },
    doctorActor,
    store
  );
  assert.equal(suppliedMongoId.success, false);
  if (!suppliedMongoId.success) assert.equal(suppliedMongoId.reason, "VALIDATION");
});

test("encounter creation fails after Patient deletion and failed transactions leave no Encounter", async () => {
  const deletedStore = new MemoryClinicalEncounterStore();
  deletedStore.patients.delete(PATIENT_ID);

  const deletedPatientResult = await createClinicalEncounter(
    { patientId: PATIENT_ID, encounterDate: ENCOUNTER_DATE },
    doctorActor,
    deletedStore
  );
  assert.equal(deletedPatientResult.success, false);
  if (!deletedPatientResult.success) {
    assert.equal(deletedPatientResult.reason, "NOT_FOUND");
  }
  assert.equal(deletedStore.encounters.size, 0);

  class FailedTransactionStore extends MemoryClinicalEncounterStore {
    override async createTransactional(): Promise<ClinicalEncounterTransactionResult> {
      return { kind: "SERVER_ERROR" };
    }
  }

  const failedStore = new FailedTransactionStore();
  const failedResult = await createClinicalEncounter(
    { patientId: PATIENT_ID, encounterDate: ENCOUNTER_DATE },
    doctorActor,
    failedStore
  );
  assert.equal(failedResult.success, false);
  if (!failedResult.success) {
    assert.equal(failedResult.reason, "SERVER_ERROR");
  }
  assert.equal(failedStore.encounters.size, 0);

  const failedDeletionStore: PatientDeleteStore = {
    async deletePatientIfNoClinicalEncounters() {
      return {
        success: false,
        reason: "SERVER_ERROR",
        message: "Unable to delete patient. Please try again.",
      };
    },
  };
  const failedDeletion = await deletePatient(PATIENT_ID, failedDeletionStore);
  assert.equal(failedDeletion.success, false);
});

test("enforces role access, read-only administration, and Doctor ownership", async () => {
  const store = new MemoryClinicalEncounterStore();
  const owned = await createDraft(store);
  const otherOwned = await createDraft(store, actor(OTHER_DOCTOR_ID, UserRole.DOCTOR));

  const doctorList = await getClinicalEncounters(doctorActor, undefined, store);
  assert.equal(doctorList.success, true);
  if (doctorList.success) assert.equal(doctorList.encounters.length, 1);

  const adminRead = await getClinicalEncounter(
    otherOwned.encounterId,
    actor(ADMIN_ID, UserRole.ADMIN),
    store
  );
  assert.equal(adminRead.success, true);

  const receptionistRead = await getClinicalEncounters(
    actor(RECEPTIONIST_ID, UserRole.RECEPTIONIST),
    undefined,
    store
  );
  assert.equal(receptionistRead.success, false);
  if (!receptionistRead.success) assert.equal(receptionistRead.reason, "FORBIDDEN");

  const guessedRead = await getClinicalEncounter(
    otherOwned.encounterId,
    doctorActor,
    store
  );
  assert.equal(guessedRead.success, false);
  if (!guessedRead.success) assert.equal(guessedRead.reason, "FORBIDDEN");

  const otherUpdate = await updateClinicalEncounter(
    otherOwned.encounterId,
    { expectedRevision: otherOwned.revision ?? 0, status: "In Progress" },
    doctorActor,
    store
  );
  assert.equal(otherUpdate.success, false);
  if (!otherUpdate.success) assert.equal(otherUpdate.reason, "FORBIDDEN");

  const adminUpdate = await updateClinicalEncounter(
    owned.encounterId,
    { expectedRevision: owned.revision ?? 0, status: "In Progress" },
    actor(ADMIN_ID, UserRole.ADMIN),
    store
  );
  assert.equal(adminUpdate.success, false);
  if (!adminUpdate.success) assert.equal(adminUpdate.reason, "FORBIDDEN");
});

test("blocks permanent patient deletion when clinical encounters reference it", async () => {
  let deleteCalled = false;
  const store: PatientDeleteStore = {
    async deletePatientIfNoClinicalEncounters(patientId) {
      if (patientId === PATIENT_ID) {
        return {
          success: false,
          reason: "CONFLICT",
          message: "Patients with clinical encounters cannot be deleted.",
        };
      }
      deleteCalled = true;
      return { success: true, patientId };
    },
  };

  const result = await deletePatient(PATIENT_ID, store);
  assert.equal(result.success, false);
  if (!result.success) assert.equal(result.reason, "CONFLICT");
  assert.equal(deleteCalled, false);

  const noHistoryStore: PatientDeleteStore = {
    async deletePatientIfNoClinicalEncounters(patientId) {
      deleteCalled = true;
      return { success: true, patientId };
    },
  };
  const deleted = await deletePatient(PATIENT_ID, noHistoryStore);
  assert.equal(deleted.success, true);
  if (deleted.success) assert.equal(deleted.patientId, PATIENT_ID);
  assert.equal(deleteCalled, true);
});

test("supports multiple clinical entries, field updates, and primary-diagnosis uniqueness", async () => {
  const { encounter, recordStore } = await createClinicalRecordFixture();
  const firstDiagnosis = await addDiagnosis(
    encounter.encounterId,
    { expectedRevision: 0, description: "Synthetic diagnosis one", isPrimary: true },
    doctorActor,
    recordStore
  );
  assert.equal(firstDiagnosis.success, true);
  if (!firstDiagnosis.success) return;

  const secondDiagnosis = await addDiagnosis(
    encounter.encounterId,
    {
      expectedRevision: firstDiagnosis.record.revision,
      description: "Synthetic diagnosis two",
      isPrimary: true,
    },
    doctorActor,
    recordStore
  );
  assert.equal(secondDiagnosis.success, true);
  if (!secondDiagnosis.success) return;
  assert.equal(secondDiagnosis.record.diagnoses.length, 2);
  assert.equal(secondDiagnosis.record.diagnoses.filter((entry) => entry.isPrimary).length, 1);
  assert.equal(secondDiagnosis.record.diagnoses[0].isPrimary, false);

  const updatedDiagnosis = await updateDiagnosis(
    encounter.encounterId,
    secondDiagnosis.record.diagnoses[1].diagnosisId,
    {
      expectedRevision: secondDiagnosis.record.revision,
      description: "Updated synthetic diagnosis",
    },
    doctorActor,
    recordStore
  );
  assert.equal(updatedDiagnosis.success, true);
  if (!updatedDiagnosis.success) return;

  const firstNote = await addConsultationNote(
    encounter.encounterId,
    {
      expectedRevision: updatedDiagnosis.record.revision,
      noteType: "Initial",
      assessment: "Synthetic initial assessment",
    },
    doctorActor,
    recordStore
  );
  assert.equal(firstNote.success, true);
  if (!firstNote.success) return;
  const secondNote = await addConsultationNote(
    encounter.encounterId,
    {
      expectedRevision: firstNote.record.revision,
      noteType: "Progress",
      assessment: "Synthetic progress assessment",
    },
    doctorActor,
    recordStore
  );
  assert.equal(secondNote.success, true);
  if (!secondNote.success) return;
  assert.equal(secondNote.record.consultationNotes.length, 2);

  const updatedNote = await updateConsultationNote(
    encounter.encounterId,
    secondNote.record.consultationNotes[0].noteId,
    {
      expectedRevision: secondNote.record.revision,
      assessment: "Updated synthetic assessment",
    },
    doctorActor,
    recordStore
  );
  assert.equal(updatedNote.success, true);
  if (!updatedNote.success) return;

  const firstPlan = await addTreatmentPlan(
    encounter.encounterId,
    {
      expectedRevision: updatedNote.record.revision,
      title: "Synthetic plan one",
      details: "Synthetic plan details",
      reviewDate: "2026-12-20",
    },
    doctorActor,
    recordStore
  );
  assert.equal(firstPlan.success, true);
  if (!firstPlan.success) return;
  const secondPlan = await addTreatmentPlan(
    encounter.encounterId,
    {
      expectedRevision: firstPlan.record.revision,
      title: "Synthetic plan two",
      details: "Additional synthetic plan details",
    },
    doctorActor,
    recordStore
  );
  assert.equal(secondPlan.success, true);
  if (!secondPlan.success) return;
  assert.equal(secondPlan.record.treatmentPlans.length, 2);

  const updatedPlan = await updateTreatmentPlan(
    encounter.encounterId,
    secondPlan.record.treatmentPlans[0].planId,
    {
      expectedRevision: secondPlan.record.revision,
      title: "Updated synthetic plan",
    },
    doctorActor,
    recordStore
  );
  assert.equal(updatedPlan.success, true);
  if (!updatedPlan.success) return;
  assert.equal(updatedPlan.record.revision, 9);
  assert.equal(updatedPlan.record.treatmentPlans[0].reviewDate, "2026-12-20");
  assert.equal("_id" in updatedPlan.record, false);
  assert.equal("attendingDoctor" in updatedPlan.record, false);
  assert.equal("createdBy" in updatedPlan.record.diagnoses[0], false);
});

test("requires a consultation note for completion and keeps other entry types optional", async () => {
  const { encounter, encounterStore, recordStore } =
    await createClinicalRecordFixture();
  const started = await updateEncounter(encounterStore, encounter.encounterId, {
    status: "In Progress",
  });
  assert.equal(started.success, true);
  if (!started.success) return;

  const snapshot = recordStore.records.get(encounter.encounterId)!;
  snapshot.status = "In Progress";
  snapshot.revision = started.encounter.revision;

  const missingNote = await updateEncounter(encounterStore, encounter.encounterId, {
    status: "Completed",
  });
  assert.equal(missingNote.success, false);
  if (!missingNote.success) assert.equal(missingNote.reason, "CONFLICT");

  const note = await addConsultationNote(
    encounter.encounterId,
    {
      expectedRevision: snapshot.revision,
      noteType: "Initial",
      assessment: "Synthetic completion assessment",
    },
    doctorActor,
    recordStore
  );
  assert.equal(note.success, true);
  if (!note.success) return;
  encounter.revision = note.record.revision;
  encounter.consultationNoteCount = note.record.consultationNotes.length;

  const completed = await updateEncounter(encounterStore, encounter.encounterId, {
    status: "Completed",
  });
  assert.equal(completed.success, true);
  if (!completed.success) return;
  note.record.status = "Completed";
  note.record.revision = completed.encounter.revision;
  assert.equal(note.record.diagnoses.length, 0);
  assert.equal(note.record.treatmentPlans.length, 0);

  const editAfterCompletion = await updateConsultationNote(
    encounter.encounterId,
    note.record.consultationNotes[0].noteId,
    { expectedRevision: note.record.revision, assessment: "Late edit" },
    doctorActor,
    recordStore
  );
  assert.equal(editAfterCompletion.success, false);
  if (!editAfterCompletion.success) {
    assert.equal(editAfterCompletion.reason, "CONFLICT");
  }
});

test("refuses legacy records until the explicit revision migration has run", async () => {
  const { encounter, recordStore } = await createClinicalRecordFixture();
  recordStore.records.get(encounter.encounterId)!.revision = undefined;

  const readResult = await getClinicalRecord(
    encounter.encounterId,
    doctorActor,
    recordStore
  );
  assert.equal(readResult.success, false);
  if (!readResult.success) assert.equal(readResult.reason, "MIGRATION_REQUIRED");

  const writeResult = await addDiagnosis(
    encounter.encounterId,
    { expectedRevision: 0, description: "Must not use an assumed revision" },
    doctorActor,
    recordStore
  );
  assert.equal(writeResult.success, false);
  if (!writeResult.success) {
    assert.equal(writeResult.reason, "MIGRATION_REQUIRED");
  }
});

test("uses compare-and-swap revisions and only the authoring Doctor may amend", async () => {
  const { encounter, recordStore } = await createClinicalRecordFixture();
  const [diagnosisResult, planResult] = await Promise.all([
    addDiagnosis(
      encounter.encounterId,
      { expectedRevision: 0, description: "Synthetic diagnosis" },
      doctorActor,
      recordStore
    ),
    addTreatmentPlan(
      encounter.encounterId,
      { expectedRevision: 0, title: "Synthetic plan", details: "Synthetic details" },
      doctorActor,
      recordStore
    ),
  ]);
  const successfulWrites = [diagnosisResult, planResult].filter(
    (result) => result.success
  );
  const failedWrites = [diagnosisResult, planResult].filter(
    (result) => !result.success
  );
  assert.equal(successfulWrites.length, 1);
  assert.equal(failedWrites.length, 1);
  if (!failedWrites[0].success) assert.equal(failedWrites[0].reason, "CONFLICT");
  const snapshot = recordStore.records.get(encounter.encounterId)!;
  assert.equal(snapshot.revision, 1);
  assert.equal(
    snapshot.diagnoses.length + snapshot.treatmentPlans.length,
    1
  );

  const staleWrite = await addConsultationNote(
    encounter.encounterId,
    {
      expectedRevision: 0,
      noteType: "Initial",
      assessment: "Stale synthetic note",
    },
    doctorActor,
    recordStore
  );
  assert.equal(staleWrite.success, false);
  if (!staleWrite.success) assert.equal(staleWrite.reason, "CONFLICT");

  const forbiddenOtherDoctor = await addDiagnosis(
    encounter.encounterId,
    { expectedRevision: 1, description: "Unauthorized synthetic diagnosis" },
    actor(OTHER_DOCTOR_ID, UserRole.DOCTOR),
    recordStore
  );
  assert.equal(forbiddenOtherDoctor.success, false);
  if (!forbiddenOtherDoctor.success) {
    assert.equal(forbiddenOtherDoctor.reason, "FORBIDDEN");
  }

  const administratorRead = await getClinicalRecord(
    encounter.encounterId,
    actor(ADMIN_ID, UserRole.ADMIN),
    recordStore
  );
  assert.equal(administratorRead.success, true);
  const administratorWrite = await addDiagnosis(
    encounter.encounterId,
    { expectedRevision: 1, description: "Admin write attempt" },
    actor(ADMIN_ID, UserRole.ADMIN),
    recordStore
  );
  assert.equal(administratorWrite.success, false);
  if (!administratorWrite.success) {
    assert.equal(administratorWrite.reason, "FORBIDDEN");
  }

  const receptionistRead = await getClinicalRecord(
    encounter.encounterId,
    actor(RECEPTIONIST_ID, UserRole.RECEPTIONIST),
    recordStore
  );
  assert.equal(receptionistRead.success, false);
  if (!receptionistRead.success) {
    assert.equal(receptionistRead.reason, "FORBIDDEN");
  }
  const receptionistWrite = await addDiagnosis(
    encounter.encounterId,
    { expectedRevision: 1, description: "Receptionist write attempt" },
    actor(RECEPTIONIST_ID, UserRole.RECEPTIONIST),
    recordStore
  );
  assert.equal(receptionistWrite.success, false);
  if (!receptionistWrite.success) {
    assert.equal(receptionistWrite.reason, "FORBIDDEN");
  }
  const otherDoctorRead = await getClinicalRecord(
    encounter.encounterId,
    actor(OTHER_DOCTOR_ID, UserRole.DOCTOR),
    recordStore
  );
  assert.equal(otherDoctorRead.success, false);
  if (!otherDoctorRead.success) {
    assert.equal(otherDoctorRead.reason, "FORBIDDEN");
  }

  const originalDiagnosis = snapshot.diagnoses[0];
  snapshot.status = "Completed";
  const amendment = await appendClinicalAmendment(
    encounter.encounterId,
    {
      expectedRevision: 1,
      targetType: "Diagnosis",
      targetId: originalDiagnosis.diagnosisId,
      reason: "Correcting a synthetic documentation error",
      correctedContent: { description: "Corrected synthetic diagnosis" },
    },
    doctorActor,
    recordStore
  );
  assert.equal(amendment.success, true);
  if (!amendment.success) return;
  assert.equal(amendment.record.revision, 2);
  assert.equal(amendment.record.diagnoses[0].description, "Synthetic diagnosis");
  assert.equal(amendment.record.amendments.length, 1);
  assert.equal(amendment.record.amendments[0].targetType, "Diagnosis");
  assert.equal(
    amendment.record.amendments[0].correctedContent.description,
    "Corrected synthetic diagnosis"
  );

  const administratorAmendment = await appendClinicalAmendment(
    encounter.encounterId,
    {
      expectedRevision: 2,
      targetType: "Diagnosis",
      targetId: originalDiagnosis.diagnosisId,
      reason: "Administrator bypass attempt",
      correctedContent: { description: "Administrator correction" },
    },
    actor(ADMIN_ID, UserRole.ADMIN),
    recordStore
  );
  assert.equal(administratorAmendment.success, false);
  if (!administratorAmendment.success) {
    assert.equal(administratorAmendment.reason, "FORBIDDEN");
  }

  const otherAmendment = await appendClinicalAmendment(
    encounter.encounterId,
    {
      expectedRevision: 2,
      targetType: "Diagnosis",
      targetId: originalDiagnosis.diagnosisId,
      reason: "Unauthorized synthetic amendment",
      correctedContent: { description: "Unauthorized correction" },
    },
    actor(OTHER_DOCTOR_ID, UserRole.DOCTOR),
    recordStore
  );
  assert.equal(otherAmendment.success, false);
  if (!otherAmendment.success) assert.equal(otherAmendment.reason, "FORBIDDEN");
});

test("rejects malformed or unauthorised clinical Route Handler requests", async () => {
  const unauthenticated = await getClinicalRecordRoute(
    request(`/api/clinical-encounters/${ENCOUNTER_ID}/clinical-record`, "GET"),
    { params: Promise.resolve({ encounterId: ENCOUNTER_ID }) }
  );
  assert.equal(unauthenticated.status, 401);

  const invalidToken = await getClinicalRecordRoute(
    request(
      `/api/clinical-encounters/${ENCOUNTER_ID}/clinical-record`,
      "GET",
      "not-a-valid-token"
    ),
    { params: Promise.resolve({ encounterId: ENCOUNTER_ID }) }
  );
  assert.equal(invalidToken.status, 401);

  const receptionist = await tokenFor(UserRole.RECEPTIONIST, RECEPTIONIST_ID);
  const deniedRead = await getClinicalRecordRoute(
    request(
      `/api/clinical-encounters/${ENCOUNTER_ID}/clinical-record`,
      "GET",
      receptionist
    ),
    { params: Promise.resolve({ encounterId: ENCOUNTER_ID }) }
  );
  assert.equal(deniedRead.status, 403);

  const admin = await tokenFor(UserRole.ADMIN, ADMIN_ID);
  const deniedWrite = await postDiagnosisRoute(
    request(
      `/api/clinical-encounters/${ENCOUNTER_ID}/diagnoses`,
      "POST",
      admin,
      JSON.stringify({
        expectedRevision: 0,
        description: "Administrator write attempt",
      })
    ),
    { params: Promise.resolve({ encounterId: ENCOUNTER_ID }) }
  );
  assert.equal(deniedWrite.status, 403);

  const doctor = await tokenFor(UserRole.DOCTOR, DOCTOR_ID);
  const malformedJson = await postDiagnosisRoute(
    request(
      `/api/clinical-encounters/${ENCOUNTER_ID}/diagnoses`,
      "POST",
      doctor,
      "{invalid"
    ),
    { params: Promise.resolve({ encounterId: ENCOUNTER_ID }) }
  );
  assert.equal(malformedJson.status, 400);

  const invalidContract = await postDiagnosisRoute(
    request(
      `/api/clinical-encounters/${ENCOUNTER_ID}/diagnoses`,
      "POST",
      doctor,
      JSON.stringify({ expectedRevision: 0, description: "x".repeat(501) })
    ),
    { params: Promise.resolve({ encounterId: ENCOUNTER_ID }) }
  );
  assert.equal(invalidContract.status, 400);
});

test("coordinates creation and deletion deterministically when creation commits first", async () => {
  let deletionStartedResolve!: () => void;
  let deletionContinueResolve!: () => void;
  const deletionStarted = new Promise<void>((resolve) => {
    deletionStartedResolve = resolve;
  });
  const deletionContinue = new Promise<void>((resolve) => {
    deletionContinueResolve = resolve;
  });

  const encounterStore = new MemoryClinicalEncounterStore();
  const encounterCreation = createClinicalEncounter(
    { patientId: PATIENT_ID, encounterDate: ENCOUNTER_DATE },
    doctorActor,
    encounterStore
  );

  const deletionStore: PatientDeleteStore = {
    async deletePatientIfNoClinicalEncounters(patientId) {
      deletionStartedResolve();
      await deletionContinue;
      if (encounterStore.encounters.size > 0) {
        return {
          success: false,
          reason: "CONFLICT",
          message: "Patients with clinical encounters cannot be deleted.",
        };
      }
      return { success: true, patientId };
    },
  };

  const deletion = deletePatient(PATIENT_ID, deletionStore);
  await deletionStarted;

  const creationResult = await encounterCreation;
  deletionContinueResolve();
  const deletionResult = await deletion;

  assert.equal(creationResult.success, true);
  assert.equal(deletionResult.success, false);
  if (!deletionResult.success) {
    assert.equal(deletionResult.reason, "CONFLICT");
  }
});

test("supports valid lifecycle transitions and makes terminal states immutable", async () => {
  const store = new MemoryClinicalEncounterStore();
  const draft = await createDraft(store);

  const dateUpdate = await updateEncounter(store, draft.encounterId, {
    encounterDate: "2026-11-19",
  });
  assert.equal(dateUpdate.success, true);
  if (dateUpdate.success) {
    assert.equal(dateUpdate.encounter.encounterDate, "2026-11-19");
  }

  const invalidTransition = await updateEncounter(store, draft.encounterId, {
    status: "Completed",
  });
  assert.equal(invalidTransition.success, false);
  if (!invalidTransition.success) assert.equal(invalidTransition.reason, "CONFLICT");

  const started = await updateEncounter(store, draft.encounterId, {
    status: "In Progress",
  });
  assert.equal(started.success, true);
  if (started.success) assert.equal(started.encounter.status, "In Progress");

  const completionWithoutNote = await updateEncounter(store, draft.encounterId, {
    status: "Completed",
  });
  assert.equal(completionWithoutNote.success, false);
  if (!completionWithoutNote.success) {
    assert.equal(completionWithoutNote.reason, "CONFLICT");
  }
  assert.equal(draft.status, "In Progress");

  draft.consultationNoteCount = 1;
  const completed = await updateEncounter(store, draft.encounterId, {
    status: "Completed",
  });
  assert.equal(completed.success, true);
  if (completed.success) assert.equal(completed.encounter.status, "Completed");

  const reopenCompleted = await updateEncounter(store, draft.encounterId, {
    status: "In Progress",
  });
  assert.equal(reopenCompleted.success, false);
  if (!reopenCompleted.success) assert.equal(reopenCompleted.reason, "CONFLICT");

  const cancelledDraft = await createDraft(store);
  const cancelled = await updateEncounter(store, cancelledDraft.encounterId, {
    status: "Cancelled",
  });
  assert.equal(cancelled.success, true);
  if (cancelled.success) assert.equal(cancelled.encounter.status, "Cancelled");

  const reopenCancelled = await updateEncounter(store, cancelledDraft.encounterId, {
    status: "Draft",
  });
  assert.equal(reopenCancelled.success, false);
  if (!reopenCancelled.success) assert.equal(reopenCancelled.reason, "CONFLICT");

  const inProgressDraft = await createDraft(store);
  await updateEncounter(store, inProgressDraft.encounterId, {
    status: "In Progress",
  });
  const cancelledInProgress = await updateEncounter(
    store,
    inProgressDraft.encounterId,
    { status: "Cancelled" }
  );
  assert.equal(cancelledInProgress.success, true);
  if (cancelledInProgress.success) {
    assert.equal(cancelledInProgress.encounter.status, "Cancelled");
  }

  assert.equal(isAllowedClinicalEncounterTransition("Draft", "In Progress"), true);
  assert.equal(isAllowedClinicalEncounterTransition("In Progress", "Completed"), true);
  assert.equal(isAllowedClinicalEncounterTransition("Completed", "Draft"), false);
});

test("returns 401/403 at protected Route Handler boundaries and 400 for malformed JSON", async () => {
  const noToken = await getEncounters(request("/api/clinical-encounters", "GET"));
  assert.equal(noToken.status, 401);

  const receptionist = await tokenFor(UserRole.RECEPTIONIST, RECEPTIONIST_ID);
  const deniedList = await getEncounters(
    request("/api/clinical-encounters", "GET", receptionist)
  );
  assert.equal(deniedList.status, 403);

  const admin = await tokenFor(UserRole.ADMIN, ADMIN_ID);
  const deniedCreate = await postEncounter(
    request(
      "/api/clinical-encounters",
      "POST",
      admin,
      JSON.stringify({ patientId: PATIENT_ID, encounterDate: ENCOUNTER_DATE })
    )
  );
  assert.equal(deniedCreate.status, 403);

  const deniedUpdate = await putEncounter(
    request(
      `/api/clinical-encounters/${ENCOUNTER_ID}`,
      "PUT",
      admin,
      JSON.stringify({ status: "Cancelled" })
    ),
    { params: Promise.resolve({ encounterId: ENCOUNTER_ID }) }
  );
  assert.equal(deniedUpdate.status, 403);

  const doctor = await tokenFor(UserRole.DOCTOR, DOCTOR_ID);
  const malformedCreate = await postEncounter(
    request("/api/clinical-encounters", "POST", doctor, "{invalid")
  );
  assert.equal(malformedCreate.status, 400);

  const malformedUpdate = await putEncounter(
    request(`/api/clinical-encounters/${ENCOUNTER_ID}`, "PUT", doctor, "{invalid"),
    { params: Promise.resolve({ encounterId: ENCOUNTER_ID }) }
  );
  assert.equal(malformedUpdate.status, 400);

  const suppliedAuthor = await postEncounter(
    request(
      "/api/clinical-encounters",
      "POST",
      doctor,
      JSON.stringify({
        patientId: PATIENT_ID,
        encounterDate: ENCOUNTER_DATE,
        attendingDoctor: OTHER_DOCTOR_ID,
      })
    )
  );
  assert.equal(suppliedAuthor.status, 400);

  const deniedEncounterRead = await getEncounter(
    request(`/api/clinical-encounters/${ENCOUNTER_ID}`, "GET", receptionist),
    { params: Promise.resolve({ encounterId: ENCOUNTER_ID }) }
  );
  assert.equal(deniedEncounterRead.status, 403);
});
