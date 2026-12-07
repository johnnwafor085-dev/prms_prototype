import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";
import { signToken } from "../lib/jwt";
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
  deletePatient,
  PatientDeleteStore,
} from "../services/patientService";
import { UserRole } from "../types";
import {
  ClinicalEncounterCreateSchema,
  ClinicalEncounterUpdateSchema,
} from "../types/clinicalEncounter";
import { isAllowedClinicalEncounterTransition } from "../utils/clinicalEncounterStatus";
import { GET as getEncounter } from "../app/api/clinical-encounters/[encounterId]/route";
import {
  GET as getEncounters,
  POST as postEncounter,
} from "../app/api/clinical-encounters/route";
import { PUT as putEncounter } from "../app/api/clinical-encounters/[encounterId]/route";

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
    encounterDate?: Date;
    status?: ClinicalEncounterRecord["status"];
  }): Promise<ClinicalEncounterRecord | null> {
    const record = this.encounters.get(input.encounterId);
    if (
      !record ||
      record.attendingDoctorObjectId !== input.attendingDoctorObjectId ||
      record.status !== input.expectedStatus
    ) {
      return null;
    }
    if (input.encounterDate) record.encounterDate = input.encounterDate;
    if (input.status) record.status = input.status;
    record.updatedAt = new Date("2026-12-02T10:00:00.000Z");
    return record;
  }
}

function actor(userId: string, role: UserRole): ClinicalEncounterActor {
  return { userId, role };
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
    { _id: "610f1f77bcf86cd799439011", status: "In Progress" },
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
    { status: "In Progress" },
    doctorActor,
    store
  );
  assert.equal(otherUpdate.success, false);
  if (!otherUpdate.success) assert.equal(otherUpdate.reason, "FORBIDDEN");

  const adminUpdate = await updateClinicalEncounter(
    owned.encounterId,
    { status: "In Progress" },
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

  const dateUpdate = await updateClinicalEncounter(
    draft.encounterId,
    { encounterDate: "2026-11-19" },
    doctorActor,
    store
  );
  assert.equal(dateUpdate.success, true);
  if (dateUpdate.success) {
    assert.equal(dateUpdate.encounter.encounterDate, "2026-11-19");
  }

  const invalidTransition = await updateClinicalEncounter(
    draft.encounterId,
    { status: "Completed" },
    doctorActor,
    store
  );
  assert.equal(invalidTransition.success, false);
  if (!invalidTransition.success) assert.equal(invalidTransition.reason, "CONFLICT");

  const started = await updateClinicalEncounter(
    draft.encounterId,
    { status: "In Progress" },
    doctorActor,
    store
  );
  assert.equal(started.success, true);
  if (started.success) assert.equal(started.encounter.status, "In Progress");

  const completed = await updateClinicalEncounter(
    draft.encounterId,
    { status: "Completed" },
    doctorActor,
    store
  );
  assert.equal(completed.success, true);
  if (completed.success) assert.equal(completed.encounter.status, "Completed");

  const reopenCompleted = await updateClinicalEncounter(
    draft.encounterId,
    { status: "In Progress" },
    doctorActor,
    store
  );
  assert.equal(reopenCompleted.success, false);
  if (!reopenCompleted.success) assert.equal(reopenCompleted.reason, "CONFLICT");

  const cancelledDraft = await createDraft(store);
  const cancelled = await updateClinicalEncounter(
    cancelledDraft.encounterId,
    { status: "Cancelled" },
    doctorActor,
    store
  );
  assert.equal(cancelled.success, true);
  if (cancelled.success) assert.equal(cancelled.encounter.status, "Cancelled");

  const reopenCancelled = await updateClinicalEncounter(
    cancelledDraft.encounterId,
    { status: "Draft" },
    doctorActor,
    store
  );
  assert.equal(reopenCancelled.success, false);
  if (!reopenCancelled.success) assert.equal(reopenCancelled.reason, "CONFLICT");

  const inProgressDraft = await createDraft(store);
  await updateClinicalEncounter(
    inProgressDraft.encounterId,
    { status: "In Progress" },
    doctorActor,
    store
  );
  const cancelledInProgress = await updateClinicalEncounter(
    inProgressDraft.encounterId,
    { status: "Cancelled" },
    doctorActor,
    store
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
