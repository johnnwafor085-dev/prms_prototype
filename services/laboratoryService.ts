import { ClientSession, Types } from "mongoose";
import {
  endDemoAwareSession,
  runDemoAwareTransaction,
  startDemoAwareSession,
} from "@/lib/demoAwareTransaction";
import { nanoid } from "nanoid";
import { CurrentUser } from "@/lib/currentUser";
import { connectToDatabase } from "@/lib/mongodb";
import { isSprint8RoleAllowed, Sprint8Operation } from "@/lib/sprint8Policy";
import { isAllowedLaboratoryTransition } from "@/lib/laboratoryPolicy";
import ClinicalEncounterModel from "@/models/ClinicalEncounter";
import LaboratoryRequestModel from "@/models/LaboratoryRequest";
import LaboratoryTestModel from "@/models/LaboratoryTest";
import PatientModel from "@/models/Patient";
import UserModel from "@/models/User";
import { UserRole } from "@/types";
import {
  LaboratoryAmendmentInput,
  LaboratoryAmendmentSchema,
  LaboratoryRequestCreateSchema,
  LaboratoryRequestResponse,
  LaboratoryResultSchema,
  LaboratoryStatus,
  LaboratoryStatusUpdateSchema,
  LaboratoryTestCreateSchema,
  LaboratoryTestResponse,
  LaboratoryTestUpdateSchema,
} from "@/types/laboratory";

export type LaboratoryFailureReason =
  | "VALIDATION"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "SERVER_ERROR";

export interface LaboratoryFailure {
  success: false;
  reason: LaboratoryFailureReason;
  message: string;
}

export type LaboratoryResult<T> = { success: true; value: T } | LaboratoryFailure;

interface StoredActor {
  _id: Types.ObjectId;
  username: string;
  role: UserRole;
  isActive?: boolean;
}

interface StoredTest {
  _id: Types.ObjectId;
  testId: string;
  code: string;
  name: string;
  specimenType: string;
  instructions?: string;
  isActive: boolean;
}

interface StoredObservation {
  analyte: string;
  value: string;
  unit?: string;
  referenceRange?: string;
}

interface StoredRequest {
  _id: Types.ObjectId;
  requestId: string;
  encounter: Types.ObjectId;
  encounterId: string;
  patient: Types.ObjectId;
  doctor: Types.ObjectId;
  test: Types.ObjectId;
  status: LaboratoryStatus;
  revision: number;
  clinicalNote?: string;
  sampleReference?: string;
  result?: {
    observations: StoredObservation[];
    narrative?: string;
    author: Types.ObjectId;
    authorName: string;
    createdAt: Date;
  };
  amendments: Array<{
    reason: string;
    observations: StoredObservation[];
    narrative?: string;
    authorName: string;
    createdAt: Date;
  }>;
}

interface StoredPatient {
  _id: Types.ObjectId;
  patientId: string;
  firstName: string;
  lastName: string;
}

interface StoredDoctor {
  _id: Types.ObjectId;
  username: string;
}

function fail(reason: LaboratoryFailureReason, message: string): LaboratoryFailure {
  return { success: false, reason, message };
}

async function findCurrentActor(
  actor: CurrentUser,
  session?: ClientSession
): Promise<StoredActor | null> {
  if (!Types.ObjectId.isValid(actor.userId)) return null;
  let query = UserModel.findById(actor.userId)
    .select("_id username role isActive")
    .lean<StoredActor>();
  if (session) query = query.session(session);
  const user = await query.exec();
  if (!user || user.isActive === false || user.role !== actor.role) return null;
  return user;
}

async function authorize(
  actor: CurrentUser,
  operation: Sprint8Operation
): Promise<boolean> {
  await connectToDatabase();
  const user = await findCurrentActor(actor);
  return Boolean(user && isSprint8RoleAllowed(user.role, operation));
}

function mapTest(test: StoredTest): LaboratoryTestResponse {
  return {
    testId: test.testId,
    code: test.code,
    name: test.name,
    specimenType: test.specimenType,
    instructions: test.instructions,
    isActive: test.isActive,
  };
}

export async function listLaboratoryTests(
  actor: CurrentUser
): Promise<LaboratoryResult<LaboratoryTestResponse[]>> {
  if (!(await authorize(actor, "laboratory.read"))) {
    return fail("FORBIDDEN", "Laboratory access is required.");
  }
  const tests = await LaboratoryTestModel.find()
    .sort({ name: 1 })
    .lean<StoredTest[]>()
    .exec();
  return { success: true, value: tests.map(mapTest) };
}

export async function createLaboratoryTest(
  input: unknown,
  actor: CurrentUser
): Promise<LaboratoryResult<LaboratoryTestResponse>> {
  if (!(await authorize(actor, "laboratory.tests.manage"))) {
    return fail("FORBIDDEN", "Laboratory technician access is required.");
  }
  const parsed = LaboratoryTestCreateSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Laboratory test details are invalid.");
  try {
    const test = await LaboratoryTestModel.create({
      testId: `LAB-${nanoid(12)}`,
      ...parsed.data,
      isActive: true,
    });
    return {
      success: true,
      value: mapTest(test.toObject() as unknown as StoredTest),
    };
  } catch (error) {
    if (isDuplicateKeyError(error)) return fail("CONFLICT", "Laboratory test code is already in use.");
    throw error;
  }
}

export async function updateLaboratoryTest(
  testId: string,
  input: unknown,
  actor: CurrentUser
): Promise<LaboratoryResult<LaboratoryTestResponse>> {
  if (!(await authorize(actor, "laboratory.tests.manage"))) {
    return fail("FORBIDDEN", "Laboratory technician access is required.");
  }
  const parsed = LaboratoryTestUpdateSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Laboratory test details are invalid.");
  const updated = await LaboratoryTestModel.findOneAndUpdate(
    { testId },
    { $set: parsed.data },
    { new: true, runValidators: true }
  ).lean<StoredTest>().exec();
  if (!updated) return fail("NOT_FOUND", "Laboratory test was not found.");
  return { success: true, value: mapTest(updated) };
}

async function buildRequestResponses(
  requests: StoredRequest[],
  viewerId: string
): Promise<LaboratoryRequestResponse[]> {
  const patientIds = [...new Set(requests.map((item) => String(item.patient)))];
  const doctorIds = [...new Set(requests.map((item) => String(item.doctor)))];
  const testIds = [...new Set(requests.map((item) => String(item.test)))];
  const [patients, doctors, tests] = await Promise.all([
    PatientModel.find({ _id: { $in: patientIds } })
      .select("_id patientId firstName lastName")
      .lean<StoredPatient[]>()
      .exec(),
    UserModel.find({ _id: { $in: doctorIds } })
      .select("_id username")
      .lean<StoredDoctor[]>()
      .exec(),
    LaboratoryTestModel.find({ _id: { $in: testIds } })
      .select("_id testId code name specimenType instructions isActive")
      .lean<StoredTest[]>()
      .exec(),
  ]);
  const patientById = new Map(patients.map((item) => [String(item._id), item]));
  const doctorById = new Map(doctors.map((item) => [String(item._id), item]));
  const testById = new Map(tests.map((item) => [String(item._id), item]));

  return requests.flatMap((request) => {
    const patient = patientById.get(String(request.patient));
    const doctor = doctorById.get(String(request.doctor));
    const test = testById.get(String(request.test));
    if (!patient || !doctor || !test) return [];
    return [{
      requestId: request.requestId,
      encounterId: request.encounterId,
      patientId: patient.patientId,
      patientName: `${patient.firstName} ${patient.lastName}`,
      doctorName: doctor.username,
      test: mapTest(test),
      status: request.status,
      revision: request.revision,
      clinicalNote: request.clinicalNote,
      sampleReference: request.sampleReference,
      result: request.result
        ? {
            observations: request.result.observations,
            narrative: request.result.narrative,
            authorName: request.result.authorName,
            createdAt: request.result.createdAt.toISOString(),
          }
        : undefined,
      canAmendResult: request.status === "Completed" &&
        String(request.result?.author ?? "") === viewerId,
      amendments: request.amendments.map((amendment) => ({
        reason: amendment.reason,
        authorName: amendment.authorName,
        createdAt: amendment.createdAt.toISOString(),
        observations: amendment.observations,
        narrative: amendment.narrative,
      })),
    }];
  });
}

export async function listLaboratoryRequests(
  actor: CurrentUser
): Promise<LaboratoryResult<LaboratoryRequestResponse[]>> {
  if (!(await authorize(actor, "laboratory.read"))) {
    return fail("FORBIDDEN", "Laboratory access is required.");
  }
  const query = actor.role === UserRole.DOCTOR
    ? { doctor: new Types.ObjectId(actor.userId) }
    : {};
  const requests = await LaboratoryRequestModel.find(query)
    .sort({ createdAt: -1 })
    .limit(200)
    .lean<StoredRequest[]>()
    .exec();
  return { success: true, value: await buildRequestResponses(requests, actor.userId) };
}

export async function createLaboratoryRequest(
  input: unknown,
  actor: CurrentUser
): Promise<LaboratoryResult<LaboratoryRequestResponse>> {
  if (!(await authorize(actor, "laboratory.requests.create"))) {
    return fail("FORBIDDEN", "Doctor access is required.");
  }
  const parsed = LaboratoryRequestCreateSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Laboratory request is invalid.");

  const session = await startDemoAwareSession();
  let requestId: string | null = null;
  try {
    await runDemoAwareTransaction(session, async () => {
      const currentActor = await findCurrentActor(actor, session);
      if (!currentActor || currentActor.role !== UserRole.DOCTOR) {
        throw new LaboratoryForbiddenError();
      }
      const encounter = await ClinicalEncounterModel.findOne({
        encounterId: parsed.data.encounterId,
        attendingDoctor: currentActor._id,
        status: { $in: ["Draft", "In Progress"] },
        revision: parsed.data.expectedRevision,
      })
        .select("_id encounterId patient")
        .session(session)
        .lean<{ _id: Types.ObjectId; encounterId: string; patient: Types.ObjectId }>()
        .exec();
      if (!encounter) throw new EncounterConflictError();
      const test = await LaboratoryTestModel.findOne({
        testId: parsed.data.testId,
        isActive: true,
      })
        .select("_id")
        .session(session)
        .lean<{ _id: Types.ObjectId }>()
        .exec();
      if (!test) throw new LaboratoryTestMissingError();
      const patient = await PatientModel.findById(encounter.patient)
        .select("_id")
        .session(session)
        .lean<{ _id: Types.ObjectId }>()
        .exec();
      if (!patient) throw new PatientMissingError();
      const fenced = await ClinicalEncounterModel.findOneAndUpdate(
        {
          _id: encounter._id,
          attendingDoctor: currentActor._id,
          status: { $in: ["Draft", "In Progress"] },
          revision: parsed.data.expectedRevision,
        },
        { $inc: { revision: 1 } },
        { new: true, session, runValidators: true }
      ).select("_id").lean<{ _id: Types.ObjectId }>().exec();
      if (!fenced) throw new EncounterConflictError();
      const id = `LREQ-${nanoid(12)}`;
      await LaboratoryRequestModel.create(
        [{
          requestId: id,
          encounter: encounter._id,
          encounterId: encounter.encounterId,
          patient: patient._id,
          doctor: currentActor._id,
          test: test._id,
          status: "Requested",
          revision: 0,
          clinicalNote: parsed.data.clinicalNote,
        }],
        { session }
      );
      requestId = id;
    });
  } catch (error) {
    if (error instanceof LaboratoryForbiddenError) {
      return fail("FORBIDDEN", "Doctor access is required.");
    }
    if (error instanceof EncounterConflictError) {
      return fail("CONFLICT", "Encounter is stale, closed, or not owned by this Doctor.");
    }
    if (error instanceof LaboratoryTestMissingError) return fail("NOT_FOUND", "Active laboratory test was not found.");
    if (error instanceof PatientMissingError) return fail("NOT_FOUND", "Encounter patient was not found.");
    throw error;
  } finally {
    await endDemoAwareSession(session);
  }
  if (!requestId) return fail("SERVER_ERROR", "Laboratory request was not created.");
  const created = await LaboratoryRequestModel.findOne({ requestId })
    .lean<StoredRequest>()
    .exec();
  if (!created) return fail("SERVER_ERROR", "Laboratory request could not be retrieved.");
  const [response] = await buildRequestResponses([created], actor.userId);
  return { success: true, value: response };
}

export async function updateLaboratoryStatus(
  requestId: string,
  input: unknown,
  actor: CurrentUser
): Promise<LaboratoryResult<LaboratoryRequestResponse>> {
  if (!(await authorize(actor, "laboratory.requests.manage"))) {
    return fail("FORBIDDEN", "Laboratory technician access is required.");
  }
  const parsed = LaboratoryStatusUpdateSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Laboratory status update is invalid.");
  const current = await LaboratoryRequestModel.findOne({ requestId })
    .select("status revision")
    .lean<{ status: LaboratoryStatus; revision: number }>()
    .exec();
  if (!current) return fail("NOT_FOUND", "Laboratory request was not found.");
  if (
    current.revision !== parsed.data.expectedRevision ||
    !isAllowedLaboratoryTransition(current.status, parsed.data.status)
  ) {
    return fail("CONFLICT", "Laboratory request changed or the status transition is not permitted.");
  }
  const actorUser = await findCurrentActor(actor);
  if (!actorUser || actorUser.role !== UserRole.LABORATORY_TECHNICIAN) {
    return fail("FORBIDDEN", "Laboratory technician access is required.");
  }
  const set: Record<string, unknown> = { status: parsed.data.status };
  if (parsed.data.status === "Sample Collected") {
    set.sampleReference = parsed.data.sampleReference;
    set.sampleCollectedBy = actorUser._id;
    set.sampleCollectedByName = actorUser.username;
    set.sampleCollectedAt = new Date();
  }
  const updated = await LaboratoryRequestModel.findOneAndUpdate(
    { requestId, revision: parsed.data.expectedRevision, status: current.status },
    { $set: set, $inc: { revision: 1 } },
    { new: true, runValidators: true }
  ).lean<StoredRequest>().exec();
  if (!updated) return fail("CONFLICT", "Laboratory request changed; reload and try again.");
  const [response] = await buildRequestResponses([updated], actor.userId);
  return { success: true, value: response };
}

export async function recordLaboratoryResult(
  requestId: string,
  input: unknown,
  actor: CurrentUser
): Promise<LaboratoryResult<LaboratoryRequestResponse>> {
  if (!(await authorize(actor, "laboratory.requests.manage"))) {
    return fail("FORBIDDEN", "Laboratory technician access is required.");
  }
  const parsed = LaboratoryResultSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Laboratory result is invalid.");
  const actorUser = await findCurrentActor(actor);
  if (!actorUser || actorUser.role !== UserRole.LABORATORY_TECHNICIAN) {
    return fail("FORBIDDEN", "Laboratory technician access is required.");
  }
  const now = new Date();
  const updated = await LaboratoryRequestModel.findOneAndUpdate(
    {
      requestId,
      revision: parsed.data.expectedRevision,
      status: "In Progress",
      result: { $exists: false },
    },
    {
      $set: {
        status: "Completed",
        result: {
          observations: parsed.data.observations,
          narrative: parsed.data.narrative,
          author: actorUser._id,
          authorName: actorUser.username,
          createdAt: now,
        },
      },
      $inc: { revision: 1 },
    },
    { new: true, runValidators: true }
  ).lean<StoredRequest>().exec();
  if (!updated) return fail("CONFLICT", "Request is stale, not In Progress, or already has a result.");
  const [response] = await buildRequestResponses([updated], actor.userId);
  return { success: true, value: response };
}

export async function appendLaboratoryAmendment(
  requestId: string,
  input: unknown,
  actor: CurrentUser
): Promise<LaboratoryResult<LaboratoryRequestResponse>> {
  if (!(await authorize(actor, "laboratory.requests.manage"))) {
    return fail("FORBIDDEN", "Laboratory technician access is required.");
  }
  const parsed = LaboratoryAmendmentSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Laboratory amendment is invalid.");
  const actorUser = await findCurrentActor(actor);
  if (!actorUser || actorUser.role !== UserRole.LABORATORY_TECHNICIAN) {
    return fail("FORBIDDEN", "Laboratory technician access is required.");
  }
  const amendment: Omit<LaboratoryAmendmentInput, "expectedRevision"> & {
    author: Types.ObjectId;
    authorName: string;
    createdAt: Date;
  } = {
    reason: parsed.data.reason,
    observations: parsed.data.observations,
    narrative: parsed.data.narrative,
    author: actorUser._id,
    authorName: actorUser.username,
    createdAt: new Date(),
  };
  const updated = await LaboratoryRequestModel.findOneAndUpdate(
    {
      requestId,
      revision: parsed.data.expectedRevision,
      status: "Completed",
      "result.author": actorUser._id,
    },
    { $push: { amendments: amendment }, $inc: { revision: 1 } },
    { new: true, runValidators: true }
  ).lean<StoredRequest>().exec();
  if (!updated) {
    const exists = await LaboratoryRequestModel.exists({ requestId });
    return exists
      ? fail("CONFLICT", "Only the original result author may amend this completed result.")
      : fail("NOT_FOUND", "Laboratory request was not found.");
  }
  const [response] = await buildRequestResponses([updated], actor.userId);
  return { success: true, value: response };
}

function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error &&
    (error as { code?: unknown }).code === 11000;
}

class LaboratoryForbiddenError extends Error {}
class EncounterConflictError extends Error {}
class LaboratoryTestMissingError extends Error {}
class PatientMissingError extends Error {}
