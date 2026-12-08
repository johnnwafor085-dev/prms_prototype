import assert from "node:assert/strict";
import test from "node:test";
import mongoose, { Types } from "mongoose";
import ClinicalEncounterModel from "../models/ClinicalEncounter";
import DepartmentModel from "../models/Department";
import DispenseModel from "../models/Dispense";
import InventoryMovementModel from "../models/InventoryMovement";
import LaboratoryRequestModel from "../models/LaboratoryRequest";
import LaboratoryTestModel from "../models/LaboratoryTest";
import MedicineModel from "../models/Medicine";
import PatientModel from "../models/Patient";
import StaffProfileModel from "../models/StaffProfile";
import UserModel from "../models/User";
import type { CurrentUser } from "../lib/currentUser";
import { UserRole } from "../types";
import { generatePatientId } from "../utils/generatePatientId";

const TEST_URI = process.env.MONGODB_TEST_URI;
const DEVELOPMENT_URI = process.env.MONGODB_URI;

function uniqueSuffix(): string {
  return `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function databaseName(uri: string): string {
  let parsed: URL;
  try {
    parsed = new URL(uri);
  } catch {
    throw new Error("MongoDB integration URI must be a valid MongoDB URL.");
  }
  const name = decodeURIComponent(parsed.pathname.replace(/^\/+/, ""));
  assert.ok(name, "MongoDB integration URI must specify a database name.");
  return name;
}

function valueOrThrow<T>(
  result: { success: true; value: T } | { success: false; reason: string; message: string }
): T {
  if (!result.success) throw new Error(`${result.reason}: ${result.message}`);
  return result.value;
}

function assertConflict(result: { success: boolean; reason?: string }): void {
  assert.equal(result.success, false);
  if (!result.success) assert.equal(result.reason, "CONFLICT");
}

test(
  "Sprint 8 production services enforce administration, pharmacy, and laboratory workflows",
  { skip: TEST_URI ? false : "MONGODB_TEST_URI is not configured; no URI fallback is used." },
  async () => {
    assert.ok(TEST_URI, "MONGODB_TEST_URI is required; development URI fallback is disabled.");
    assert.ok(DEVELOPMENT_URI, "MONGODB_URI is required to verify test database separation.");
    assert.notEqual(TEST_URI, DEVELOPMENT_URI, "Test URI must differ from MONGODB_URI.");
    assert.notEqual(
      databaseName(TEST_URI),
      databaseName(DEVELOPMENT_URI),
      "Test URI must use a database separate from MONGODB_URI."
    );

    const originalMongoUri = process.env.MONGODB_URI;
    process.env.MONGODB_URI = TEST_URI;
    const createdUsers: Types.ObjectId[] = [];
    const createdPatients: Types.ObjectId[] = [];
    const createdEncounterIds: string[] = [];
    const createdDepartmentIds: string[] = [];
    const createdStaffIds: string[] = [];
    const createdMedicineIds: string[] = [];
    const createdLaboratoryTestIds: string[] = [];
    const createdRequestIds: string[] = [];
    const createdMedicineObjectIds: Types.ObjectId[] = [];

    try {
      const { connectToDatabase } = await import("../lib/mongodb");
      const {
        createDepartment,
        createStaff,
        createStaffAccount,
        updateStaff,
        updateStaffAccount,
      } = await import("../services/administrationService");
      const {
        adjustInventory,
        createMedicine,
        dispensePrescription,
      } = await import("../services/pharmacyService");
      const {
        appendLaboratoryAmendment,
        createLaboratoryRequest,
        createLaboratoryTest,
        recordLaboratoryResult,
        updateLaboratoryStatus,
      } = await import("../services/laboratoryService");
      const { getAssignableDoctors } = await import("../services/appointmentService");
      const { createClinicalEncounter, updateClinicalEncounter } = await import("../services/clinicalEncounterService");
      const {
        addConsultationNote,
        addPrescription,
      } = await import("../services/clinicalRecordService");

      await connectToDatabase();
      const hello = await mongoose.connection.db?.admin().command({ hello: 1 });
      assert.equal(hello?.isWritablePrimary, true);
      assert.equal(typeof hello?.setName, "string", "MongoDB test target must support transactions.");
      const probe = await mongoose.startSession();
      try {
        await probe.withTransaction(async () => {
          await ClinicalEncounterModel.countDocuments({ encounterId: "__sprint8_probe__" })
            .session(probe)
            .exec();
        });
      } finally {
        await probe.endSession();
      }

      const suffix = uniqueSuffix();
      const syntheticPassword = "$2b$synthetic-not-a-real-password";
      const createUser = async (role: UserRole, tag: string) => {
        const user = await UserModel.create({
          username: `s8-${suffix}-${tag}`,
          email: `s8-${suffix}-${tag}@synthetic.example`,
          password: syntheticPassword,
          role,
        });
        const userId = user._id as Types.ObjectId;
        createdUsers.push(userId);
        const actor: CurrentUser = {
          userId: String(userId),
          username: user.username,
          email: user.email,
          role,
        };
        return { user, actor };
      };

      const { user: adminUser, actor: adminActor } = await createUser(UserRole.ADMIN, "admin");
      const { user: doctorUser, actor: doctorActor } = await createUser(UserRole.DOCTOR, "doctor");
      const { user: inactiveDoctorUser } = await createUser(UserRole.DOCTOR, "inactive-doctor");
      await UserModel.updateOne(
        { _id: inactiveDoctorUser._id },
        { $set: { isActive: false } }
      ).exec();
      const { actor: receptionistActor } = await createUser(UserRole.RECEPTIONIST, "receptionist");
      const { actor: pharmacistActor } = await createUser(UserRole.PHARMACIST, "pharmacist");
      const { actor: technicianActor } = await createUser(UserRole.LABORATORY_TECHNICIAN, "lab-tech");
      const { actor: otherTechnicianActor } = await createUser(UserRole.LABORATORY_TECHNICIAN, "other-tech");
      const assignableDoctors = await getAssignableDoctors(receptionistActor);
      assert.equal(assignableDoctors.success, true);
      if (assignableDoctors.success) {
        assert.equal(assignableDoctors.doctors.some((item) => item.id === String(doctorUser._id)), true);
        assert.equal(assignableDoctors.doctors.some((item) => item.id === String(inactiveDoctorUser._id)), false);
      }

      const department = valueOrThrow(await createDepartment(
        { name: `Synthetic Department ${suffix}` },
        adminActor
      ));
      createdDepartmentIds.push(department.departmentId);
      const staff = valueOrThrow(await createStaff(
        {
          employeeId: `EMP-${suffix}`,
          fullName: "Synthetic Staff",
          jobTitle: "Pharmacy Technician",
          departmentId: department.departmentId,
        },
        adminActor
      ));
      createdStaffIds.push(staff.staffId);
      const linkedStaff = valueOrThrow(await createStaffAccount(
        staff.staffId,
        {
          username: `s8-${suffix}-linked`,
          email: `s8-${suffix}-linked@synthetic.example`,
          password: "Synthetic-Password-123",
          role: UserRole.PHARMACIST,
        },
        adminActor
      ));
      assert.equal(linkedStaff.account?.isActive, true);
      assert.equal(JSON.stringify(linkedStaff).includes("Synthetic-Password-123"), false);
      const linkedUser = await UserModel.findOne({ email: `s8-${suffix}-linked@synthetic.example` })
        .select("_id")
        .lean<{ _id: Types.ObjectId }>()
        .exec();
      assert.ok(linkedUser);
      createdUsers.push(linkedUser._id);
      const deactivatedStaff = valueOrThrow(await updateStaff(
        staff.staffId,
        { isActive: false },
        adminActor
      ));
      assert.equal(deactivatedStaff.isActive, false);
      assert.equal(deactivatedStaff.account?.isActive, false);
      assertConflict(await updateStaffAccount(staff.staffId, { isActive: true }, adminActor));

      const patient = await PatientModel.create({
        patientId: generatePatientId(),
        firstName: "Synthetic",
        lastName: `SprintEight${suffix}`,
        dateOfBirth: new Date("1980-01-01T00:00:00.000Z"),
        gender: "Other",
        phoneNumber: "000-000-0000",
        address: "Synthetic test address",
        status: "Active",
      });
      const patientObjectId = patient._id as Types.ObjectId;
      createdPatients.push(patientObjectId);

      const dispenseEncounter = await createClinicalEncounter(
        { patientId: patient.patientId, encounterDate: "2099-04-20" },
        doctorActor
      );
      if (!dispenseEncounter.success) throw new Error(dispenseEncounter.message);
      const dispenseEncounterId = dispenseEncounter.encounter.encounterId;
      createdEncounterIds.push(dispenseEncounterId);
      const prescription = await addPrescription(
        dispenseEncounterId,
        {
          expectedRevision: 0,
          medicationName: "Synthetic Medicine",
          strength: "10 mg",
          dosage: "One tablet",
          route: "Oral",
          frequency: "Once daily",
          quantity: 3,
          quantityUnit: "tablet",
        },
        doctorActor
      );
      if (!prescription.success) throw new Error(prescription.message);
      const prescriptionId = prescription.record.prescriptions[0].prescriptionId;
      const note = await addConsultationNote(
        dispenseEncounterId,
        {
          expectedRevision: 1,
          noteType: "Initial",
          assessment: "Synthetic integration-test assessment",
        },
        doctorActor
      );
      assert.equal(note.success, true);
      const inProgressEncounter = await updateClinicalEncounter(
        dispenseEncounterId,
        { expectedRevision: 2, status: "In Progress" },
        doctorActor
      );
      if (!inProgressEncounter.success) {
        throw new Error(`Synthetic encounter progress failed: ${inProgressEncounter.reason}: ${inProgressEncounter.message}`);
      }
      const completedEncounter = await updateClinicalEncounter(
        dispenseEncounterId,
        { expectedRevision: 3, status: "Completed" },
        doctorActor
      );
      if (!completedEncounter.success) {
        throw new Error(`Synthetic encounter completion failed: ${completedEncounter.reason}: ${completedEncounter.message}`);
      }

      const medicine = valueOrThrow(await createMedicine(
        {
          code: `S8-${suffix}`,
          name: "Synthetic Medicine",
          strength: "10 mg",
          dosageForm: "Tablet",
          dispensingUnit: "tablet",
        },
        pharmacistActor
      ));
      createdMedicineIds.push(medicine.medicineId);
      const medicineDocument = await MedicineModel.findOne({ medicineId: medicine.medicineId })
        .select("_id")
        .lean<{ _id: Types.ObjectId }>()
        .exec();
      assert.ok(medicineDocument);
      createdMedicineObjectIds.push(medicineDocument._id);
      const stocked = valueOrThrow(await adjustInventory(
        medicine.medicineId,
        { direction: "RECEIVE", quantity: 5, reason: "Synthetic opening stock" },
        pharmacistActor
      ));
      assert.equal(stocked.stockOnHand, 5);
      assert.equal((await dispensePrescription(
        {
          encounterId: dispenseEncounterId,
          prescriptionId,
          medicineId: medicine.medicineId,
        },
        pharmacistActor
      )).success, true);
      const duplicateDispense = await dispensePrescription(
        {
          encounterId: dispenseEncounterId,
          prescriptionId,
          medicineId: medicine.medicineId,
        },
        pharmacistActor
      );
      assertConflict(duplicateDispense);
      assert.equal(
        (await MedicineModel.findOne({ medicineId: medicine.medicineId }).select("stockOnHand").lean<{ stockOnHand: number }>().exec())?.stockOnHand,
        2
      );
      assert.equal((await createMedicine({
        code: `DENY-${suffix}`,
        name: "Denied Medicine",
        strength: "1 mg",
        dosageForm: "Tablet",
        dispensingUnit: "tablet",
      }, adminActor)).success, false);

      const labEncounter = await createClinicalEncounter(
        { patientId: patient.patientId, encounterDate: "2099-04-21" },
        doctorActor
      );
      if (!labEncounter.success) throw new Error(labEncounter.message);
      const labEncounterId = labEncounter.encounter.encounterId;
      createdEncounterIds.push(labEncounterId);
      const laboratoryTest = valueOrThrow(await createLaboratoryTest(
        {
          code: `S8-${suffix}`,
          name: "Synthetic Panel",
          specimenType: "Synthetic specimen",
        },
        technicianActor
      ));
      createdLaboratoryTestIds.push(laboratoryTest.testId);
      const labRequest = valueOrThrow(await createLaboratoryRequest(
        {
          encounterId: labEncounterId,
          expectedRevision: 0,
          testId: laboratoryTest.testId,
          clinicalNote: "Synthetic request note",
        },
        doctorActor
      ));
      createdRequestIds.push(labRequest.requestId);
      assert.equal(labRequest.status, "Requested");
      const collected = valueOrThrow(await updateLaboratoryStatus(
        labRequest.requestId,
        { expectedRevision: 0, status: "Sample Collected", sampleReference: `SAMPLE-${suffix}` },
        technicianActor
      ));
      assert.equal(collected.revision, 1);
      const inProgress = valueOrThrow(await updateLaboratoryStatus(
        labRequest.requestId,
        { expectedRevision: 1, status: "In Progress" },
        technicianActor
      ));
      assert.equal(inProgress.revision, 2);
      const completedLab = valueOrThrow(await recordLaboratoryResult(
        labRequest.requestId,
        {
          expectedRevision: 2,
          observations: [{ analyte: "Synthetic analyte", value: "12", unit: "g/L" }],
          narrative: "Synthetic result",
        },
        technicianActor
      ));
      assert.equal(completedLab.status, "Completed");
      assert.equal(completedLab.canAmendResult, true);
      const amendmentInput = {
        expectedRevision: 3,
        reason: "Synthetic correction",
        observations: [{ analyte: "Synthetic analyte", value: "13", unit: "g/L" }],
      };
      assertConflict(await appendLaboratoryAmendment(
        labRequest.requestId,
        amendmentInput,
        otherTechnicianActor
      ));
      const amended = valueOrThrow(await appendLaboratoryAmendment(
        labRequest.requestId,
        amendmentInput,
        technicianActor
      ));
      assert.equal(amended.amendments.length, 1);
      assert.equal(amended.result?.observations[0].value, "12");
      assertConflict(await appendLaboratoryAmendment(
        labRequest.requestId,
        amendmentInput,
        technicianActor
      ));
      assert.equal((await updateLaboratoryStatus(
        labRequest.requestId,
        { expectedRevision: 4, status: "Cancelled" },
        technicianActor
      )).success, false);
      assert.equal((await createLaboratoryTest(
        { code: `DENY-${suffix}`, name: "Denied Test", specimenType: "Synthetic specimen" },
        doctorActor
      )).success, false);
      assert.ok(adminUser._id);
      assert.ok(doctorUser._id);
    } finally {
      const cleanupTasks: Promise<unknown>[] = [];
      if (createdRequestIds.length > 0) {
        cleanupTasks.push(LaboratoryRequestModel.deleteMany({ requestId: { $in: createdRequestIds } }).exec());
      }
      if (createdEncounterIds.length > 0) {
        cleanupTasks.push(ClinicalEncounterModel.deleteMany({ encounterId: { $in: createdEncounterIds } }).exec());
      }
      if (createdMedicineObjectIds.length > 0) {
        cleanupTasks.push(InventoryMovementModel.deleteMany({ medicine: { $in: createdMedicineObjectIds } }).exec());
      }
      if (createdMedicineIds.length > 0) {
        cleanupTasks.push(MedicineModel.deleteMany({ medicineId: { $in: createdMedicineIds } }).exec());
      }
      if (createdRequestIds.length > 0) {
        cleanupTasks.push(DispenseModel.deleteMany({ encounterId: { $in: createdEncounterIds } }).exec());
      }
      if (createdLaboratoryTestIds.length > 0) {
        cleanupTasks.push(LaboratoryTestModel.deleteMany({ testId: { $in: createdLaboratoryTestIds } }).exec());
      }
      if (createdStaffIds.length > 0) {
        cleanupTasks.push(StaffProfileModel.deleteMany({ staffId: { $in: createdStaffIds } }).exec());
      }
      if (createdDepartmentIds.length > 0) {
        cleanupTasks.push(DepartmentModel.deleteMany({ departmentId: { $in: createdDepartmentIds } }).exec());
      }
      if (createdPatients.length > 0) {
        cleanupTasks.push(PatientModel.deleteMany({ _id: { $in: createdPatients } }).exec());
      }
      if (createdUsers.length > 0) {
        cleanupTasks.push(UserModel.deleteMany({ _id: { $in: createdUsers } }).exec());
      }
      try {
        const cleanupResults = await Promise.allSettled(cleanupTasks);
        if (cleanupResults.some((result) => result.status === "rejected")) {
          throw new Error("One or more Sprint 8 fixture cleanup operations failed.");
        }
      } finally {
        await mongoose.disconnect();
        if (originalMongoUri === undefined) delete process.env.MONGODB_URI;
        else process.env.MONGODB_URI = originalMongoUri;
      }
    }
  }
);
