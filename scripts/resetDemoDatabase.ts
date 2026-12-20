import { createHash, randomBytes, randomUUID } from "node:crypto";
import mongoose, { ClientSession, Connection, Document, Model, Types } from "mongoose";
import { hashPassword } from "@/lib/password";
import {
  assertDemoResetConnectedDatabase,
  assertDemoResetDatabaseTarget,
  DEMO_DATABASE_NAME,
  DEMO_ROLE_ACCOUNTS,
  isDemoMode,
} from "@/lib/demoMode";
import {
  acquireDemoResetLock,
  extendDemoResetLock,
  releaseDemoResetLock,
  waitForDemoWritersToDrain,
} from "@/lib/rateLimit";
import AdminRoleFenceModel from "@/models/AdminRoleFence";
import AppointmentModel from "@/models/Appointment";
import ClinicalEncounterModel from "@/models/ClinicalEncounter";
import DepartmentModel from "@/models/Department";
import DispenseModel from "@/models/Dispense";
import HospitalSettingsModel from "@/models/HospitalSettings";
import InventoryMovementModel from "@/models/InventoryMovement";
import InvoiceModel from "@/models/Invoice";
import LaboratoryRequestModel from "@/models/LaboratoryRequest";
import LaboratoryTestModel from "@/models/LaboratoryTest";
import MedicineModel from "@/models/Medicine";
import PatientModel from "@/models/Patient";
import PaymentModel from "@/models/Payment";
import ServiceChargeModel from "@/models/ServiceCharge";
import StaffProfileModel from "@/models/StaffProfile";
import UserModel from "@/models/User";

const EXPECTED_COLLECTIONS = new Set([
  "users",
  "patients",
  "clinical_encounters",
  "appointments",
  "staff_profiles",
  "departments",
  "hospital_settings",
  "medicines",
  "inventory_movements",
  "dispenses",
  "laboratory_tests",
  "laboratory_requests",
  "service_charges",
  "invoices",
  "payments",
  "admin_role_fences",
]);

const EXPECTED_FIXTURE_COUNTS: DemoCounts = {
  users: 5,
  patients: 30,
  clinical_encounters: 12,
  appointments: 10,
  staff_profiles: 5,
  departments: 3,
  hospital_settings: 1,
  medicines: 3,
  inventory_movements: 4,
  dispenses: 1,
  laboratory_tests: 3,
  laboratory_requests: 6,
  service_charges: 3,
  invoices: 6,
  payments: 6,
  admin_role_fences: 1,
};
const DEMO_RESET_LOCK_TTL_SECONDS = 900;
const DEMO_RESET_LOCK_RENEWAL_MILLISECONDS = 5 * 60_000;

export interface DemoResetOptions {
  writerDrainTimeoutMilliseconds?: number;
  writerDrainPollMilliseconds?: number;
}

type DemoCounts = Record<string, number>;

interface ResetCollection {
  name: string;
  initialize(): Promise<unknown>;
  count(): Promise<number>;
  indexes(): Promise<unknown[]>;
  clear(session: ClientSession): Promise<unknown>;
}

function resetCollection<T extends Document>(model: Model<T>): ResetCollection {
  return {
    name: model.collection.collectionName,
    initialize: () => model.init(),
    count: () => model.countDocuments({}).exec(),
    indexes: async () => model.collection.indexes(),
    clear: (session) => model.deleteMany({}, { session }).exec(),
  };
}

interface ResetModels {
  User: Model<any>;
  Patient: Model<any>;
  ClinicalEncounter: Model<any>;
  Appointment: Model<any>;
  StaffProfile: Model<any>;
  Department: Model<any>;
  HospitalSettings: Model<any>;
  Medicine: Model<any>;
  InventoryMovement: Model<any>;
  Dispense: Model<any>;
  LaboratoryTest: Model<any>;
  LaboratoryRequest: Model<any>;
  ServiceCharge: Model<any>;
  Invoice: Model<any>;
  Payment: Model<any>;
  AdminRoleFence: Model<any>;
}

function createResetModel<T extends Document>(
  connection: Connection,
  sourceModel: Model<T>
): Model<any> {
  return connection.model(sourceModel.modelName, sourceModel.schema);
}

function createResetModels(connection: Connection): ResetModels {
  return {
    User: createResetModel(connection, UserModel),
    Patient: createResetModel(connection, PatientModel),
    ClinicalEncounter: createResetModel(connection, ClinicalEncounterModel),
    Appointment: createResetModel(connection, AppointmentModel),
    StaffProfile: createResetModel(connection, StaffProfileModel),
    Department: createResetModel(connection, DepartmentModel),
    HospitalSettings: createResetModel(connection, HospitalSettingsModel),
    Medicine: createResetModel(connection, MedicineModel),
    InventoryMovement: createResetModel(connection, InventoryMovementModel),
    Dispense: createResetModel(connection, DispenseModel),
    LaboratoryTest: createResetModel(connection, LaboratoryTestModel),
    LaboratoryRequest: createResetModel(connection, LaboratoryRequestModel),
    ServiceCharge: createResetModel(connection, ServiceChargeModel),
    Invoice: createResetModel(connection, InvoiceModel),
    Payment: createResetModel(connection, PaymentModel),
    AdminRoleFence: createResetModel(connection, AdminRoleFenceModel),
  };
}

function createResetCollections(models: ResetModels): ResetCollection[] {
  return [
    resetCollection(models.User),
    resetCollection(models.Patient),
    resetCollection(models.ClinicalEncounter),
    resetCollection(models.Appointment),
    resetCollection(models.StaffProfile),
    resetCollection(models.Department),
    resetCollection(models.HospitalSettings),
    resetCollection(models.Medicine),
    resetCollection(models.InventoryMovement),
    resetCollection(models.Dispense),
    resetCollection(models.LaboratoryTest),
    resetCollection(models.LaboratoryRequest),
    resetCollection(models.ServiceCharge),
    resetCollection(models.Invoice),
    resetCollection(models.Payment),
    resetCollection(models.AdminRoleFence),
  ];
}

function objectId(prefix: string, sequence: number): Types.ObjectId {
  return new Types.ObjectId(`${prefix}${sequence.toString(16).padStart(12, "0")}`);
}

function suffix(sequence: number): string {
  return `DEMO${String(sequence).padStart(8, "0")}`;
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([key]) => key !== "ns" && key !== "v" && key !== "background")
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, entry]) => [key, canonicalize(entry)])
    );
  }
  return value;
}

async function readIndexDefinitions(
  collections: ResetCollection[]
): Promise<Record<string, string[]>> {
  const definitions: Record<string, string[]> = {};
  for (const collection of collections) {
    definitions[collection.name] = (await collection.indexes())
      .map((index) => JSON.stringify(canonicalize(index)))
      .sort();
  }
  return definitions;
}

async function readCounts(collections: ResetCollection[]): Promise<DemoCounts> {
  const counts: DemoCounts = {};
  for (const collection of collections) {
    counts[collection.name] = await collection.count();
  }
  return counts;
}

function dateAtDay(now: Date, dayOffset: number, hour = 9): Date {
  const midnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return new Date(midnight + dayOffset * 86_400_000 + hour * 3_600_000);
}

function dateOfBirth(now: Date, age: number): Date {
  const date = dateAtDay(now, 0);
  date.setUTCFullYear(date.getUTCFullYear() - age);
  return date;
}

async function seedFixtures(
  now: Date,
  session: mongoose.ClientSession,
  models: ResetModels
): Promise<void> {
  const passwordHash = await hashPassword(randomBytes(32).toString("hex"));
  const userIds = DEMO_ROLE_ACCOUNTS.map((account) => new Types.ObjectId(account.id));
  const [adminId, doctorId, receptionId, pharmacyId, laboratoryId] = userIds;
  const createdAt = dateAtDay(now, 0, 8);

  await models.User.insertMany(
    DEMO_ROLE_ACCOUNTS.map((account) => ({
      _id: new Types.ObjectId(account.id),
      username: account.username,
      email: account.email,
      password: passwordHash,
      role: account.role,
      isActive: true,
      appointmentScheduleVersion: 0,
      createdAt,
      updatedAt: createdAt,
    })),
    { session }
  );

  const departmentIds = [1, 2, 3].map((number) => objectId("660000000000", number));
  const departmentDocs = [
    { departmentId: "DEPT-GF-001", name: "Outpatient Care", description: "Synthetic demonstration department." },
    { departmentId: "DEPT-GF-002", name: "Pharmacy", description: "Synthetic demonstration department." },
    { departmentId: "DEPT-GF-003", name: "Laboratory", description: "Synthetic demonstration department." },
  ];
  await models.Department.insertMany(
    departmentDocs.map((department, index) => ({
      _id: departmentIds[index],
      ...department,
      isActive: true,
      createdAt,
      updatedAt: createdAt,
    })),
    { session }
  );

  await models.StaffProfile.insertMany(
    DEMO_ROLE_ACCOUNTS.map((account, index) => ({
      _id: objectId("670000000000", index + 1),
      staffId: `GF-STAFF-${String(index + 1).padStart(3, "0")}`,
      employeeId: `GF-EMP-${String(index + 1).padStart(3, "0")}`,
      fullName: account.username.replace("greenfield-", "").replace("-", " "),
      jobTitle: account.role,
      phone: `000-000-${String(index + 1).padStart(4, "0")}`,
      department: departmentIds[Math.min(index, departmentIds.length - 1)],
      user: userIds[index],
      isActive: true,
      createdAt,
      updatedAt: createdAt,
    })),
    { session }
  );

  await models.HospitalSettings.insertMany(
    [{
      settingsId: "hospital-profile",
      name: "Greenfield Specialist Hospital",
      address: "100 Example Avenue, Fictional City",
      phone: "+000 000 0000",
      contactEmail: "contact@greenfield.example.test",
      timezone: "UTC",
      operatingHours: "Monday-Friday, 08:00-17:00",
      createdAt,
      updatedAt: createdAt,
    }],
    { session }
  );

  const firstNames = [
    "Avery", "Jordan", "Taylor", "Morgan", "Riley", "Casey", "Quinn", "Cameron",
    "Skyler", "Reese", "Finley", "Rowan", "Parker", "Dakota", "Sage",
  ];
  const lastNames = [
    "Example", "Sample", "Fiction", "Demo", "Placeholder", "Mock", "Test",
    "Practice", "Synthetic", "Training",
  ];
  const patients = Array.from({ length: 30 }, (_, index) => {
    const sequence = index + 1;
    return {
      _id: objectId("680000000000", sequence),
      patientId: `PAT-${String(sequence).padStart(6, "0")}`,
      firstName: firstNames[index % firstNames.length],
      lastName: `${lastNames[index % lastNames.length]}${String(sequence).padStart(2, "0")}`,
      dateOfBirth: dateOfBirth(now, 18 + (index % 60)),
      gender: index % 2 === 0 ? "Female" : "Male",
      phoneNumber: `000-000-${String(1000 + sequence).padStart(4, "0")}`,
      address: `${sequence} Fictional Road, Sample District`,
      email: `patient-${String(sequence).padStart(3, "0")}@example.test`,
      emergencyContactName: `Sample Contact ${String(sequence).padStart(3, "0")}`,
      emergencyContactPhone: `000-001-${String(1000 + sequence).padStart(4, "0")}`,
      emergencyContactRelationship: "Fictional contact",
      status: "Active",
      clinicalEncounterWriteVersion: 0,
      appointmentReferenceWriteVersion: 0,
      createdAt,
      updatedAt: createdAt,
    };
  });
  await models.Patient.insertMany(patients, { session });

  const medicineSpecs = [
    { code: "GF-MED-001", name: "Example medicine A", strength: "250 mg", dosageForm: "Tablet", dispensingUnit: "tablet" },
    { code: "GF-MED-002", name: "Example medicine B", strength: "500 mg", dosageForm: "Capsule", dispensingUnit: "capsule" },
    { code: "GF-MED-003", name: "Example medicine C", strength: "10 mg/ml", dosageForm: "Solution", dispensingUnit: "ml" },
  ];
  const medicineIds = medicineSpecs.map((_, index) => objectId("6c0000000000", index + 1));
  await models.Medicine.insertMany(
    medicineSpecs.map((medicine, index) => ({
      _id: medicineIds[index],
      medicineId: `MED-GF-${String(index + 1).padStart(3, "0")}`,
      ...medicine,
      stockOnHand: index === 0 ? 98 : 100,
      revision: 1,
      isActive: true,
      createdAt,
      updatedAt: createdAt,
    })),
    { session }
  );

  const encounterCount = 12;
  const encounterIds = Array.from({ length: encounterCount }, (_, index) =>
    objectId("690000000000", index + 1)
  );
  const encounterDocs = Array.from({ length: encounterCount }, (_, index) => {
    const sequence = index + 1;
    const entryDate = dateAtDay(now, -1 - (index % 20), 10);
    const key = suffix(sequence);
    const authored = {
      createdBy: doctorId,
      createdByName: "Greenfield Doctor",
      updatedBy: doctorId,
      updatedByName: "Greenfield Doctor",
      createdAt: entryDate,
      updatedAt: entryDate,
    };
    return {
      _id: encounterIds[index],
      encounterId: `ENC-${key}`,
      patient: patients[index]._id,
      attendingDoctor: doctorId,
      encounterDate: entryDate,
      status: "Completed",
      revision: 1,
      diagnoses: [{
        diagnosisId: `DGN-${key}`,
        description: "Synthetic demonstration diagnosis",
        isPrimary: true,
        ...authored,
      }],
      consultationNotes: [{
        noteId: `NOTE-${key}`,
        noteType: "Initial",
        presentingConcern: "Fictional sample presentation.",
        assessment: "Synthetic training note; not a real clinical record.",
        planSummary: "Review at a later demonstration appointment.",
        ...authored,
      }],
      treatmentPlans: [{
        planId: `PLAN-${key}`,
        title: "Demonstration plan",
        details: "Fictional educational plan for interface demonstration.",
        ...authored,
      }],
      prescriptions: [{
        prescriptionId: `RX-${key}`,
        medicationName: medicineSpecs[0].name,
        strength: medicineSpecs[0].strength,
        dosage: "One unit",
        route: "Oral",
        frequency: "Once daily",
        durationDays: 5,
        quantity: 5,
        quantityUnit: "tablet",
        instructions: "Synthetic demonstration prescription.",
        prescribedBy: doctorId,
        prescribedByName: "Greenfield Doctor",
        ...authored,
      }],
      amendments: [],
      createdAt: entryDate,
      updatedAt: entryDate,
    };
  });
  await models.ClinicalEncounter.insertMany(encounterDocs, { session });

  const appointmentDocs = Array.from({ length: 10 }, (_, index) => {
    const sequence = index + 1;
    const startsAt = dateAtDay(now, 1 + Math.floor(index / 2), 9 + (index % 2) * 2);
    return {
      _id: objectId("6a0000000000", sequence),
      appointmentId: `APT-${suffix(sequence)}`,
      patient: patients[15 + index]._id,
      doctor: doctorId,
      createdBy: receptionId,
      startsAt,
      endsAt: new Date(startsAt.getTime() + 30 * 60_000),
      durationMinutes: 30,
      status: "Scheduled",
      revision: 0,
      history: [],
      createdAt,
      updatedAt: createdAt,
    };
  });
  await models.Appointment.insertMany(appointmentDocs, { session });

  const testSpecs = [
    { code: "GF-LAB-001", name: "Example blood panel", specimenType: "Synthetic sample" },
    { code: "GF-LAB-002", name: "Example chemistry panel", specimenType: "Synthetic sample" },
    { code: "GF-LAB-003", name: "Example screening test", specimenType: "Synthetic sample" },
  ];
  const testIds = testSpecs.map((_, index) => objectId("6d0000000000", index + 1));
  await models.LaboratoryTest.insertMany(
    testSpecs.map((test, index) => ({
      _id: testIds[index],
      testId: `LAB-GF-${String(index + 1).padStart(3, "0")}`,
      ...test,
      instructions: "Fictional demonstration data only.",
      isActive: true,
      createdAt,
      updatedAt: createdAt,
    })),
    { session }
  );

  await models.LaboratoryRequest.insertMany(
    Array.from({ length: 6 }, (_, index) => {
      const requestDate = dateAtDay(now, -1 - index, 11);
      return {
        _id: objectId("6e0000000000", index + 1),
        requestId: `LREQ-${suffix(index + 1)}`,
        encounter: encounterIds[index],
        encounterId: `ENC-${suffix(index + 1)}`,
        patient: patients[index]._id,
        doctor: doctorId,
        test: testIds[index % testIds.length],
        status: "Completed",
        revision: 2,
        clinicalNote: "Synthetic laboratory request.",
        sampleReference: `SAMPLE-DEMO-${String(index + 1).padStart(4, "0")}`,
        sampleCollectedBy: laboratoryId,
        sampleCollectedByName: "Greenfield Laboratory",
        sampleCollectedAt: requestDate,
        result: {
          observations: [{
            analyte: "Example analyte",
            value: String(10 + index),
            unit: "units",
            referenceRange: "Fictional range",
          }],
          narrative: "Synthetic result for software demonstration only.",
          author: laboratoryId,
          authorName: "Greenfield Laboratory",
          createdAt: requestDate,
        },
        amendments: [],
        createdAt: requestDate,
        updatedAt: requestDate,
      };
    }),
    { session }
  );

  const chargeSpecs = [
    { code: "GF-CHG-CONSULT", name: "Example consultation", amountMinor: 250000 },
    { code: "GF-CHG-LAB", name: "Example laboratory service", amountMinor: 150000 },
    { code: "GF-CHG-REVIEW", name: "Example follow-up review", amountMinor: 100000 },
  ];
  const chargeIds = chargeSpecs.map((_, index) => objectId("6b0000000000", index + 1));
  await models.ServiceCharge.insertMany(
    chargeSpecs.map((charge, index) => ({
      _id: chargeIds[index],
      chargeId: `CHG-${suffix(index + 1)}`,
      ...charge,
      description: "Fictional demonstration charge.",
      currency: "NGN",
      isActive: true,
      revision: 1,
      createdAt,
      updatedAt: createdAt,
    })),
    { session }
  );

  const invoiceSpecs = Array.from({ length: 6 }, (_, index) => {
    const sequence = index + 1;
    const chargeIndex = index % chargeSpecs.length;
    const total = chargeSpecs[chargeIndex].amountMinor;
    const invoiceDate = dateAtDay(now, -1 - index, 13);
    const invoiceId = `INV-${suffix(sequence)}`;
    return {
      _id: objectId("6f0000000000", sequence),
      invoiceId,
      patient: patients[index]._id,
      patientId: patients[index].patientId,
      patientName: `${patients[index].firstName} ${patients[index].lastName}`,
      encounterId: `ENC-${suffix(sequence)}`,
      status: "Paid",
      currency: "NGN",
      items: [{
        charge: chargeIds[chargeIndex],
        chargeId: `CHG-${suffix(chargeIndex + 1)}`,
        code: chargeSpecs[chargeIndex].code,
        name: chargeSpecs[chargeIndex].name,
        quantity: 1,
        unitAmountMinor: total,
        lineTotalMinor: total,
        currency: "NGN",
      }],
      subtotalMinor: total,
      totalMinor: total,
      paidMinor: total,
      outstandingMinor: 0,
      revision: 2,
      idempotencyKey: `demo-invoice-${sequence}`,
      issuedAt: invoiceDate,
      history: [
        {
          type: "CREATED",
          actor: receptionId,
          actorName: "Greenfield Reception",
          timestamp: invoiceDate,
          message: "Synthetic demonstration invoice created.",
        },
        {
          type: "ISSUED",
          actor: adminId,
          actorName: "Greenfield Administrator",
          timestamp: invoiceDate,
          message: "Synthetic demonstration invoice issued.",
        },
        {
          type: "PAYMENT_ALLOCATED",
          actor: receptionId,
          actorName: "Greenfield Reception",
          timestamp: invoiceDate,
          message: "Synthetic demonstration payment allocated.",
        },
      ],
      createdAt: invoiceDate,
      updatedAt: invoiceDate,
    };
  });
  await models.Invoice.insertMany(invoiceSpecs, { session });

  await models.Payment.insertMany(
    invoiceSpecs.map((invoice, index) => ({
      _id: objectId("700000000000", index + 1),
      paymentId: `PAY-${suffix(index + 1)}`,
      amountMinor: invoice.totalMinor,
      currency: "NGN",
      method: index % 2 === 0 ? "CASH" : "CARD",
      reference: `DEMO-REFERENCE-${String(index + 1).padStart(4, "0")}`,
      receivedAt: invoice.issuedAt,
      recordedBy: receptionId,
      recordedByName: "Greenfield Reception",
      allocations: [{
        invoice: invoice._id,
        invoiceId: invoice.invoiceId,
        amountMinor: invoice.totalMinor,
      }],
      idempotencyKey: `demo-payment-${index + 1}`,
      createdAt: invoice.issuedAt,
    })),
    { session }
  );

  await models.InventoryMovement.insertMany(
    medicineSpecs.map((medicine, index) => ({
      _id: objectId("710000000000", index + 1),
      movementId: `MOV-GF-${String(index + 1).padStart(6, "0")}`,
      medicine: medicineIds[index],
      direction: "RECEIVE",
      quantity: 100,
      unit: medicine.dispensingUnit,
      reason: "Synthetic opening stock for demonstration.",
      actor: adminId,
      actorName: "Greenfield Administrator",
      createdAt,
    })),
    { session }
  );
  await models.InventoryMovement.create(
    [{
      _id: objectId("710000000000", 4),
      movementId: "MOV-GF-000004",
      medicine: medicineIds[0],
      direction: "REMOVE",
      quantity: 2,
      unit: medicineSpecs[0].dispensingUnit,
      reason: "Synthetic dispensing demonstration.",
      actor: pharmacyId,
      actorName: "Greenfield Pharmacy",
      createdAt,
    }],
    { session }
  );
  await models.Dispense.insertMany(
    [{
      _id: objectId("720000000000", 1),
      dispenseId: "DSP-GF-000001",
      encounterId: `ENC-${suffix(1)}`,
      prescriptionId: `RX-${suffix(1)}`,
      patient: patients[0]._id,
      medicine: medicineIds[0],
      quantity: 2,
      unit: medicineSpecs[0].dispensingUnit,
      medicationName: medicineSpecs[0].name,
      strength: medicineSpecs[0].strength,
      dosage: "One unit",
      actor: pharmacyId,
      actorName: "Greenfield Pharmacy",
      createdAt,
    }],
    { session }
  );

  await models.AdminRoleFence.insertMany(
    [{ fenceId: "admin-role-fence", revision: 0 }],
    { session }
  );
}

function assertCollectionAllowlist(collections: ResetCollection[]): void {
  const modelCollections = collections.map((collection) => collection.name);
  if (
    modelCollections.length !== EXPECTED_COLLECTIONS.size ||
    modelCollections.some((name) => !EXPECTED_COLLECTIONS.has(name))
  ) {
    throw new Error("Demo reset collection allowlist does not match the application models.");
  }
}

export async function resetDemoDatabase(
  uri = process.env.DEMO_MONGODB_URI,
  confirmation = process.argv.includes("--confirm-demo-reset=prms_demo"),
  options: DemoResetOptions = {}
): Promise<{
  before: DemoCounts;
  after: DemoCounts;
  indexCounts: Record<string, number>;
  indexFingerprint: string;
}> {
  if (!isDemoMode()) throw new Error("DEMO_MODE=true is required to reset demo data.");
  if (!confirmation) throw new Error("Pass --confirm-demo-reset=prms_demo to confirm the demo reset.");
  const targetUri = assertDemoResetDatabaseTarget(
    uri,
    process.env.DEMO_MONGODB_URI
  );
  const connection = mongoose.createConnection();
  let lockToken: string | null = null;
  let resetLockRenewal: NodeJS.Timeout | null = null;
  let renewalPromise: Promise<void> = Promise.resolve();
  let renewalFailure: unknown;
  let finalizingResetTransaction = false;
  let releaseResetLock = true;
  try {
    await connection.openUri(targetUri, { bufferCommands: false });
    assertDemoResetConnectedDatabase(targetUri, connection.name);
    const database = connection.db;
    if (!database) {
      throw new Error("Demo reset could not verify its connected database.");
    }

    const models = createResetModels(connection);
    const collections = createResetCollections(models);
    assertCollectionAllowlist(collections);
    for (const collection of collections) await collection.initialize();
    const requestedLockToken = randomUUID();
    if (!(await acquireDemoResetLock(
      requestedLockToken,
      DEMO_RESET_LOCK_TTL_SECONDS,
      database
    ))) {
      throw new Error("Demo reset could not acquire the writer lock.");
    }
    lockToken = requestedLockToken;
    const resetLockToken = requestedLockToken;
    resetLockRenewal = setInterval(() => {
      if (renewalFailure || finalizingResetTransaction) return;
      renewalPromise = renewalPromise
        .then(() => extendDemoResetLock(
          resetLockToken,
          DEMO_RESET_LOCK_TTL_SECONDS,
          database
        ))
        .catch((error: unknown) => {
          renewalFailure = error;
        });
    }, DEMO_RESET_LOCK_RENEWAL_MILLISECONDS);
    await waitForDemoWritersToDrain(resetLockToken, {
      timeoutMilliseconds: options.writerDrainTimeoutMilliseconds,
      pollMilliseconds: options.writerDrainPollMilliseconds,
      database,
    });
    await renewalPromise;
    if (renewalFailure) {
      throw new Error("Demo reset lock renewal failed while draining writers.");
    }

    const before = await readCounts(collections);
    const indexesBefore = await readIndexDefinitions(collections);

    const session = await connection.startSession();
    releaseResetLock = false;
    try {
      await session.withTransaction(async () => {
        finalizingResetTransaction = false;
        await extendDemoResetLock(
          resetLockToken,
          DEMO_RESET_LOCK_TTL_SECONDS,
          database,
          session
        );
        for (const collection of collections) await collection.clear(session);
        await seedFixtures(new Date(), session, models);
        await renewalPromise;
        if (renewalFailure) {
          throw new Error("Demo reset lock renewal failed.");
        }
        finalizingResetTransaction = true;
        try {
          await extendDemoResetLock(
            resetLockToken,
            DEMO_RESET_LOCK_TTL_SECONDS,
            database,
            session
          );
        } catch (error) {
          finalizingResetTransaction = false;
          throw error;
        }
      });
    } finally {
      await session.endSession();
    }
    finalizingResetTransaction = false;

    const after = await readCounts(collections);
    const indexesAfter = await readIndexDefinitions(collections);
    if (JSON.stringify(indexesBefore) !== JSON.stringify(indexesAfter)) {
      throw new Error("Demo reset changed one or more index definitions.");
    }
    for (const [collection, expectedCount] of Object.entries(EXPECTED_FIXTURE_COUNTS)) {
      if (after[collection] !== expectedCount) {
        throw new Error(`Demo reset produced an unexpected count in ${collection}.`);
      }
    }
    for (const account of DEMO_ROLE_ACCOUNTS) {
      const seededAccount = await models.User.exists({
        _id: account.id,
        email: account.email,
        username: account.username,
        role: account.role,
        isActive: true,
      });
      if (!seededAccount) throw new Error("A stable demo role account failed verification.");
    }
    await renewalPromise;
    if (renewalFailure) {
      throw new Error("Demo reset lock renewal failed.");
    }

    const indexCounts = Object.fromEntries(
      Object.entries(indexesAfter).map(([name, indexes]) => [name, indexes.length])
    );
    const indexFingerprint = createHash("sha256")
      .update(JSON.stringify(indexesAfter))
      .digest("hex");
    releaseResetLock = true;
    return { before, after, indexCounts, indexFingerprint };
  } finally {
    if (resetLockRenewal) clearInterval(resetLockRenewal);
    await renewalPromise;
    try {
      if (releaseResetLock && lockToken && connection.db) {
        await releaseDemoResetLock(lockToken, connection.db);
      }
    } finally {
      await connection.close();
    }
  }
}

async function main(): Promise<void> {
  const startedAt = new Date().toISOString();
  const result = await resetDemoDatabase();
  console.log(JSON.stringify({
    database: DEMO_DATABASE_NAME,
    startedAt,
    completedAt: new Date().toISOString(),
    ...result,
  }));
}

if (process.argv[1]?.toLowerCase().endsWith("resetdemodatabase.ts")) {
  main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : "Unexpected demo reset failure.";
    console.error(`Demo reset failed: ${message}`);
    process.exitCode = 1;
  });
}
