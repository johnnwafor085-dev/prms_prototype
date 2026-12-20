import { ClientSession, Types } from "mongoose";
import {
  endDemoAwareSession,
  runDemoAwareTransaction,
  startDemoAwareSession,
} from "@/lib/demoAwareTransaction";
import { nanoid } from "nanoid";
import { CurrentUser } from "@/lib/currentUser";
import { connectToDatabase } from "@/lib/mongodb";
import { isSprint8RoleAllowed } from "@/lib/sprint8Policy";
import { isMedicineMatch, isPrescriptionDispensable } from "@/lib/pharmacyPolicy";
import ClinicalEncounterModel from "@/models/ClinicalEncounter";
import DispenseModel from "@/models/Dispense";
import InventoryMovementModel from "@/models/InventoryMovement";
import MedicineModel from "@/models/Medicine";
import PatientModel from "@/models/Patient";
import UserModel from "@/models/User";
import { UserRole } from "@/types";
import {
  DispenseResponse,
  DispenseSchema,
  InventoryAdjustmentSchema,
  MedicineCreateSchema,
  MedicineResponse,
  MedicineUpdateSchema,
  PrescriptionForDispensing,
} from "@/types/pharmacy";

export type PharmacyFailureReason =
  | "VALIDATION"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "SERVER_ERROR";

export interface PharmacyFailure {
  success: false;
  reason: PharmacyFailureReason;
  message: string;
}

export type PharmacyResult<T> = { success: true; value: T } | PharmacyFailure;

interface StoredMedicine {
  _id: Types.ObjectId;
  medicineId: string;
  code: string;
  name: string;
  strength: string;
  dosageForm: string;
  dispensingUnit: string;
  stockOnHand: number;
  isActive: boolean;
}

interface StoredPrescription {
  prescriptionId: string;
  medicationName: string;
  strength?: string;
  dosage: string;
  route: string;
  frequency: string;
  quantity?: number;
  quantityUnit?: string;
}

interface StoredEncounter {
  _id: Types.ObjectId;
  encounterId: string;
  patient: Types.ObjectId;
  attendingDoctor: Types.ObjectId;
  status: string;
  prescriptions: StoredPrescription[];
}

interface StoredPatient {
  _id: Types.ObjectId;
  patientId: string;
  firstName: string;
  lastName: string;
}

interface StoredDispense {
  encounterId: string;
  prescriptionId: string;
}

function fail(reason: PharmacyFailureReason, message: string): PharmacyFailure {
  return { success: false, reason, message };
}

function mapMedicine(item: StoredMedicine): MedicineResponse {
  return {
    medicineId: item.medicineId,
    code: item.code,
    name: item.name,
    strength: item.strength,
    dosageForm: item.dosageForm,
    dispensingUnit: item.dispensingUnit,
    stockOnHand: item.stockOnHand,
    isActive: item.isActive,
  };
}

async function findCurrentActor(
  actor: CurrentUser,
  session?: ClientSession
): Promise<{ id: Types.ObjectId; username: string; role: UserRole } | null> {
  if (!Types.ObjectId.isValid(actor.userId)) return null;
  let query = UserModel.findById(actor.userId)
    .select("_id username role isActive")
    .lean<{ _id: Types.ObjectId; username: string; role: UserRole; isActive?: boolean }>();
  if (session) query = query.session(session);
  const user = await query.exec();
  if (!user || user.isActive === false || user.role !== actor.role) return null;
  return { id: user._id, username: user.username, role: user.role };
}

async function authorizeRead(actor: CurrentUser): Promise<boolean> {
  await connectToDatabase();
  const current = await findCurrentActor(actor);
  return current !== null && isSprint8RoleAllowed(current.role, "pharmacy.read");
}

async function authorizeWrite(actor: CurrentUser): Promise<boolean> {
  await connectToDatabase();
  const current = await findCurrentActor(actor);
  return current !== null && isSprint8RoleAllowed(current.role, "pharmacy.manage");
}

export async function listMedicines(
  actor: CurrentUser
): Promise<PharmacyResult<MedicineResponse[]>> {
  if (!(await authorizeRead(actor))) return fail("FORBIDDEN", "Pharmacy access is required.");
  const items = await MedicineModel.find()
    .sort({ name: 1, strength: 1 })
    .lean<StoredMedicine[]>()
    .exec();
  return { success: true, value: items.map(mapMedicine) };
}

export async function createMedicine(
  input: unknown,
  actor: CurrentUser
): Promise<PharmacyResult<MedicineResponse>> {
  if (!(await authorizeWrite(actor))) return fail("FORBIDDEN", "Pharmacist access is required.");
  const parsed = MedicineCreateSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Medicine details are invalid.");
  try {
    const item = await MedicineModel.create({
      medicineId: `MED-${nanoid(12)}`,
      ...parsed.data,
      stockOnHand: 0,
      revision: 0,
      isActive: true,
    });
    return {
      success: true,
      value: mapMedicine(item.toObject() as unknown as StoredMedicine),
    };
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      return fail("CONFLICT", "Medicine code is already in use.");
    }
    throw error;
  }
}

export async function updateMedicine(
  medicineId: string,
  input: unknown,
  actor: CurrentUser
): Promise<PharmacyResult<MedicineResponse>> {
  if (!(await authorizeWrite(actor))) return fail("FORBIDDEN", "Pharmacist access is required.");
  const parsed = MedicineUpdateSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Medicine details are invalid.");
  const current = await MedicineModel.findOne({ medicineId })
    .select("stockOnHand")
    .lean<{ stockOnHand: number }>()
    .exec();
  if (!current) return fail("NOT_FOUND", "Medicine was not found.");
  if (current.stockOnHand > 0 && parsed.data.dispensingUnit !== undefined) {
    return fail("CONFLICT", "Dispensing unit cannot change while stock remains.");
  }
  const updated = await MedicineModel.findOneAndUpdate(
    { medicineId },
    { $set: parsed.data, $inc: { revision: 1 } },
    { new: true, runValidators: true }
  ).lean<StoredMedicine>().exec();
  if (!updated) return fail("NOT_FOUND", "Medicine was not found.");
  return { success: true, value: mapMedicine(updated) };
}

export async function adjustInventory(
  medicineId: string,
  input: unknown,
  actor: CurrentUser
): Promise<PharmacyResult<MedicineResponse>> {
  if (!(await authorizeWrite(actor))) return fail("FORBIDDEN", "Pharmacist access is required.");
  const parsed = InventoryAdjustmentSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Inventory adjustment is invalid.");

  const session = await startDemoAwareSession();
  let updatedMedicine: StoredMedicine | null = null;
  try {
    await runDemoAwareTransaction(session, async () => {
      const currentActor = await findCurrentActor(actor, session);
      if (currentActor?.role !== UserRole.PHARMACIST) throw new ActorForbiddenError();
      const current = await MedicineModel.findOne({ medicineId, isActive: true })
        .select("_id dispensingUnit stockOnHand")
        .session(session)
        .lean<{ _id: Types.ObjectId; dispensingUnit: string; stockOnHand: number }>()
        .exec();
      if (!current) throw new MedicineMissingError();

      const delta = parsed.data.direction === "RECEIVE"
        ? parsed.data.quantity
        : -parsed.data.quantity;
      const filter: Record<string, unknown> = {
        _id: current._id,
        isActive: true,
      };
      if (delta < 0) filter.stockOnHand = { $gte: parsed.data.quantity };
      const updated = await MedicineModel.findOneAndUpdate(
        filter,
        { $inc: { stockOnHand: delta, revision: 1 } },
        { new: true, session, runValidators: true }
      ).lean<StoredMedicine>().exec();
      if (!updated) throw new InsufficientStockError();

      await InventoryMovementModel.create(
        [{
          movementId: `MOV-${nanoid(12)}`,
          medicine: current._id,
          direction: parsed.data.direction,
          quantity: parsed.data.quantity,
          unit: current.dispensingUnit,
          reason: parsed.data.reason,
          actor: currentActor.id,
          actorName: currentActor.username,
        }],
        { session }
      );
      updatedMedicine = updated;
    });
  } catch (error) {
    if (error instanceof ActorForbiddenError) {
      return fail("FORBIDDEN", "Pharmacist access is required.");
    }
    if (error instanceof MedicineMissingError) return fail("NOT_FOUND", "Active medicine was not found.");
    if (error instanceof InsufficientStockError) return fail("CONFLICT", "Inventory does not contain enough stock.");
    throw error;
  } finally {
    await endDemoAwareSession(session);
  }
  if (!updatedMedicine) return fail("SERVER_ERROR", "Inventory adjustment did not complete.");
  return { success: true, value: mapMedicine(updatedMedicine) };
}

export async function listPrescriptionsForDispensing(
  actor: CurrentUser
): Promise<PharmacyResult<PrescriptionForDispensing[]>> {
  if (!(await authorizeRead(actor))) return fail("FORBIDDEN", "Pharmacy access is required.");
  const encounters = await ClinicalEncounterModel.find({
    status: "Completed",
    "prescriptions.0": { $exists: true },
  })
    .select("encounterId patient prescriptions status updatedAt")
    .sort({ updatedAt: -1 })
    .limit(100)
    .lean<StoredEncounter[]>()
    .exec();
  const patientIds = [...new Set(encounters.map((item) => String(item.patient)))];
  const encounterIds = encounters.map((item) => item.encounterId);
  const [patients, dispenses] = await Promise.all([
    PatientModel.find({ _id: { $in: patientIds } })
      .select("_id patientId firstName lastName")
      .lean<StoredPatient[]>()
      .exec(),
    DispenseModel.find({ encounterId: { $in: encounterIds } })
      .select("encounterId prescriptionId")
      .lean<StoredDispense[]>()
      .exec(),
  ]);
  const patientById = new Map(patients.map((item) => [String(item._id), item]));
  const dispensed = new Set(dispenses.map((item) => `${item.encounterId}:${item.prescriptionId}`));
  const result: PrescriptionForDispensing[] = [];
  for (const encounter of encounters) {
    const patient = patientById.get(String(encounter.patient));
    if (!patient) continue;
    for (const prescription of encounter.prescriptions) {
      const isDispensed = dispensed.has(`${encounter.encounterId}:${prescription.prescriptionId}`);
      result.push({
        encounterId: encounter.encounterId,
        encounterStatus: encounter.status,
        prescriptionId: prescription.prescriptionId,
        patientId: patient.patientId,
        patientName: `${patient.firstName} ${patient.lastName}`,
        medicationName: prescription.medicationName,
        strength: prescription.strength,
        dosage: prescription.dosage,
        route: prescription.route,
        frequency: prescription.frequency,
        quantity: prescription.quantity,
        quantityUnit: prescription.quantityUnit,
        isDispensed,
        unavailableReason: isDispensed
          ? "Already dispensed."
          : !isPrescriptionDispensable(prescription)
            ? "Prescription must specify a quantity and dispensing unit."
            : undefined,
      });
    }
  }
  return { success: true, value: result };
}

export async function dispensePrescription(
  input: unknown,
  actor: CurrentUser
): Promise<PharmacyResult<DispenseResponse>> {
  if (!(await authorizeWrite(actor))) return fail("FORBIDDEN", "Pharmacist access is required.");
  const parsed = DispenseSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Dispensing request is invalid.");

  const session = await startDemoAwareSession();
  let response: DispenseResponse | null = null;
  try {
    await runDemoAwareTransaction(session, async () => {
      const currentActor = await findCurrentActor(actor, session);
      if (currentActor?.role !== UserRole.PHARMACIST) throw new ActorForbiddenError();
      const encounter = await ClinicalEncounterModel.findOne({
        encounterId: parsed.data.encounterId,
        status: "Completed",
        "prescriptions.prescriptionId": parsed.data.prescriptionId,
      })
        .select("encounterId patient prescriptions")
        .session(session)
        .lean<StoredEncounter>()
        .exec();
      if (!encounter) throw new PrescriptionMissingError();
      const prescription = encounter.prescriptions.find(
        (item) => item.prescriptionId === parsed.data.prescriptionId
      );
      if (!prescription) throw new PrescriptionMissingError();
      if (!isPrescriptionDispensable(prescription)) {
        throw new PrescriptionIncompleteError();
      }

      const medicine = await MedicineModel.findOne({
        medicineId: parsed.data.medicineId,
        isActive: true,
      })
        .session(session)
        .lean<StoredMedicine>()
        .exec();
      if (!medicine) throw new MedicineMissingError();
      if (!isMedicineMatch(prescription, medicine)) {
        throw new MedicineMismatchError();
      }
      const alreadyDispensed = await DispenseModel.exists({
        encounterId: encounter.encounterId,
        prescriptionId: prescription.prescriptionId,
      }).session(session);
      if (alreadyDispensed) throw new AlreadyDispensedError();

      const stockUpdated = await MedicineModel.findOneAndUpdate(
        {
          _id: medicine._id,
          isActive: true,
          stockOnHand: { $gte: prescription.quantity },
        },
        { $inc: { stockOnHand: -prescription.quantity, revision: 1 } },
        { new: true, session, runValidators: true }
      ).select("_id").lean<{ _id: Types.ObjectId }>().exec();
      if (!stockUpdated) throw new InsufficientStockError();

      const patient = await PatientModel.findById(encounter.patient)
        .select("patientId firstName lastName")
        .session(session)
        .lean<StoredPatient>()
        .exec();
      if (!patient) throw new PatientMissingError();
      const dispenseId = `DSP-${nanoid(12)}`;
      const now = new Date();
      await DispenseModel.create(
        [{
          dispenseId,
          encounterId: encounter.encounterId,
          prescriptionId: prescription.prescriptionId,
          patient: encounter.patient,
          medicine: medicine._id,
          quantity: prescription.quantity,
          unit: medicine.dispensingUnit,
          medicationName: prescription.medicationName,
          strength: prescription.strength,
          dosage: prescription.dosage,
          actor: currentActor.id,
          actorName: currentActor.username,
          createdAt: now,
        }],
        { session }
      );
      await InventoryMovementModel.create(
        [{
          movementId: `MOV-${nanoid(12)}`,
          medicine: medicine._id,
          direction: "REMOVE",
          quantity: prescription.quantity,
          unit: medicine.dispensingUnit,
          reason: `Dispensed prescription ${prescription.prescriptionId}`,
          actor: currentActor.id,
          actorName: currentActor.username,
          createdAt: now,
        }],
        { session }
      );
      response = {
        dispenseId,
        encounterId: encounter.encounterId,
        prescriptionId: prescription.prescriptionId,
        patientId: patient.patientId,
        patientName: `${patient.firstName} ${patient.lastName}`,
        medicineName: medicine.name,
        strength: medicine.strength,
        quantity: prescription.quantity,
        unit: medicine.dispensingUnit,
        dispensedBy: currentActor.username,
        dispensedAt: now.toISOString(),
      };
    });
  } catch (error) {
    const mappedFailure = mapDispenseFailure(error);
    if (mappedFailure) return mappedFailure;
    throw error;
  } finally {
    await endDemoAwareSession(session);
  }
  if (!response) return fail("SERVER_ERROR", "Dispensing did not complete.");
  return { success: true, value: response };
}

function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error &&
    (error as { code?: unknown }).code === 11000;
}

class ActorForbiddenError extends Error {}
class MedicineMissingError extends Error {}
class MedicineMismatchError extends Error {}
class PrescriptionMissingError extends Error {}
class PrescriptionIncompleteError extends Error {}
class AlreadyDispensedError extends Error {}
class InsufficientStockError extends Error {}
class PatientMissingError extends Error {}

const DISPENSE_FAILURES = new Map<object, [PharmacyFailureReason, string]>([
  [ActorForbiddenError, ["FORBIDDEN", "Pharmacist access is required."]],
  [PrescriptionMissingError, ["NOT_FOUND", "Completed prescription was not found."]],
  [PrescriptionIncompleteError, ["VALIDATION", "Prescription requires a quantity and dispensing unit."]],
  [MedicineMissingError, ["NOT_FOUND", "Active medicine was not found."]],
  [MedicineMismatchError, ["VALIDATION", "Selected catalogue medicine does not match the prescription name, strength, and unit."]],
  [AlreadyDispensedError, ["CONFLICT", "This prescription has already been dispensed."]],
  [InsufficientStockError, ["CONFLICT", "Inventory does not contain enough stock."]],
  [PatientMissingError, ["NOT_FOUND", "Patient record was not found."]],
]);

function mapDispenseFailure(error: unknown): PharmacyFailure | null {
  if (isDuplicateKeyError(error)) {
    return fail("CONFLICT", "This prescription has already been dispensed.");
  }
  if (!(error instanceof Error)) return null;
  const mapped = DISPENSE_FAILURES.get(error.constructor);
  return mapped ? fail(mapped[0], mapped[1]) : null;
}
