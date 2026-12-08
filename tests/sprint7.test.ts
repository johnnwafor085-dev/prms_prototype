import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";
import {
  authorizeAppointmentRole,
  authenticateAppointmentRequest,
  isAppointmentRoleAllowed,
} from "../lib/appointmentAuthorization";
import { GET as getAppointmentsRoute } from "../app/api/appointments/route";
import {
  AppointmentCreateSchema,
  AppointmentRescheduleSchema,
  AppointmentCancelSchema,
  AppointmentIdSchema,
  AppointmentStatusUpdateSchema,
  AppointmentListQuerySchema,
} from "../types/appointment";
import { signToken } from "../lib/jwt";
import {
  AppointmentRecord,
  AppointmentStore,
  createAppointment,
  getAppointments,
  toAppointmentResponse,
  updateAppointmentStatus,
} from "../services/appointmentService";
import { UserRole } from "../types";
import { AUTH_COOKIE_NAME, PROTECTED_ROUTES } from "../utils/constants";
import { POST as createAppointmentsRoute } from "../app/api/appointments/route";

const RECEPTIONIST_ID = "507f1f77bcf86cd799439011";
const DOCTOR_ID = "507f1f77bcf86cd799439012";
const OTHER_DOCTOR_ID = "507f1f77bcf86cd799439013";
const PATIENT_ID = "PAT-ABC123";
const VALID_CREATE_INPUT = {
  patientId: PATIENT_ID,
  doctorId: DOCTOR_ID,
  appointmentDate: "2099-03-20",
  startTime: "09:00",
  durationMinutes: 30,
};

function makeRecord(
  overrides: Partial<AppointmentRecord> = {}
): AppointmentRecord {
  return {
    appointmentId: "APT-abcdefgh1234",
    patientObjectId: "507f1f77bcf86cd799439014",
    patientId: PATIENT_ID,
    patientName: "Synthetic Patient",
    doctorObjectId: DOCTOR_ID,
    doctorName: "Synthetic Doctor",
    startsAt: new Date("2099-03-20T09:00:00.000Z"),
    endsAt: new Date("2099-03-20T09:30:00.000Z"),
    durationMinutes: 30,
    status: "Scheduled",
    revision: 0,
    history: [],
    ...overrides,
  };
}

function makeStore(overrides: Partial<AppointmentStore> = {}): AppointmentStore {
  return {
    connect: async () => undefined,
    findUserById: async (id) => ({
      id,
      username: "Synthetic User",
      role: UserRole.RECEPTIONIST,
    }),
    listAppointments: async () => [],
    findAppointmentById: async () => makeRecord(),
    listDoctors: async () => [],
    createTransactional: async () => ({
      kind: "SUCCESS",
      appointment: makeRecord(),
    }),
    rescheduleTransactional: async () => ({
      kind: "SUCCESS",
      appointment: makeRecord(),
    }),
    cancelTransactional: async () => ({
      kind: "SUCCESS",
      appointment: makeRecord(),
    }),
    updateStatusTransactional: async () => ({
      kind: "SUCCESS",
      appointment: makeRecord(),
    }),
    ...overrides,
  };
}

test("appointment request schemas reject unsafe or unknown input", () => {
  assert.equal(AppointmentCreateSchema.safeParse(VALID_CREATE_INPUT).success, true);
  assert.equal(
    AppointmentCreateSchema.safeParse({ ...VALID_CREATE_INPUT, extra: true }).success,
    false
  );
  assert.equal(
    AppointmentCreateSchema.safeParse({
      ...VALID_CREATE_INPUT,
      appointmentDate: "2099-02-30",
    }).success,
    false
  );
  assert.equal(
    AppointmentCreateSchema.safeParse({ ...VALID_CREATE_INPUT, startTime: "9:00" })
      .success,
    false
  );
  assert.equal(
    AppointmentCreateSchema.safeParse({ ...VALID_CREATE_INPUT, durationMinutes: 7 })
      .success,
    false
  );
  assert.equal(
    AppointmentCreateSchema.safeParse({ ...VALID_CREATE_INPUT, doctorId: "not-an-id" })
      .success,
    false
  );
  assert.equal(
    AppointmentRescheduleSchema.safeParse({
      expectedRevision: 0,
      appointmentDate: "2099-03-20",
      startTime: "24:00",
      durationMinutes: 30,
    }).success,
    false
  );
  assert.equal(
    AppointmentCancelSchema.safeParse({
      expectedRevision: 0,
      cancellationReason: "   ",
    }).success,
    false
  );
  assert.equal(
    AppointmentStatusUpdateSchema.safeParse({
      expectedRevision: 0,
      status: "Cancelled",
    }).success,
    false
  );
  assert.equal(
    AppointmentListQuerySchema.safeParse({ status: "Draft" }).success,
    false
  );
  assert.equal(AppointmentIdSchema.safeParse("not-an-appointment").success, false);
});

test("appointment operation policy permits only the agreed roles", () => {
  const operations = [
    { operation: "list" as const, allowed: [UserRole.ADMIN, UserRole.DOCTOR, UserRole.RECEPTIONIST] },
    { operation: "create" as const, allowed: [UserRole.RECEPTIONIST] },
    { operation: "reschedule" as const, allowed: [UserRole.RECEPTIONIST] },
    { operation: "cancel" as const, allowed: [UserRole.RECEPTIONIST] },
    { operation: "updateStatus" as const, allowed: [UserRole.DOCTOR] },
    { operation: "listDoctors" as const, allowed: [UserRole.RECEPTIONIST] },
  ];

  for (const { operation, allowed } of operations) {
    for (const role of Object.values(UserRole)) {
      assert.equal(
        isAppointmentRoleAllowed(role, operation),
        allowed.includes(role),
        `${role} ${operation} policy`
      );
    }
  }
  assert.equal(
    authorizeAppointmentRole(UserRole.ADMIN, "cancel")?.status,
    403
  );
});

test("service rechecks the current database role before appointment writes", async () => {
  let writes = 0;
  const store = makeStore({
    findUserById: async (id) => ({
      id,
      username: "Changed Role",
      role: UserRole.DOCTOR,
    }),
    createTransactional: async () => {
      writes += 1;
      return { kind: "SUCCESS", appointment: makeRecord() };
    },
  });
  const result = await createAppointment(
    VALID_CREATE_INPUT,
    { userId: RECEPTIONIST_ID, role: UserRole.RECEPTIONIST },
    store
  );

  assert.equal(result.success, false);
  if (!result.success) assert.equal(result.reason, "FORBIDDEN");
  assert.equal(writes, 0);
});

test("doctor list queries are scoped to the current database user", async () => {
  let requestedDoctorId: string | undefined;
  const store = makeStore({
    findUserById: async (id) => ({
      id,
      username: "Synthetic Doctor",
      role: UserRole.DOCTOR,
    }),
    listAppointments: async (_query, doctorId) => {
      requestedDoctorId = doctorId;
      return [makeRecord()];
    },
  });
  const result = await getAppointments(
    { userId: DOCTOR_ID, role: UserRole.DOCTOR },
    {},
    store
  );

  assert.equal(result.success, true);
  assert.equal(requestedDoctorId, DOCTOR_ID);
});

test("doctor status updates reject another Doctor's appointment", async () => {
  let writes = 0;
  const store = makeStore({
    findUserById: async (id) => ({
      id,
      username: "Synthetic Doctor",
      role: UserRole.DOCTOR,
    }),
    findAppointmentById: async () =>
      makeRecord({ doctorObjectId: OTHER_DOCTOR_ID }),
    updateStatusTransactional: async () => {
      writes += 1;
      return { kind: "SUCCESS", appointment: makeRecord() };
    },
  });

  const result = await updateAppointmentStatus(
    "APT-abcdefgh1234",
    { expectedRevision: 0, status: "Completed" },
    { userId: DOCTOR_ID, role: UserRole.DOCTOR },
    store
  );
  assert.equal(result.success, false);
  if (!result.success) assert.equal(result.reason, "FORBIDDEN");
  assert.equal(writes, 0);
});

test("appointment DTOs omit MongoDB and user identifiers", () => {
  const dto = toAppointmentResponse(makeRecord());
  const serialized = JSON.stringify(dto);
  assert.equal("patientObjectId" in dto, false);
  assert.equal("doctorObjectId" in dto, false);
  assert.equal(serialized.includes(RECEPTIONIST_ID), false);
  assert.equal(serialized.includes(DOCTOR_ID), false);
  assert.equal(serialized.includes("patientObjectId"), false);
});

test("appointment routes reject requests without authentication", async () => {
  const request = new NextRequest("http://localhost/api/appointments");
  const authentication = await authenticateAppointmentRequest(request);
  assert.equal(authentication.authorized, false);
  if (!authentication.authorized) assert.equal(authentication.response.status, 401);

  const response = await getAppointmentsRoute(request);
  assert.equal(response.status, 401);
  assert.equal(PROTECTED_ROUTES.includes("/api/appointments"), true);
});

test("appointment routes enforce role permissions before reaching services", async () => {
  const adminToken = await signToken({
    userId: OTHER_DOCTOR_ID,
    email: "synthetic-admin@example.test",
    role: UserRole.ADMIN,
  });
  const deniedRequest = new NextRequest("http://localhost/api/appointments", {
    method: "POST",
    headers: {
      cookie: `${AUTH_COOKIE_NAME}=${adminToken}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(VALID_CREATE_INPUT),
  });
  const deniedResponse = await createAppointmentsRoute(deniedRequest);
  assert.equal(deniedResponse.status, 403);
});
