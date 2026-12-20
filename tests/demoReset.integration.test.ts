import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import mongoose, { Connection, Document, Model } from "mongoose";
import {
  MongoRateLimitStore,
  RateLimitDatabase,
} from "../lib/mongoRateLimitStore";
import { DemoWriterDrainTimeoutError } from "../lib/rateLimit";
import { mongoDatabaseName } from "../lib/demoMode";
import { resetDemoDatabase } from "../scripts/resetDemoDatabase";
import AdminRoleFenceModel from "../models/AdminRoleFence";
import AppointmentModel from "../models/Appointment";
import ClinicalEncounterModel from "../models/ClinicalEncounter";
import DepartmentModel from "../models/Department";
import DispenseModel from "../models/Dispense";
import HospitalSettingsModel from "../models/HospitalSettings";
import InventoryMovementModel from "../models/InventoryMovement";
import InvoiceModel from "../models/Invoice";
import LaboratoryRequestModel from "../models/LaboratoryRequest";
import LaboratoryTestModel from "../models/LaboratoryTest";
import MedicineModel from "../models/Medicine";
import PatientModel from "../models/Patient";
import PaymentModel from "../models/Payment";
import ServiceChargeModel from "../models/ServiceCharge";
import StaffProfileModel from "../models/StaffProfile";
import UserModel from "../models/User";

const TEST_DATABASE_NAME = "prms_transaction_test";

interface VerificationModels {
  AdminRoleFence: Model<Document>;
  Appointment: Model<Document>;
  ClinicalEncounter: Model<Document>;
  Department: Model<Document>;
  Dispense: Model<Document>;
  HospitalSettings: Model<Document>;
  InventoryMovement: Model<Document>;
  Invoice: Model<Document>;
  LaboratoryRequest: Model<Document>;
  LaboratoryTest: Model<Document>;
  Medicine: Model<Document>;
  Patient: Model<Document>;
  Payment: Model<Document>;
  ServiceCharge: Model<Document>;
  StaffProfile: Model<Document>;
  User: Model<Document>;
}

function cloneModels(connection: Connection): VerificationModels {
  const clone = <T extends Document>(source: Model<T>): Model<Document> =>
    connection.model(source.modelName, source.schema) as unknown as Model<Document>;
  return {
    AdminRoleFence: clone(AdminRoleFenceModel),
    Appointment: clone(AppointmentModel),
    ClinicalEncounter: clone(ClinicalEncounterModel),
    Department: clone(DepartmentModel),
    Dispense: clone(DispenseModel),
    HospitalSettings: clone(HospitalSettingsModel),
    InventoryMovement: clone(InventoryMovementModel),
    Invoice: clone(InvoiceModel),
    LaboratoryRequest: clone(LaboratoryRequestModel),
    LaboratoryTest: clone(LaboratoryTestModel),
    Medicine: clone(MedicineModel),
    Patient: clone(PatientModel),
    Payment: clone(PaymentModel),
    ServiceCharge: clone(ServiceChargeModel),
    StaffProfile: clone(StaffProfileModel),
    User: clone(UserModel),
  };
}

async function openVerificationConnection(
  uri: string
): Promise<{ connection: Connection; models: VerificationModels }> {
  const connection = mongoose.createConnection();
  await connection.openUri(uri, { bufferCommands: false });
  if (connection.name !== TEST_DATABASE_NAME) {
    await connection.close();
    throw new Error("Demo integration verification connected outside the disposable test database.");
  }
  return { connection, models: cloneModels(connection) };
}

test("demo reset removes visitor records, restores fixture counts, and preserves indexes", {
  skip:
    !process.env.MONGODB_DEMO_TEST_URI ||
    process.env.MONGODB_DEMO_TEST_APPROVED !== "true",
}, async () => {
  const testUri = process.env.MONGODB_DEMO_TEST_URI;
  if (!testUri) throw new Error("MONGODB_DEMO_TEST_URI is required.");
  const applicationUri = process.env.MONGODB_URI;
  if (!applicationUri || testUri === applicationUri) {
    throw new Error("MONGODB_DEMO_TEST_URI must differ from MONGODB_URI.");
  }
  assert.equal(mongoDatabaseName(testUri), TEST_DATABASE_NAME);
  assert.notEqual(mongoDatabaseName(testUri), "prms_demo");
  assert.notEqual(mongoDatabaseName(applicationUri), TEST_DATABASE_NAME);

  const previousEnvironment = {
    demoMode: process.env.DEMO_MODE,
    demoUri: process.env.DEMO_MONGODB_URI,
  };
  process.env.DEMO_MODE = "true";
  process.env.DEMO_MONGODB_URI = testUri;

  let verificationConnection: Connection | null = null;
  let coordinationConnection: Connection | null = null;
  const pendingWriterTokens: string[] = [];
  try {
    const first = await resetDemoDatabase(testUri, true);
    assert.equal(first.after.users, 5);
    assert.equal(first.after.patients, 30);
    assert.equal(first.after.clinical_encounters, 12);

    let verification = await openVerificationConnection(testUri);
    verificationConnection = verification.connection;
    const firstPatientIds = await verification.models.Patient.find(
      {},
      { patientId: 1, _id: 0 }
    ).sort({ patientId: 1 }).lean();
    const firstUserIds = await verification.models.User.find(
      {},
      { _id: 1 }
    ).sort({ _id: 1 }).lean();
    await verificationConnection.close();
    verificationConnection = null;

    verification = await openVerificationConnection(testUri);
    verificationConnection = verification.connection;
    await verification.models.Patient.create({
      patientId: "PAT-999999",
      firstName: "Visitor",
      lastName: "Created",
      dateOfBirth: new Date("1990-01-01T00:00:00.000Z"),
      gender: "Other",
      phoneNumber: "000-000-9999",
      address: "Fictional test address",
      email: "visitor-created@example.test",
      status: "Active",
    });
    await verificationConnection.close();
    verificationConnection = null;

    coordinationConnection = mongoose.createConnection();
    await coordinationConnection.openUri(testUri, { bufferCommands: false });
    assert.ok(coordinationConnection.db);
    const coordinationStore = new MongoRateLimitStore(
      coordinationConnection.db as RateLimitDatabase
    );
    const activeWriter = `reset-integration:${randomUUID()}`;
    assert.equal(
      await coordinationStore.acquireDemoWritePermit(activeWriter, 60),
      true
    );
    pendingWriterTokens.push(activeWriter);

    let resetFailure: unknown;
    const secondResetPromise = resetDemoDatabase(testUri, true, {
      writerDrainTimeoutMilliseconds: 10_000,
      writerDrainPollMilliseconds: 10,
    }).catch((error: unknown) => {
      resetFailure = error;
      throw error;
    });
    void secondResetPromise.catch(() => undefined);
    const admissionDeadline = Date.now() + 30_000;
    let admissionClosed = false;
    while (Date.now() < admissionDeadline) {
      if (await coordinationStore.isDemoResetLocked()) {
        admissionClosed = true;
        break;
      }
      if (resetFailure) break;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.equal(admissionClosed, true, "Reset did not close admission.");
    assert.equal(
      await coordinationStore.acquireDemoWritePermit(
        `reset-integration:rejected:${randomUUID()}`,
        60
      ),
      false
    );
    const activeGate = await coordinationConnection.db
      .collection<{ _id: string; ownerToken?: string } & Record<string, unknown>>(
        "prms_demo_write_coordination"
      )
      .findOne({ _id: "demo-write-gate" });
    const resetOwner = activeGate?.ownerToken;
    assert.equal(typeof resetOwner, "string");
    if (typeof resetOwner !== "string") {
      throw new Error("Reset did not retain an owner while draining writers.");
    }
    assert.equal(
      await coordinationStore.getActiveDemoWriterCount(resetOwner),
      1
    );
    await coordinationStore.releaseDemoWritePermit(activeWriter);
    pendingWriterTokens.splice(pendingWriterTokens.indexOf(activeWriter), 1);

    const second = await secondResetPromise;
    assert.equal(second.before.patients, 31);
    assert.equal(second.after.patients, 30);
    assert.deepEqual(second.after, first.after);
    assert.deepEqual(second.indexCounts, first.indexCounts);
    assert.equal(second.indexFingerprint, first.indexFingerprint);

    const timeoutWriter = `reset-timeout:${randomUUID()}`;
    assert.equal(
      await coordinationStore.acquireDemoWritePermit(timeoutWriter, 60),
      true
    );
    pendingWriterTokens.push(timeoutWriter);
    await assert.rejects(
      () => resetDemoDatabase(testUri, true, {
        writerDrainTimeoutMilliseconds: 25,
        writerDrainPollMilliseconds: 2,
      }),
      DemoWriterDrainTimeoutError
    );
    assert.equal(await coordinationStore.isDemoResetLocked(), false);
    const recoveredWriter = `reset-recovered:${randomUUID()}`;
    assert.equal(
      await coordinationStore.acquireDemoWritePermit(recoveredWriter, 60),
      true
    );
    pendingWriterTokens.push(recoveredWriter);
    await coordinationStore.releaseDemoWritePermit(recoveredWriter);
    pendingWriterTokens.splice(pendingWriterTokens.indexOf(recoveredWriter), 1);
    await coordinationStore.releaseDemoWritePermit(timeoutWriter);
    pendingWriterTokens.splice(pendingWriterTokens.indexOf(timeoutWriter), 1);

    verification = await openVerificationConnection(testUri);
    verificationConnection = verification.connection;
    assert.equal(
      await verification.models.Patient.countDocuments({ patientId: "PAT-999999" }),
      0
    );
    assert.equal(await verification.models.Patient.countDocuments({}), 30);
    assert.deepEqual(
      await verification.models.Patient.find(
        {},
        { patientId: 1, _id: 0 }
      ).sort({ patientId: 1 }).lean(),
      firstPatientIds
    );
    assert.deepEqual(
      await verification.models.User.find({}, { _id: 1 }).sort({ _id: 1 }).lean(),
      firstUserIds
    );
  } finally {
    if (verificationConnection && verificationConnection.readyState !== 0) {
      await verificationConnection.close();
    }
    if (coordinationConnection && coordinationConnection.readyState !== 0) {
      if (coordinationConnection.db) {
        const coordinationStore = new MongoRateLimitStore(
          coordinationConnection.db as RateLimitDatabase
        );
        for (const token of pendingWriterTokens) {
          await coordinationStore.releaseDemoWritePermit(token);
        }
      }
      await coordinationConnection.close();
    }

    let cleanupConnection: Connection | null = null;
    try {
      cleanupConnection = mongoose.createConnection();
      await cleanupConnection.openUri(testUri, { bufferCommands: false });
      const cleanupModels = cloneModels(cleanupConnection);
      const applicationModels = Object.values(cleanupModels);
      await Promise.all(applicationModels.map((model) => model.deleteMany({}).exec()));
      assert.deepEqual(
        await Promise.all(applicationModels.map((model) => model.countDocuments({}))),
        applicationModels.map(() => 0)
      );
      assert.ok(cleanupConnection.db);
      const gate = await cleanupConnection.db
        .collection<{ _id: string; ownerToken?: string; expiresAt?: Date }>(
          "prms_demo_write_coordination"
        )
        .findOne({ _id: "demo-write-gate" });
      assert.equal(gate?.ownerToken, undefined);
      assert.equal(gate?.expiresAt, undefined);
      assert.equal(
        await cleanupConnection.db
          .collection<{ _id: string }>("prms_demo_writer_permits")
          .countDocuments({}),
        0
      );
    } finally {
      if (cleanupConnection && cleanupConnection.readyState !== 0) {
        await cleanupConnection.close();
      }
      if (previousEnvironment.demoMode === undefined) delete process.env.DEMO_MODE;
      else process.env.DEMO_MODE = previousEnvironment.demoMode;
      if (previousEnvironment.demoUri === undefined) delete process.env.DEMO_MONGODB_URI;
      else process.env.DEMO_MONGODB_URI = previousEnvironment.demoUri;
    }
  }
});
