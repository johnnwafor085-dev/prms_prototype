import assert from "node:assert/strict";
import test from "node:test";
import { UserRole } from "../types";
import { isSprint8RoleAllowed } from "../lib/sprint8Policy";
import { isAllowedLaboratoryTransition } from "../lib/laboratoryPolicy";
import { isMedicineMatch, isPrescriptionDispensable } from "../lib/pharmacyPolicy";
import {
  DepartmentCreateSchema,
  HospitalSettingsSchema,
  StaffCreateSchema,
  UserAccountCreateSchema,
} from "../types/staff";
import {
  DispenseSchema,
  InventoryAdjustmentSchema,
  MedicineCreateSchema,
} from "../types/pharmacy";
import {
  LaboratoryAmendmentSchema,
  LaboratoryRequestCreateSchema,
  LaboratoryResultSchema,
  LaboratoryStatusUpdateSchema,
  LaboratoryTestCreateSchema,
} from "../types/laboratory";
import { PrescriptionCreateSchema } from "../types/clinicalEncounter";

test("Sprint 8 role matrix preserves existing clinical and appointment boundaries", () => {
  assert.equal(isSprint8RoleAllowed(UserRole.ADMIN, "administration"), true);
  assert.equal(isSprint8RoleAllowed(UserRole.DOCTOR, "administration"), false);
  assert.equal(isSprint8RoleAllowed(UserRole.RECEPTIONIST, "pharmacy.read"), false);
  assert.equal(isSprint8RoleAllowed(UserRole.ADMIN, "pharmacy.read"), true);
  assert.equal(isSprint8RoleAllowed(UserRole.PHARMACIST, "pharmacy.manage"), true);
  assert.equal(isSprint8RoleAllowed(UserRole.DOCTOR, "pharmacy.manage"), false);
  assert.equal(isSprint8RoleAllowed(UserRole.DOCTOR, "laboratory.requests.create"), true);
  assert.equal(isSprint8RoleAllowed(UserRole.LABORATORY_TECHNICIAN, "laboratory.requests.manage"), true);
  assert.equal(isSprint8RoleAllowed(UserRole.ADMIN, "laboratory.requests.manage"), false);
  assert.equal(isSprint8RoleAllowed(UserRole.RECEPTIONIST, "laboratory.read"), false);
});

test("staff, account, department, and settings contracts reject unknown and invalid fields", () => {
  assert.equal(
    DepartmentCreateSchema.safeParse({ name: "Synthetic Department", unexpected: true }).success,
    false
  );
  assert.equal(
    UserAccountCreateSchema.safeParse({
      username: "test-user",
      email: "staff@example.test",
      password: "short",
      role: UserRole.PHARMACIST,
    }).success,
    false
  );
  assert.equal(
    StaffCreateSchema.safeParse({
      employeeId: "EMP-001",
      fullName: "Synthetic User",
      jobTitle: "Pharmacist",
      account: {
        username: "staff",
        email: "staff@example.test",
        password: "SyntheticPassword123",
        role: UserRole.PHARMACIST,
      },
      userId: "attacker-controlled",
    }).success,
    false
  );
  assert.equal(
    HospitalSettingsSchema.safeParse({
      name: "Synthetic Hospital",
      address: "Synthetic address",
      phone: "000",
      contactEmail: "not-an-email",
      timezone: "UTC",
      operatingHours: "Weekdays",
    }).success,
    false
  );
  assert.equal(
    HospitalSettingsSchema.safeParse({
      name: "Synthetic Hospital",
      address: "Synthetic address",
      phone: "000",
      contactEmail: "hospital@example.test",
      timezone: "not/a-timezone",
      operatingHours: "Weekdays",
    }).success,
    false
  );
});

test("pharmacy catalogue and inventory contracts are strict and bounded", () => {
  assert.equal(
    MedicineCreateSchema.safeParse({
      code: "MED-001",
      name: "Synthetic Medicine",
      strength: "10 mg",
      dosageForm: "Tablet",
      dispensingUnit: "tablet",
      stockOnHand: 500,
    }).success,
    false
  );
  assert.equal(
    InventoryAdjustmentSchema.safeParse({
      direction: "REMOVE",
      quantity: 0,
      reason: "Synthetic adjustment",
    }).success,
    false
  );
  assert.equal(
    DispenseSchema.safeParse({
      encounterId: "ENC-abcdefghijkl",
      prescriptionId: "RX-abcdefghijkl",
      medicineId: "MED-abcdefghijkl",
      quantity: 100,
    }).success,
    false
  );
});

test("prescription dispensing requires explicit quantity and unit without breaking legacy prescriptions", () => {
  const legacyPrescription = {
    expectedRevision: 0,
    medicationName: "Synthetic Medicine",
    dosage: "One tablet",
    route: "Oral",
    frequency: "Once daily",
  };
  assert.equal(PrescriptionCreateSchema.safeParse(legacyPrescription).success, true);
  assert.equal(isPrescriptionDispensable({}), false);
  assert.equal(isPrescriptionDispensable({ quantity: 5 }), false);
  assert.equal(isPrescriptionDispensable({ quantity: 5, quantityUnit: "tablet" }), true);
  assert.equal(
    isMedicineMatch(
      { medicationName: " synthetic medicine ", strength: "10 MG", quantityUnit: "Tablet" },
      { name: "Synthetic Medicine", strength: "10 mg", dispensingUnit: "tablet" }
    ),
    true
  );
  assert.equal(
    isMedicineMatch(
      { medicationName: "Synthetic Medicine", strength: "20 mg", quantityUnit: "tablet" },
      { name: "Synthetic Medicine", strength: "10 mg", dispensingUnit: "tablet" }
    ),
    false
  );
});

test("laboratory contracts validate requests, statuses, results, and amendments", () => {
  assert.equal(
    LaboratoryTestCreateSchema.safeParse({
      code: "CBC",
      name: "Complete Blood Count",
      specimenType: "Blood",
      extra: "not permitted",
    }).success,
    false
  );
  assert.equal(
    LaboratoryRequestCreateSchema.safeParse({
      encounterId: "ENC-abcdefghijkl",
      expectedRevision: 2,
      testId: "LAB-abcdefghijkl",
      patientId: "PAT-ABC123",
    }).success,
    false
  );
  assert.equal(
    LaboratoryStatusUpdateSchema.safeParse({
      expectedRevision: 0,
      status: "Sample Collected",
    }).success,
    false
  );
  assert.equal(
    LaboratoryResultSchema.safeParse({
      expectedRevision: 0,
      observations: [{ analyte: "Synthetic analyte", value: "12", unit: "g/L" }],
      privateNote: "unsupported",
    }).success,
    false
  );
  assert.equal(
    LaboratoryAmendmentSchema.safeParse({
      expectedRevision: 1,
      reason: "Correction",
      observations: [],
    }).success,
    false
  );
});

test("laboratory lifecycle permits only intended transitions", () => {
  assert.equal(isAllowedLaboratoryTransition("Requested", "Sample Collected"), true);
  assert.equal(isAllowedLaboratoryTransition("Requested", "Cancelled"), true);
  assert.equal(isAllowedLaboratoryTransition("Sample Collected", "In Progress"), true);
  assert.equal(isAllowedLaboratoryTransition("In Progress", "Cancelled"), true);
  assert.equal(isAllowedLaboratoryTransition("Completed", "Cancelled"), false);
  assert.equal(isAllowedLaboratoryTransition("Completed", "In Progress"), false);
  assert.equal(isAllowedLaboratoryTransition("Requested", "Completed"), false);
});
