import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";
import { POST as demoLoginRoute } from "../app/api/auth/demo-login/route";
import {
  assertDemoConnectedDatabase,
  assertDemoDatabaseUri,
  assertDemoResetConnectedDatabase,
  assertDemoResetDatabaseTarget,
  isDemoMode,
  runtimeMongoUriVariable,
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
import { RateLimitStorageUnavailableError } from "../lib/mongoRateLimitStore";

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
  assert.equal(
    runtimeMongoUriVariable({
      DEMO_MODE: "true",
      MONGODB_URI: "mongodb://localhost:27017/prms",
      DEMO_MONGODB_URI: "mongodb://localhost:27017/prms_demo",
    }),
    "DEMO_MONGODB_URI"
  );
  assert.equal(
    runtimeMongoUriVariable({
      DEMO_MODE: "false",
      MONGODB_URI: "mongodb://localhost:27017/prms",
      DEMO_MONGODB_URI: "mongodb://localhost:27017/prms_demo",
    }),
    "MONGODB_URI"
  );
  assertDemoDatabaseUri("mongodb://localhost:27017/prms_demo");
  assert.throws(
    () => assertDemoDatabaseUri("mongodb://localhost:27017/prms"),
    /prms_demo/
  );
  assert.throws(() => assertDemoConnectedDatabase(undefined), /cannot verify/);
  assert.throws(() => assertDemoConnectedDatabase("prms"), /refused/);
  assert.equal(
    assertDemoResetDatabaseTarget(
      "mongodb://localhost:27017/prms_demo",
      "mongodb://localhost:27017/prms_demo"
    ),
    "mongodb://localhost:27017/prms_demo"
  );
  assert.throws(
    () => assertDemoResetDatabaseTarget(
      "mongodb://localhost:27017/prms_demo",
      "mongodb://localhost:27017/prms"
    ),
    /must match/
  );
  assert.throws(
    () => assertDemoResetDatabaseTarget(
      "mongodb://localhost:27017/prms",
      "mongodb://localhost:27017/prms"
    ),
    /prms_demo/
  );
});

test("demo reset integration is restricted to the approved disposable database", () => {
  const testUri = "mongodb://localhost:27017/prms_transaction_test";
  const applicationUri = "mongodb://localhost:27017/prms";
  const approvedEnvironment = {
    MONGODB_DEMO_TEST_URI: testUri,
    MONGODB_DEMO_TEST_APPROVED: "true",
  };
  assert.equal(
    assertDemoResetDatabaseTarget(testUri, applicationUri, approvedEnvironment),
    testUri
  );
  assert.doesNotThrow(() =>
    assertDemoResetConnectedDatabase(
      testUri,
      "prms_transaction_test",
      { ...approvedEnvironment, MONGODB_URI: applicationUri }
    )
  );
  assert.throws(
    () => assertDemoResetDatabaseTarget(
      testUri,
      applicationUri,
      { ...approvedEnvironment, MONGODB_DEMO_TEST_APPROVED: "false" }
    ),
    /APPROVED=true/
  );
  assert.throws(
    () => assertDemoResetDatabaseTarget(
      "mongodb://localhost:27017/prms_demo",
      applicationUri,
      {
        ...approvedEnvironment,
        MONGODB_DEMO_TEST_URI: "mongodb://localhost:27017/prms_demo",
      }
    ),
    /must not be prms_demo/
  );
  assert.throws(
    () => assertDemoResetDatabaseTarget(
      "mongodb://localhost:27017/prms_transaction_test",
      "mongodb://localhost:27017/prms_transaction_test",
      approvedEnvironment
    ),
    /must differ/
  );
  assert.throws(
    () => assertDemoResetConnectedDatabase(
      testUri,
      "prms_demo",
      { ...approvedEnvironment, MONGODB_URI: applicationUri }
    ),
    /unexpected database/
  );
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
      if (policy === "demoMutation") throw new RateLimitStorageUnavailableError();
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

test("demo mutations are blocked while the shared reset lock is active", async () => {
  const restore = setDemoMode("true");
  let rateLimitCalls = 0;
  const proxy = createProxy({
    getClientIp: () => "203.0.113.12",
    hasTrustedRequestOrigin: () => true,
    demoResetLocked: async () => true,
    rateLimit: async () => {
      rateLimitCalls += 1;
      return { success: true, limit: 60, remaining: 59, reset: Date.now() + 60_000 };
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
    assert.equal((await response.json()).message, "Demo reset is in progress. Try again shortly.");
    assert.equal(rateLimitCalls, 0);
  } finally {
    restore();
  }
});

test("proxy reset checks cannot replace handler-level writer admission", async () => {
  const restore = setDemoMode("true");
  let resetLockActive = false;
  let notifyProxyChecked: (() => void) | undefined;
  let resumeProxy: (() => void) | undefined;
  const checked = new Promise<void>((resolve) => {
    notifyProxyChecked = resolve;
  });
  const continueProxy = new Promise<void>((resolve) => {
    resumeProxy = resolve;
  });
  const proxy = createProxy({
    getClientIp: () => "203.0.113.13",
    hasTrustedRequestOrigin: () => true,
    demoResetLocked: async () => {
      const observedAtCheck = resetLockActive;
      notifyProxyChecked?.();
      await continueProxy;
      return observedAtCheck;
    },
    rateLimit: async () => ({
      success: true,
      limit: 60,
      remaining: 59,
      reset: Date.now() + 60_000,
    }),
  });

  try {
    const request = proxy(
      new NextRequest("http://localhost/api/auth/logout", {
        method: "POST",
        headers: { origin: "http://localhost", "content-type": "application/json" },
        body: "{}",
      })
    );
    await checked;
    resetLockActive = true;
    resumeProxy?.();
    const response = await request;
    assert.equal(response.status, 200);
    assert.equal(resetLockActive, true);
  } finally {
    resumeProxy?.();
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
