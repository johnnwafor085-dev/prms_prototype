import assert from "node:assert/strict";
import test from "node:test";
import {
  PatientRegistrationSchema,
  PatientUpdateSchema,
} from "../types/patient";
import { PatientSearchSchema } from "../types/patientSearch";
import { buildPatientSearchFilter } from "../services/patientSearchService";
import { isAllowedPatientStatusTransition } from "../utils/patientStatus";
import {
  authenticatePatientRequest,
  isPatientRoleAllowed,
  isPatientUpdateAuthorized,
  PATIENT_OPERATION_ROLES,
} from "../lib/patientAuthorization";
import { UserRole, JwtPayload } from "../types";
import { mapToDetailResponse } from "../services/patientSearchService";
import { deletePatient, updatePatient } from "../services/patientService";
import { NextRequest } from "next/server";
import { SignJWT } from "jose";
import { verifyToken, signToken } from "../lib/jwt";
import { GET as getPatient, PUT as putPatient, DELETE as deletePatientRoute } from "../app/api/patients/[patientId]/route";
import { POST as registerPatientRoute } from "../app/api/patients/route";
import { POST as loginRoute } from "../app/api/auth/login/route";

const validPatient = {
  firstName: "Synthetic",
  lastName: "Patient",
  dateOfBirth: "1990-01-15",
  gender: "Other" as const,
  phoneNumber: "+2348000000000",
  address: "Synthetic test address",
};

test("registers a synthetic patient with optional fields", () => {
  const result = PatientRegistrationSchema.safeParse({
    ...validPatient,
    email: "synthetic@example.com",
    emergencyContactName: "Test Contact",
    emergencyContactPhone: "+2348111111111",
    emergencyContactRelationship: "Sibling",
  });
  assert.equal(result.success, true);
});

test("registration rejects missing required fields and invalid optional email", () => {
  assert.equal(PatientRegistrationSchema.safeParse({ ...validPatient, firstName: "" }).success, false);
  assert.equal(PatientRegistrationSchema.safeParse({ ...validPatient, email: "not-an-email" }).success, false);
});

test("existing records remain valid when optional fields and status are absent", () => {
  assert.equal(PatientRegistrationSchema.partial().safeParse(validPatient).success, true);
  assert.equal(PatientUpdateSchema.safeParse({ phoneNumber: "+2348222222222" }).success, true);
});

test("validates allowed patient statuses and transitions", () => {
  assert.equal(PatientUpdateSchema.safeParse({ status: "Active" }).success, true);
  assert.equal(PatientUpdateSchema.safeParse({ status: "Unknown" }).success, false);
  assert.equal(isAllowedPatientStatusTransition("Active", "Inactive"), true);
  assert.equal(isAllowedPatientStatusTransition("Active", "Active"), false);
  assert.equal(isAllowedPatientStatusTransition("Inactive", "Active"), true);
});

test("builds escaped database filters for supported search fields", () => {
  const parsed = PatientSearchSchema.parse({
    query: "a+b",
    firstName: "Synth.",
    phoneNumber: "+234",
    status: "Active",
    page: 2,
    pageSize: 10,
  });
  const filter = buildPatientSearchFilter(parsed);
  assert.ok("$and" in filter);
  assert.doesNotThrow(() => JSON.stringify(filter));
});

test("constrains pagination and sorting parameters", () => {
  assert.equal(PatientSearchSchema.safeParse({ page: 0 }).success, false);
  assert.equal(PatientSearchSchema.safeParse({ pageSize: 101 }).success, false);
  assert.equal(PatientSearchSchema.safeParse({ sortBy: "address" }).success, false);
  assert.equal(PatientSearchSchema.safeParse({ sortOrder: "sideways" }).success, false);
});

test("enforces the operation permissions for every role", () => {
  const expected: Record<keyof typeof PATIENT_OPERATION_ROLES, UserRole[]> = {
    read: [UserRole.ADMIN, UserRole.DOCTOR, UserRole.RECEPTIONIST],
    create: [UserRole.ADMIN, UserRole.RECEPTIONIST],
    demographicUpdate: [UserRole.ADMIN, UserRole.RECEPTIONIST],
    statusUpdate: [UserRole.ADMIN],
    delete: [UserRole.ADMIN],
  };
  for (const [operation, roles] of Object.entries(PATIENT_OPERATION_ROLES)) {
    for (const role of Object.values(UserRole)) {
      assert.equal(
        isPatientRoleAllowed(role, roles),
        expected[operation as keyof typeof expected].includes(role),
        `${role} ${operation}`
      );
    }
  }
});

test("maps legacy patient records with missing optional fields compatibly", () => {
  const legacy = {
    _id: "507f1f77bcf86cd799439011",
    patientId: "PAT-TEST-001",
    firstName: "Legacy",
    lastName: "Patient",
    dateOfBirth: new Date("1980-01-01T00:00:00.000Z"),
    gender: "Female" as const,
    phoneNumber: "+2348000000001",
    address: "Synthetic legacy address",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-01-01T00:00:00.000Z"),
  };
  const rawDocument = Object.assign(legacy, {
    clinicalNotes: undefined,
    diagnoses: undefined,
    treatmentInformation: undefined,
    medicalHistory: undefined,
  });
  const detail = mapToDetailResponse(rawDocument);
  assert.equal(detail.status, "Active");
  assert.equal(detail.email, undefined);
  assert.equal(detail.emergencyContactName, undefined);
  assert.equal("_id" in detail, false);
  assert.equal("diagnosis" in detail, false);
  assert.equal("clinicalNotes" in detail, false);
  assert.equal("diagnoses" in detail, false);
  assert.equal("treatmentInformation" in detail, false);
  assert.equal("medicalHistory" in detail, false);
  assert.equal("__v" in detail, false);
});

test("preserves existing deletion behavior for a missing patient ID", async () => {
  const result = await deletePatient(" ");
  assert.equal(result.success, false);
  if (!result.success) {
    assert.equal(result.reason, "NOT_FOUND");
  }
});

const userId = "507f1f77bcf86cd799439011";
const patientPath = { params: Promise.resolve({ patientId: "PAT-TEST-001" }) };

async function tokenFor(role: UserRole): Promise<string> {
  const payload: JwtPayload = {
    userId,
    email: "synthetic@example.com",
    role,
  };
  return signToken(payload);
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
  return new NextRequest(`http://localhost${path}`, {
    method,
    headers,
    body,
  });
}

test("rejects missing and invalid authentication tokens", async () => {
  const missing = await getPatient(request("/api/patients/PAT-TEST-001", "GET"), patientPath);
  assert.equal(missing.status, 401);

  const invalid = await deletePatientRoute(
    request("/api/patients/PAT-TEST-001", "DELETE", "invalid-token"),
    patientPath
  );
  assert.equal(invalid.status, 401);

  const authentication = await authenticatePatientRequest(
    request("/api/patients/PAT-TEST-001", "GET")
  );
  assert.equal(authentication.authorized, false);
});

test("constrains JWT algorithm and rejects malformed identity or role claims", async () => {
  const valid = await verifyToken(await tokenFor(UserRole.DOCTOR));
  assert.equal(valid.valid, true);

  const secret = new TextEncoder().encode(process.env.JWT_SECRET);
  const wrongAlgorithm = await new SignJWT({
    userId,
    email: "synthetic@example.com",
    role: UserRole.ADMIN,
  }).setProtectedHeader({ alg: "HS384" }).setIssuedAt().setExpirationTime("8h").sign(secret);
  assert.equal((await verifyToken(wrongAlgorithm)).valid, false);

  const invalidClaims = await new SignJWT({
    userId: "not-an-object-id",
    email: "synthetic@example.com",
    role: "ROOT",
  }).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime("8h").sign(secret);
  assert.equal((await verifyToken(invalidClaims)).valid, false);
});

test("blocks doctors from demographic updates and receptionists from status or clinical fields at the service boundary", async () => {
  const receptionistStatus = await updatePatient(
    "PAT-TEST-001",
    { status: "Inactive" },
    UserRole.RECEPTIONIST
  );
  assert.equal(receptionistStatus.success, false);
  if (!receptionistStatus.success) assert.equal(receptionistStatus.reason, "FORBIDDEN");

  const doctorDemographics = await updatePatient(
    "PAT-TEST-001",
    { firstName: "Changed" },
    UserRole.DOCTOR
  );
  assert.equal(doctorDemographics.success, false);
  if (!doctorDemographics.success) assert.equal(doctorDemographics.reason, "FORBIDDEN");

  assert.equal(
    isPatientUpdateAuthorized(UserRole.RECEPTIONIST, { diagnosis: "test" }),
    false
  );
  assert.equal(
    isPatientUpdateAuthorized(UserRole.ADMIN, { firstName: "Synthetic", status: "Inactive" }),
    true
  );
});

test("returns 403 at Route Handler boundaries for denied patient operations", async () => {
  const doctor = await tokenFor(UserRole.DOCTOR);
  const receptionist = await tokenFor(UserRole.RECEPTIONIST);

  const doctorCreate = await registerPatientRoute(
    request("/api/patients", "POST", doctor, JSON.stringify(validPatient))
  );
  assert.equal(doctorCreate.status, 403);

  const receptionStatus = await putPatient(
    request("/api/patients/PAT-TEST-001", "PUT", receptionist, JSON.stringify({ status: "Inactive" })),
    patientPath
  );
  assert.equal(receptionStatus.status, 403);

  const receptionClinical = await putPatient(
    request("/api/patients/PAT-TEST-001", "PUT", receptionist, JSON.stringify({ diagnosis: "test" })),
    patientPath
  );
  assert.equal(receptionClinical.status, 403);

  const doctorDemographic = await putPatient(
    request("/api/patients/PAT-TEST-001", "PUT", doctor, JSON.stringify({ firstName: "Changed" })),
    patientPath
  );
  assert.equal(doctorDemographic.status, 403);

  const receptionDelete = await deletePatientRoute(
    request("/api/patients/PAT-TEST-001", "DELETE", receptionist),
    patientPath
  );
  assert.equal(receptionDelete.status, 403);
});

test("returns HTTP 400 for malformed JSON at patient mutation boundaries", async () => {
  const admin = await tokenFor(UserRole.ADMIN);

  const malformedCreate = await registerPatientRoute(
    request("/api/patients", "POST", admin, "{malformed")
  );
  assert.equal(malformedCreate.status, 400);

  const malformedUpdate = await putPatient(
    request("/api/patients/PAT-TEST-001", "PUT", admin, "{malformed"),
    patientPath
  );
  assert.equal(malformedUpdate.status, 400);

  const malformedLogin = await loginRoute(
    request("/api/auth/login", "POST", undefined, "{malformed")
  );
  assert.equal(malformedLogin.status, 400);
});
