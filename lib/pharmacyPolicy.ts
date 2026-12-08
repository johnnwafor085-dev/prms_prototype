import type { PrescriptionForDispensing } from "@/types/pharmacy";
import type { MedicineResponse } from "@/types/pharmacy";

export function isPrescriptionDispensable(
  prescription: Pick<PrescriptionForDispensing, "quantity" | "quantityUnit">
): prescription is Pick<
  PrescriptionForDispensing,
  "quantity" | "quantityUnit"
> & { quantity: number; quantityUnit: string } {
  return (
    typeof prescription.quantity === "number" &&
    prescription.quantity > 0 &&
    Boolean(prescription.quantityUnit?.trim())
  );
}

export function isMedicineMatch(
  prescription: Pick<
    PrescriptionForDispensing,
    "medicationName" | "strength" | "quantityUnit"
  >,
  medicine: Pick<MedicineResponse, "name" | "strength" | "dispensingUnit">
): boolean {
  return normalize(prescription.medicationName) === normalize(medicine.name) &&
    normalize(prescription.strength ?? "") === normalize(medicine.strength) &&
    normalize(prescription.quantityUnit ?? "") === normalize(medicine.dispensingUnit);
}

function normalize(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLocaleLowerCase("en");
}
