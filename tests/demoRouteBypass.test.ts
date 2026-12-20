import assert from "node:assert/strict";
import test from "node:test";
import mongoose, { Mongoose, Types } from "mongoose";
import { NextRequest } from "next/server";
import { UserRole } from "../types";
import UserModel from "../models/User";

const adminAccount = {
  id: "650000000000000000000001",
  username: "greenfield-admin",
  email: "admin@greenfield.example.test",
  role: UserRole.ADMIN,
};

const AUTH_COOKIE_NAME = "prms_token";

function authenticatedRequest(
  token: string,
  method: "POST" | "PATCH" | "DELETE",
  url: string,
  body?: unknown
): NextRequest {
  return new NextRequest(url, {
    method,
    headers: {
      cookie: `${AUTH_COOKIE_NAME}=${token}`,
      "content-type": "application/json",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

test("real demo route handlers refuse staff, accounts, charges, and deletes without data changes", async () => {
  const previousDemoMode = process.env.DEMO_MODE;
  const previousMongoUri = process.env.MONGODB_URI;
  const previousCache = global.mongooseCache;
  const previousFindById = UserModel.findById;
  const previousConnect = mongoose.connect;

  process.env.DEMO_MODE = "true";
  process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/prms_demo";

  const permits = new Set<string>();
  const coordinationCollection = {
    async updateOne() {
      return { modifiedCount: 1 };
    },
    async findOneAndUpdate() {
      return {
        _id: "demo-write-gate",
        fenceSequence: 1,
      };
    },
  };
  const writerPermitCollection = {
    async findOneAndUpdate(
      filter: Record<string, unknown>,
      pipeline: Array<{ $set: Record<string, unknown> }>,
      options?: { upsert?: boolean }
    ) {
      void pipeline;
      void options;
      permits.add(String(filter._id));
      return { _id: String(filter._id), expiresAt: new Date(Date.now() + 60_000) };
    },
    async findOne(filter: Record<string, unknown>) {
      return permits.has(String(filter._id))
        ? { _id: String(filter._id), expiresAt: new Date(Date.now() + 60_000) }
        : null;
    },
    async deleteOne(filter: Record<string, unknown>) {
      const deleted = permits.delete(String(filter._id));
      return { deletedCount: Number(deleted) };
    },
  };
  const database = {
    client: {
      startSession() {
        let inTransaction = false;
        return {
          async withTransaction<T>(operation: () => Promise<T>): Promise<T> {
            inTransaction = true;
            try {
              return await operation();
            } finally {
              inTransaction = false;
            }
          },
          inTransaction: () => inTransaction,
          async abortTransaction() {
            inTransaction = false;
          },
          async endSession() {
            inTransaction = false;
          },
        };
      },
    },
    collection(name: string) {
      if (name === "prms_demo_write_coordination") return coordinationCollection;
      assert.equal(name, "prms_demo_writer_permits");
      return writerPermitCollection;
    },
  };
  global.mongooseCache = {
    conn: {
      connection: {
        name: "prms_demo",
        db: database,
        startSession: database.client.startSession,
      },
    } as unknown as Mongoose,
    promise: null,
  };

  mongoose.connect = (async () => {
    throw new Error("Test must not open a database connection.");
  }) as typeof mongoose.connect;

  const storedAdmin = {
    _id: new Types.ObjectId(adminAccount.id),
    username: adminAccount.username,
    email: adminAccount.email,
    role: adminAccount.role,
    isActive: true,
  };

  (UserModel as unknown as {
    findById: (id: string) => unknown;
  }).findById = () => ({
    select: () => ({
      lean: () => ({
        exec: async () => storedAdmin,
      }),
    }),
  });

  let mutationCallCount = 0;
  const mutationModels = [
    "create",
    "findOneAndUpdate",
    "updateOne",
    "updateMany",
    "findOneAndDelete",
    "deleteOne",
    "deleteMany",
  ] as const;
  const originalMutationFunctions = new Map<string, unknown>();
  await import("../services/administrationService");
  const [
    { POST: createStaffRoute },
    { POST: createStaffAccountRoute, PATCH: updateStaffAccountRoute },
    { POST: createServiceChargeRoute },
    { PATCH: updateServiceChargeRoute },
    { DELETE: deletePatientRoute },
    { signToken },
  ] = await Promise.all([
    import("../app/api/admin/staff/route"),
    import("../app/api/admin/staff/[staffId]/account/route"),
    import("../app/api/billing/service-charges/route"),
    import("../app/api/billing/service-charges/[chargeId]/route"),
    import("../app/api/patients/[patientId]/route"),
    import("../lib/jwt"),
  ]);

  const models = await (async () => {
    const [
      { default: StaffProfileModel },
      { default: DepartmentModel },
      { default: ServiceChargeModel },
      { default: PatientModel },
    ] = await Promise.all([
      import("../models/StaffProfile"),
      import("../models/Department"),
      import("../models/ServiceCharge"),
      import("../models/Patient"),
    ]);
    return [StaffProfileModel, DepartmentModel, ServiceChargeModel, PatientModel];
  })();

  for (const model of models) {
    for (const methodName of mutationModels) {
      const mutableModel = model as unknown as Record<string, unknown>;
      if (typeof mutableModel[methodName] !== "function") continue;
      const key = `${model.modelName}.${methodName}`;
      originalMutationFunctions.set(key, mutableModel[methodName]);
      mutableModel[methodName] = (...args: unknown[]) => {
        mutationCallCount += 1;
        throw new Error(`Unexpected mutation via ${key}: ${JSON.stringify(args)}`);
      };
    }
  }

  try {
    const token = await signToken({
      userId: adminAccount.id,
      email: adminAccount.email,
      role: adminAccount.role,
    });

    const staffResponse = await createStaffRoute(
      authenticatedRequest(token, "POST", "http://localhost/api/admin/staff", {
        fullName: "Synthetic Staff",
        employeeId: "GF-TEST-STAFF",
        jobTitle: "Synthetic Role",
      })
    );
    assert.equal(staffResponse.status, 403);

    const createAccountResponse = await createStaffAccountRoute(
      authenticatedRequest(
        token,
        "POST",
        "http://localhost/api/admin/staff/STAFF-GF-001/account",
        { email: "new-staff@example.test", role: "RECEPTIONIST" }
      ),
      { params: Promise.resolve({ staffId: "STAFF-GF-001" }) }
    );
    assert.equal(createAccountResponse.status, 403);

    const updateAccountResponse = await updateStaffAccountRoute(
      authenticatedRequest(
        token,
        "PATCH",
        "http://localhost/api/admin/staff/STAFF-GF-001/account",
        { role: "DOCTOR", isActive: false }
      ),
      { params: Promise.resolve({ staffId: "STAFF-GF-001" }) }
    );
    assert.equal(updateAccountResponse.status, 403);

    const createChargeResponse = await createServiceChargeRoute(
      authenticatedRequest(
        token,
        "POST",
        "http://localhost/api/billing/service-charges",
        {
          code: "GF-TEST-CHARGE",
          name: "Synthetic Test Charge",
          amountMinor: 100,
          currency: "NGN",
        }
      )
    );
    assert.equal(createChargeResponse.status, 403);

    const updateChargeResponse = await updateServiceChargeRoute(
      authenticatedRequest(
        token,
        "PATCH",
        "http://localhost/api/billing/service-charges/CHG-DEMO00000001",
        { amountMinor: 200 }
      ),
      { params: Promise.resolve({ chargeId: "CHG-DEMO00000001" }) }
    );
    assert.equal(updateChargeResponse.status, 403);

    const patientDeleteResponse = await deletePatientRoute(
      authenticatedRequest(
        token,
        "DELETE",
        "http://localhost/api/patients/PAT-000001"
      ),
      { params: Promise.resolve({ patientId: "PAT-000001" }) }
    );
    assert.equal(patientDeleteResponse.status, 403);

    assert.equal(mutationCallCount, 0, "A blocked demo request attempted a data mutation.");
    assert.equal(permits.size, 0, "A handler failed to release its writer permit.");
  } finally {
    for (const [key, original] of originalMutationFunctions) {
      const separator = key.lastIndexOf(".");
      const modelName = key.slice(0, separator);
      const methodName = key.slice(separator + 1);
      const model = models.find((candidate) => candidate.modelName === modelName);
      if (model) {
        (model as unknown as Record<string, unknown>)[methodName] = original;
      }
    }

    (UserModel as unknown as { findById: unknown }).findById = previousFindById;
    mongoose.connect = previousConnect;
    global.mongooseCache = previousCache;

    if (previousDemoMode === undefined) delete process.env.DEMO_MODE;
    else process.env.DEMO_MODE = previousDemoMode;
    if (previousMongoUri === undefined) delete process.env.MONGODB_URI;
    else process.env.MONGODB_URI = previousMongoUri;
  }
});
