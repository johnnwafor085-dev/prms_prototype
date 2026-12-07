import type { Gender, PatientStatus } from "@/types/patient";

/**
 * Allowlisted profile response. Deliberately excludes MongoDB `_id` and clinical
 * fields; no clinical-record fields currently exist in the patient model.
 */
export interface PatientDetailResponse {
  patientId: string;
  firstName: string;
  lastName: string;
  dateOfBirth: Date;
  gender: Gender;
  phoneNumber: string;
  address: string;
  email?: string;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  emergencyContactRelationship?: string;
  status: PatientStatus;
  createdAt: Date;
  updatedAt: Date;
}
