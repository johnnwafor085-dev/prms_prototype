import { z } from "zod";

export const CLINICAL_ENCOUNTER_STATUS_VALUES = [
  "Draft",
  "In Progress",
  "Completed",
  "Cancelled",
] as const;

export type ClinicalEncounterStatus =
  (typeof CLINICAL_ENCOUNTER_STATUS_VALUES)[number];

const patientIdSchema = z.string().trim().regex(/^PAT-[A-Z0-9]{6}$/);

const encounterDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }, "Enter a valid encounter date.");

export const ClinicalEncounterIdSchema = z
  .string()
  .regex(/^ENC-[A-Za-z0-9_-]{12}$/);

export const ClinicalEncounterListQuerySchema = z
  .object({ patientId: patientIdSchema.optional() })
  .strict();

export const ClinicalEncounterCreateSchema = z
  .object({
    patientId: patientIdSchema,
    encounterDate: encounterDateSchema,
  })
  .strict();

export const ClinicalEncounterUpdateSchema = z
  .object({
    encounterDate: encounterDateSchema.optional(),
    status: z.enum(CLINICAL_ENCOUNTER_STATUS_VALUES).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one permitted field is required.",
  });

export type ClinicalEncounterCreateInput = z.infer<
  typeof ClinicalEncounterCreateSchema
>;
export type ClinicalEncounterUpdateInput = z.infer<
  typeof ClinicalEncounterUpdateSchema
>;

export interface ClinicalEncounterResponse {
  encounterId: string;
  patientId: string;
  attendingDoctorName: string;
  encounterDate: string;
  status: ClinicalEncounterStatus;
  createdAt: string;
  updatedAt: string;
}
