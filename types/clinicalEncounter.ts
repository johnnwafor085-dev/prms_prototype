import { z } from "zod";

export const CLINICAL_ENCOUNTER_STATUS_VALUES = [
  "Draft",
  "In Progress",
  "Completed",
  "Cancelled",
] as const;

export type ClinicalEncounterStatus =
  (typeof CLINICAL_ENCOUNTER_STATUS_VALUES)[number];

export const OPEN_CLINICAL_ENCOUNTER_STATUSES = [
  "Draft",
  "In Progress",
] as const satisfies readonly ClinicalEncounterStatus[];

const EXPECTED_REVISION_SCHEMA = z.number().int().min(0);
const patientIdSchema = z.string().trim().regex(/^PAT-[A-Z0-9]{6}$/);
export const DiagnosisIdSchema = z.string().regex(/^DGN-[A-Za-z0-9_-]{12}$/);
export const ConsultationNoteIdSchema = z
  .string()
  .regex(/^NOTE-[A-Za-z0-9_-]{12}$/);
export const TreatmentPlanIdSchema = z.string().regex(/^PLAN-[A-Za-z0-9_-]{12}$/);
export const PrescriptionIdSchema = z.string().regex(/^RX-[A-Za-z0-9_-]{12}$/);

export const PRESCRIPTION_ROUTE_VALUES = [
  "Oral",
  "Injection",
  "Topical",
  "Inhaled",
  "Ophthalmic",
  "Otic",
  "Rectal",
  "Other",
] as const;

export const PRESCRIPTION_FREQUENCY_VALUES = [
  "Once",
  "Once daily",
  "Twice daily",
  "Three times daily",
  "Four times daily",
  "Every 4 hours",
  "Every 6 hours",
  "Every 8 hours",
  "Every 12 hours",
  "As needed",
  "Other",
] as const;

const encounterDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }, "Enter a valid date.");

const requiredText = (maximum: number) =>
  z.string().trim().min(1, "This field cannot be blank.").max(maximum);
const optionalText = (maximum: number) => z.string().trim().max(maximum).optional();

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
    expectedRevision: EXPECTED_REVISION_SCHEMA,
    encounterDate: encounterDateSchema.optional(),
    status: z.enum(CLINICAL_ENCOUNTER_STATUS_VALUES).optional(),
  })
  .strict()
  .refine(
    (value) => value.encounterDate !== undefined || value.status !== undefined,
    { message: "At least one permitted field is required." }
  );

export type ClinicalEncounterCreateInput = z.infer<
  typeof ClinicalEncounterCreateSchema
>;
export type ClinicalEncounterUpdateInput = z.infer<
  typeof ClinicalEncounterUpdateSchema
>;

const diagnosisFields = {
  description: requiredText(500),
  code: requiredText(32).optional(),
  codeSystem: requiredText(40).optional(),
};

function validateDiagnosisCodePair(
  value: { code?: string; codeSystem?: string },
  context: z.RefinementCtx
): void {
  if ((value.code === undefined) !== (value.codeSystem === undefined)) {
    context.addIssue({
      code: "custom",
      path: ["code"],
      message: "Diagnosis code and code system must be supplied together.",
    });
  }
}

export const DiagnosisContentSchema = z
  .object(diagnosisFields)
  .strict()
  .superRefine(validateDiagnosisCodePair);

export const DiagnosisCreateSchema = z
  .object({
    expectedRevision: EXPECTED_REVISION_SCHEMA,
    ...diagnosisFields,
    isPrimary: z.boolean().optional(),
  })
  .strict()
  .superRefine(validateDiagnosisCodePair);

export const DiagnosisUpdateSchema = z
  .object({
    expectedRevision: EXPECTED_REVISION_SCHEMA,
    description: requiredText(500).optional(),
    code: requiredText(32).optional(),
    codeSystem: requiredText(40).optional(),
    isPrimary: z.boolean().optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.description !== undefined ||
      value.code !== undefined ||
      value.codeSystem !== undefined ||
      value.isPrimary !== undefined,
    { message: "At least one diagnosis field is required." }
  )
  .superRefine(validateDiagnosisCodePair);

const consultationNoteFields = {
  noteType: z.enum(["Initial", "Progress"]),
  presentingConcern: optionalText(2_000),
  history: optionalText(5_000),
  examination: optionalText(5_000),
  assessment: requiredText(5_000),
  planSummary: optionalText(3_000),
};

export const ConsultationNoteContentSchema = z
  .object(consultationNoteFields)
  .strict();

export const ConsultationNoteCreateSchema = z
  .object({
    expectedRevision: EXPECTED_REVISION_SCHEMA,
    ...consultationNoteFields,
  })
  .strict();

export const ConsultationNoteUpdateSchema = z
  .object({
    expectedRevision: EXPECTED_REVISION_SCHEMA,
    noteType: z.enum(["Initial", "Progress"]).optional(),
    presentingConcern: optionalText(2_000),
    history: optionalText(5_000),
    examination: optionalText(5_000),
    assessment: requiredText(5_000).optional(),
    planSummary: optionalText(3_000),
  })
  .strict()
  .refine(
    (value) => Object.keys(value).some((key) => key !== "expectedRevision"),
    { message: "At least one consultation-note field is required." }
  );

const treatmentPlanFields = {
  title: requiredText(200),
  details: requiredText(5_000),
  rationale: optionalText(3_000),
  reviewDate: encounterDateSchema.optional(),
};

export const TreatmentPlanContentSchema = z
  .object(treatmentPlanFields)
  .strict();

const prescriptionFields = {
  medicationName: requiredText(200),
  strength: optionalText(100),
  dosage: requiredText(200),
  route: z.enum(PRESCRIPTION_ROUTE_VALUES),
  frequency: z.enum(PRESCRIPTION_FREQUENCY_VALUES),
  durationDays: z.number().int().min(1).max(3_650).optional(),
  quantity: z.number().positive().max(10_000).optional(),
  quantityUnit: optionalText(40),
  instructions: optionalText(2_000),
};

export const PrescriptionContentSchema = z
  .object(prescriptionFields)
  .strict();

export const PrescriptionCreateSchema = z
  .object({
    expectedRevision: EXPECTED_REVISION_SCHEMA,
    ...prescriptionFields,
  })
  .strict();

export const PrescriptionUpdateSchema = z
  .object({
    expectedRevision: EXPECTED_REVISION_SCHEMA,
    medicationName: requiredText(200).optional(),
    strength: optionalText(100),
    dosage: requiredText(200).optional(),
    route: z.enum(PRESCRIPTION_ROUTE_VALUES).optional(),
    frequency: z.enum(PRESCRIPTION_FREQUENCY_VALUES).optional(),
    durationDays: z.number().int().min(1).max(3_650).optional(),
    quantity: z.number().positive().max(10_000).optional(),
    quantityUnit: optionalText(40),
    instructions: optionalText(2_000),
  })
  .strict()
  .refine(
    (value) => Object.keys(value).some((key) => key !== "expectedRevision"),
    { message: "At least one prescription field is required." }
  );

export const TreatmentPlanCreateSchema = z
  .object({
    expectedRevision: EXPECTED_REVISION_SCHEMA,
    ...treatmentPlanFields,
  })
  .strict();

export const TreatmentPlanUpdateSchema = z
  .object({
    expectedRevision: EXPECTED_REVISION_SCHEMA,
    title: requiredText(200).optional(),
    details: requiredText(5_000).optional(),
    rationale: optionalText(3_000),
    reviewDate: encounterDateSchema.optional(),
  })
  .strict()
  .refine(
    (value) => Object.keys(value).some((key) => key !== "expectedRevision"),
    { message: "At least one treatment-plan field is required." }
  );

const amendmentReasonSchema = requiredText(1_000);

export const ClinicalAmendmentSchema = z.discriminatedUnion("targetType", [
  z
    .object({
      expectedRevision: EXPECTED_REVISION_SCHEMA,
      targetType: z.literal("Diagnosis"),
      targetId: DiagnosisIdSchema,
      reason: amendmentReasonSchema,
      correctedContent: DiagnosisContentSchema,
    })
    .strict(),
  z
    .object({
      expectedRevision: EXPECTED_REVISION_SCHEMA,
      targetType: z.literal("ConsultationNote"),
      targetId: ConsultationNoteIdSchema,
      reason: amendmentReasonSchema,
      correctedContent: ConsultationNoteContentSchema,
    })
    .strict(),
  z
    .object({
      expectedRevision: EXPECTED_REVISION_SCHEMA,
      targetType: z.literal("TreatmentPlan"),
      targetId: TreatmentPlanIdSchema,
      reason: amendmentReasonSchema,
      correctedContent: TreatmentPlanContentSchema,
    })
    .strict(),
  z
    .object({
      expectedRevision: EXPECTED_REVISION_SCHEMA,
      targetType: z.literal("Prescription"),
      targetId: PrescriptionIdSchema,
      reason: amendmentReasonSchema,
      correctedContent: PrescriptionContentSchema,
    })
    .strict(),
]);

export type ClinicalAmendmentInput = z.infer<typeof ClinicalAmendmentSchema>;
export type DiagnosisCreateInput = z.infer<typeof DiagnosisCreateSchema>;
export type DiagnosisUpdateInput = z.infer<typeof DiagnosisUpdateSchema>;
export type ConsultationNoteCreateInput = z.infer<
  typeof ConsultationNoteCreateSchema
>;
export type ConsultationNoteUpdateInput = z.infer<
  typeof ConsultationNoteUpdateSchema
>;
export type TreatmentPlanCreateInput = z.infer<typeof TreatmentPlanCreateSchema>;
export type TreatmentPlanUpdateInput = z.infer<typeof TreatmentPlanUpdateSchema>;
export type PrescriptionCreateInput = z.infer<typeof PrescriptionCreateSchema>;
export type PrescriptionUpdateInput = z.infer<typeof PrescriptionUpdateSchema>;

export interface ClinicalEntryAuthor {
  authorName: string;
  createdAt: string;
  updatedAt: string;
}

export interface DiagnosisResponse extends ClinicalEntryAuthor {
  diagnosisId: string;
  description: string;
  code?: string;
  codeSystem?: string;
  isPrimary: boolean;
}

export interface ConsultationNoteResponse extends ClinicalEntryAuthor {
  noteId: string;
  noteType: "Initial" | "Progress";
  presentingConcern?: string;
  history?: string;
  examination?: string;
  assessment: string;
  planSummary?: string;
}

export interface TreatmentPlanResponse extends ClinicalEntryAuthor {
  planId: string;
  title: string;
  details: string;
  rationale?: string;
  reviewDate?: string;
}

export interface PrescriptionResponse extends ClinicalEntryAuthor {
  prescriptionId: string;
  medicationName: string;
  strength?: string;
  dosage: string;
  route: (typeof PRESCRIPTION_ROUTE_VALUES)[number];
  frequency: (typeof PRESCRIPTION_FREQUENCY_VALUES)[number];
  durationDays?: number;
  quantity?: number;
  quantityUnit?: string;
  instructions?: string;
  prescribedByName: string;
}

interface ClinicalAmendmentResponseBase {
  amendmentId: string;
  targetId: string;
  reason: string;
  authorName: string;
  createdAt: string;
}

export type ClinicalAmendmentResponse =
  | (ClinicalAmendmentResponseBase & {
      targetType: "Diagnosis";
      correctedContent: z.infer<typeof DiagnosisContentSchema>;
    })
  | (ClinicalAmendmentResponseBase & {
      targetType: "ConsultationNote";
      correctedContent: z.infer<typeof ConsultationNoteContentSchema>;
    })
  | (ClinicalAmendmentResponseBase & {
      targetType: "TreatmentPlan";
      correctedContent: z.infer<typeof TreatmentPlanContentSchema>;
    })
  | (ClinicalAmendmentResponseBase & {
      targetType: "Prescription";
      correctedContent: z.infer<typeof PrescriptionContentSchema>;
    });

export interface ClinicalRecordResponse {
  encounterId: string;
  status: ClinicalEncounterStatus;
  revision: number;
  diagnoses: DiagnosisResponse[];
  consultationNotes: ConsultationNoteResponse[];
  treatmentPlans: TreatmentPlanResponse[];
  prescriptions: PrescriptionResponse[];
  amendments: ClinicalAmendmentResponse[];
}

export interface ClinicalHistoryEncounterResponse extends ClinicalRecordResponse {
  patientId: string;
  encounterDate: string;
  attendingDoctorName: string;
  createdAt: string;
  updatedAt: string;
}

export interface ClinicalHistoryResponse {
  patientId: string;
  encounters: ClinicalHistoryEncounterResponse[];
}

export interface ClinicalEncounterResponse {
  encounterId: string;
  patientId: string;
  attendingDoctorName: string;
  encounterDate: string;
  status: ClinicalEncounterStatus;
  revision: number;
  createdAt: string;
  updatedAt: string;
}
