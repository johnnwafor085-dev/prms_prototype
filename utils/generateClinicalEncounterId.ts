import { nanoid } from "nanoid";

export function generateClinicalEncounterId(): string {
  return `ENC-${nanoid(12)}`;
}
