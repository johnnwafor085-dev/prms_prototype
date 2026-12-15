import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";
import { POST as demoLoginRoute } from "../app/api/auth/demo-login/route";
import {
  assertDemoConnectedDatabase,
  assertDemoDatabaseUri,
  isDemoMode,
} from "../lib/demoMode";
import { createProxy } from "../proxy";
import { loginAsDemoRole } from "../services/demoAuthService";
import {
  createStaff,
  createStaffAccount,
  updateStaff,
  updateStaffAccount,
} from "../services/administrationService";
import { createServiceCharge, updateServiceCharge } from "../services/billingService";
import { deletePatient } from "../services/patientService";
import { CurrentUser } from "../lib/currentUser";
import { UserRole } from "../types";

const actor: CurrentUser = {
  userId: "650000000000000000000001",
  username: "greenfield-admin",
  email: "admin@greenfield.example.test",
  role: UserRole.ADMIN,
};

function setDemoMode(value: string | undefined): () => void {
  const previous = process.env.DEMO_MODE;
  if (value === undefined) delete process.env.DEMO_MODE;
  else process.env.DEMO_MODE = value;
  return () => {
    if (previous === undefined) delete process.env.DEMO_MODE;
    else process.env.DEMO_MODE = previous;
  };
}

test("demo mode requires the exact flag and isolated database name", () => {
  assert.equal(isDemoMode({ DEMO_MODE: "true" }), true);
  assert.equal(isDemoMode({ DEMO_MODE: "1" }), false);
  assert.equal(isDemoMode({ DEMO_MODE: "TRUE" }), false);
  assertDemoDatabaseUri("mongodb://localhost:27017/prms_demo");
  assert.throws(
    () => assertDemoDatabaseUri("mongodb://localhost:27017/prms"),
    /prms_demo/
  );
  assert.throws(() => assertDemoConnectedDatabase(undefined), /cannot verify/);
  assert.throws(() => assertDemoConnectedDatabase("prms"), /refused/);
});

test("demo login endpoint and service are unavailable when demo mode is off", async () => {
  const restore = setDemoMode("false");
  try {
    const result = await loginAsDemoRole(UserRole.ADMIN);
    assert.equal(result.success, false);
    if (!result.success) assert.equal(result.message, "Demo sign-in is unavailable.");

    const response = await demoLoginRoute(
      new NextRequest("http://localhost/api/auth/demo-login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ role: UserRole.ADMIN }),
      })
    );
    assert.equal(response.status, 404);
  } finally {
    restore();
  }
});

test("demo mode rejects staff, account, service-charge, and delete operations", async () => {
  const restore = setDemoMode("true");
  try {
    const results = await Promise.all([
      createStaff({}, actor),
      updateStaff("staff-id", {}, actor),
      createStaffAccount("staff-id", {}, actor),
      updateStaffAccount("staff-id", {}, actor),
      createServiceCharge({}, actor),
      updateServiceCharge("charge-id", {}, actor),
      deletePatient("PAT-000001"),
    ]);
    assert.deepEqual(
      results.map((result) => result.success ? "SUCCESS" : result.reason),
      ["FORBIDDEN", "FORBIDDEN", "FORBIDDEN", "FORBIDDEN", "FORBIDDEN", "FORBIDDEN", "FORBIDDEN"]
    );
  } finally {
    restore();
  }
});

test("demo state-changing API requests fail closed when rate limiting is unavailable", async () => {
  const restore = setDemoMode("true");
  const proxy = createProxy({
    getClientIp: () => "203.0.113.10",
    hasTrustedRequestOrigin: () => true,
    demoResetLocked: async () => false,
    rateLimit: async (policy) => {
      if (policy === "demoMutation") throw new Error("test provider failure");
      return { success: true, limit: 10, remaining: 9, reset: Date.now() + 60_000 };
    },
  });
  try {
    const response = await proxy(
      new NextRequest("http://localhost/api/patients", {
        method: "POST",
        headers: { origin: "http://localhost", "content-type": "application/json" },
        body: "{}",
      })
    );
    assert.equal(response.status, 503);
  } finally {
    restore();
  }
});

test("demo role login uses the separate 20-per-15-minute IP policy", async () => {
  const restore = setDemoMode("true");
  const observedPolicies: string[] = [];
  const proxy = createProxy({
    getClientIp: () => "203.0.113.11",
    hasTrustedRequestOrigin: () => true,
    demoResetLocked: async () => false,
    rateLimit: async (policy) => {
      observedPolicies.push(policy);
      return { success: true, limit: 20, remaining: 19, reset: Date.now() + 900_000 };
    },
  });
  try {
    const response = await proxy(
      new NextRequest("http://localhost/api/auth/demo-login", {
        method: "POST",
        headers: { origin: "http://localhost", "content-type": "application/json" },
        body: JSON.stringify({ role: UserRole.ADMIN }),
      })
    );
    assert.equal(response.status, 200);
    assert.ok(observedPolicies.includes("demoLogin"));
    assert.ok(!observedPolicies.includes("login"));
  } finally {
    restore();
  }
});
