import assert from "node:assert/strict";
import test from "node:test";
import mongoose, { Connection, Document, Model } from "mongoose";
import { assertDemoDatabaseUri, mongoDatabaseName } from "../lib/demoMode";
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
  if (connection.name !== "prms_demo") {
    await connection.close();
    throw new Error("Demo integration verification connected outside prms_demo.");
  }
  return { connection, models: cloneModels(connection) };
}

test("demo reset removes visitor records, restores fixture counts, and preserves indexes", async () => {
  const testUri = process.env.MONGODB_DEMO_TEST_URI;
  if (!testUri) throw new Error("MONGODB_DEMO_TEST_URI is required.");
  if (!process.env.UPSTASH_REDIS_REST_URL || !process.env.UPSTASH_REDIS_REST_TOKEN) {
    throw new Error("Upstash Redis credentials are required for the reset integration test.");
  }
  if (testUri === process.env.MONGODB_URI) {
    throw new Error("MONGODB_DEMO_TEST_URI must differ from MONGODB_URI.");
  }
  assert.equal(mongoDatabaseName(testUri), "prms_demo");
  assertDemoDatabaseUri(testUri);

  const previousEnvironment = {
    demoMode: process.env.DEMO_MODE,
    demoUri: process.env.DEMO_MONGODB_URI,
  };
  process.env.DEMO_MODE = "true";
  process.env.DEMO_MONGODB_URI = testUri;

  let verificationConnection: Connection | null = null;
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

    const second = await resetDemoDatabase(testUri, true);
    assert.equal(second.before.patients, 31);
    assert.equal(second.after.patients, 30);
    assert.deepEqual(second.after, first.after);
    assert.deepEqual(second.indexCounts, first.indexCounts);
    assert.equal(second.indexFingerprint, first.indexFingerprint);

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

    let cleanupConnection: Connection | null = null;
    try {
      cleanupConnection = mongoose.createConnection();
      await cleanupConnection.openUri(testUri, { bufferCommands: false });
      const cleanupModels = cloneModels(cleanupConnection);
      await Promise.all([
        cleanupModels.User.deleteMany({}).exec(),
        cleanupModels.Patient.deleteMany({}).exec(),
        cleanupModels.ClinicalEncounter.deleteMany({}).exec(),
        cleanupModels.Appointment.deleteMany({}).exec(),
        cleanupModels.StaffProfile.deleteMany({}).exec(),
        cleanupModels.Department.deleteMany({}).exec(),
        cleanupModels.HospitalSettings.deleteMany({}).exec(),
        cleanupModels.Medicine.deleteMany({}).exec(),
        cleanupModels.InventoryMovement.deleteMany({}).exec(),
        cleanupModels.Dispense.deleteMany({}).exec(),
        cleanupModels.LaboratoryTest.deleteMany({}).exec(),
        cleanupModels.LaboratoryRequest.deleteMany({}).exec(),
        cleanupModels.ServiceCharge.deleteMany({}).exec(),
        cleanupModels.Invoice.deleteMany({}).exec(),
        cleanupModels.Payment.deleteMany({}).exec(),
        cleanupModels.AdminRoleFence.deleteMany({}).exec(),
      ]);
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
