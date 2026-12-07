import { z } from "zod";

/**
 * types/patient.ts
 *
 * Shared TypeScript types for the Patient domain.
 *
 * WHY THIS FILE EXISTS:
 * This is the single source of truth for the shape of a Patient
 * record. The Mongoose schema (models/Patient.ts), the service
 * layer (services/patientService.ts), the API route, and the
 * registration form will all import from here — never redefine
 * these fields independently. This prevents the kind of field
 * mismatch that occurred when two different prompts proposed
 * different field sets for patient registration.
 *
 * FIELDS (per original dissertation requirements document):
 *   patientId    - system-generated unique identifier
 *   firstName    - patient's first name
 *   lastName     - patient's last name
 *   dateOfBirth  - patient's date of birth
 *   gender       - patient's gender
 *   phoneNumber  - contact phone number
 *   address      - residential address
 *
 * CYCLOMATIC COMPLEXITY: 0
 *   Type declarations contain no executable logic and therefore
 *   contribute zero to McCabe's Cyclomatic Complexity. This file
 *   serves as a useful zero-complexity baseline when comparing
 *   against the service layer in Chapter 5.
 */

// ─── Gender ───────────────────────────────────────────────────────────────────

/**
 * Valid gender values for a patient record.
 * A union type (not a free-form string) prevents invalid values
 * at compile time and removes the need for a runtime enum check
 * in the service layer — reducing CC there by one decision point.
 */
export type Gender = "Male" | "Female" | "Other";
export type PatientStatus = "Active" | "Inactive";

export const GENDER_VALUES = ["Male", "Female", "Other"] as const;
export const PATIENT_STATUS_VALUES = ["Active", "Inactive"] as const;

const optionalContactText = z.string().trim().max(100).optional();
const optionalPhoneNumber = z.string().trim().max(32).optional();
const optionalEmail = z.string().trim().max(254).refine(
  (value) => value === "" || z.string().email().safeParse(value).success,
  "Enter a valid email address."
).optional();

const dateOfBirthSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(
  (value) => {
    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  },
  "A valid date of birth is required."
);

export const PatientRegistrationSchema = z.object({
  firstName: z.string().trim().min(1, "First name is required.").max(100),
  lastName: z.string().trim().min(1, "Last name is required.").max(100),
  dateOfBirth: dateOfBirthSchema,
  gender: z.enum(GENDER_VALUES),
  phoneNumber: z.string().trim().min(1, "Phone number is required.").max(32),
  address: z.string().trim().min(1, "Address is required.").max(500),
  email: optionalEmail,
  emergencyContactName: optionalContactText,
  emergencyContactPhone: optionalPhoneNumber,
  emergencyContactRelationship: optionalContactText,
}).strict();

export const PatientUpdateSchema = PatientRegistrationSchema
  .partial()
  .extend({
    status: z.enum(PATIENT_STATUS_VALUES).optional(),
  })
  .strict();

// ─── Patient Document Shape ───────────────────────────────────────────────────

/**
 * IPatient
 *
 * Shape of a patient record as stored in MongoDB.
 * Used by the Mongoose schema, the service layer, and any
 * component or API response that handles a full patient record.
 */
export interface IPatient {
  _id?:         string;
  patientId:    string;   // System-generated — e.g. PAT-K7MN3Q
  firstName:    string;
  lastName:     string;
  dateOfBirth:  Date;
  gender:       Gender;
  phoneNumber:  string;
  address:      string;
  email?:       string;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  emergencyContactRelationship?: string;
  status?:      PatientStatus;
  createdAt?:   Date;
  updatedAt?:   Date;
}

// ─── Patient Registration Input ───────────────────────────────────────────────

/**
 * PatientRegistrationInput
 *
 * Shape of the data submitted when registering a new patient.
 * Deliberately excludes system-generated fields (patientId,
 * _id, createdAt, updatedAt) since the caller never supplies these —
 * the service layer generates or assigns them.
 *
 * This is the type the Stage 4 registration form will conform to,
 * and the type the Stage 5 API route will accept as its request body.
 */
export type PatientRegistrationInput = z.infer<typeof PatientRegistrationSchema>;
export type PatientUpdateInput = z.infer<typeof PatientUpdateSchema>;

/**
 * PersistedPatient
 *
 * Represents a patient record as it exists once successfully
 * persisted in MongoDB. Unlike IPatient (which marks _id,
 * createdAt, and updatedAt as optional to support pre-persistence
 * contexts such as registration input), PersistedPatient
 * guarantees these fields are present — Mongoose's
 * `timestamps: true` and ID assignment-on-create make this a safe,
 * accurate guarantee for any document actually read back from the
 * database.
 *
 * This is the correct type for:
 *   - The result of a .lean<T>() query against PatientModel
 *   - Any function that only ever receives data already confirmed
 *     to exist in the database (e.g. mapToDetailResponse)
 *
 * IPatient remains correct and unchanged for contexts where a
 * patient object may not yet be persisted.
 */
export type PersistedPatient = Required<Pick<IPatient, "_id" | "createdAt" | "updatedAt">> &
  Omit<IPatient, "_id" | "createdAt" | "updatedAt">;

// ─── Patient Registration Errors ──────────────────────────────────────────────

/**
 * PatientRegistrationErrors
 *
 * Field-level validation error map for the registration form.
 * Mirrors the FormErrors pattern already established in
 * components/forms/LoginForm.tsx — kept consistent across
 * the codebase so both forms share the same error-handling shape.
 */
export type PatientRegistrationErrors = Partial<Record<keyof PatientRegistrationInput, string>>;
export type PatientUpdateErrors = Partial<Record<keyof PatientUpdateInput, string>>;
