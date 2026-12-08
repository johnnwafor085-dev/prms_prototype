import { z } from "zod";

const requiredText = (max: number) =>
  z.string().trim().min(1).max(max);
const positiveQuantity = z.number().positive().max(1_000_000);

export const MedicineCreateSchema = z.object({
  code: requiredText(40).regex(/^[A-Za-z0-9._-]+$/),
  name: requiredText(160),
  strength: requiredText(100),
  dosageForm: requiredText(80),
  dispensingUnit: requiredText(40),
}).strict();

export const MedicineUpdateSchema = z.object({
  name: requiredText(160).optional(),
  strength: requiredText(100).optional(),
  dosageForm: requiredText(80).optional(),
  dispensingUnit: requiredText(40).optional(),
  isActive: z.boolean().optional(),
}).strict().refine((value) => Object.keys(value).length > 0);

export const InventoryAdjustmentSchema = z.object({
  direction: z.enum(["RECEIVE", "REMOVE"]),
  quantity: positiveQuantity,
  reason: requiredText(500),
}).strict();

export const DispenseSchema = z.object({
  encounterId: z.string().regex(/^ENC-[A-Za-z0-9_-]{12}$/),
  prescriptionId: z.string().regex(/^RX-[A-Za-z0-9_-]{12}$/),
  medicineId: z.string().regex(/^MED-[A-Za-z0-9_-]{12}$/),
}).strict();

export type MedicineCreateInput = z.infer<typeof MedicineCreateSchema>;
export type MedicineUpdateInput = z.infer<typeof MedicineUpdateSchema>;
export type InventoryAdjustmentInput = z.infer<typeof InventoryAdjustmentSchema>;
export type DispenseInput = z.infer<typeof DispenseSchema>;

export interface MedicineResponse {
  medicineId: string;
  code: string;
  name: string;
  strength: string;
  dosageForm: string;
  dispensingUnit: string;
  stockOnHand: number;
  isActive: boolean;
}

export interface PrescriptionForDispensing {
  encounterId: string;
  encounterStatus: string;
  prescriptionId: string;
  patientId: string;
  patientName: string;
  medicationName: string;
  strength?: string;
  dosage: string;
  route: string;
  frequency: string;
  quantity?: number;
  quantityUnit?: string;
  isDispensed: boolean;
  unavailableReason?: string;
}

export interface DispenseResponse {
  dispenseId: string;
  encounterId: string;
  prescriptionId: string;
  patientId: string;
  patientName: string;
  medicineName: string;
  strength: string;
  quantity: number;
  unit: string;
  dispensedBy: string;
  dispensedAt: string;
}
