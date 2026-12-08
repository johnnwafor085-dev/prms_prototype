import { z } from "zod";

export const LABORATORY_STATUSES = [
  "Requested",
  "Sample Collected",
  "In Progress",
  "Completed",
  "Cancelled",
] as const;
export type LaboratoryStatus = (typeof LABORATORY_STATUSES)[number];

const requiredText = (max: number) =>
  z.string().trim().min(1).max(max);

export const LaboratoryTestCreateSchema = z.object({
  code: requiredText(40).regex(/^[A-Za-z0-9._-]+$/),
  name: requiredText(160),
  specimenType: requiredText(100),
  instructions: z.string().trim().max(1_000).optional(),
}).strict();

export const LaboratoryTestUpdateSchema = z.object({
  name: requiredText(160).optional(),
  specimenType: requiredText(100).optional(),
  instructions: z.string().trim().max(1_000).optional(),
  isActive: z.boolean().optional(),
}).strict().refine((value) => Object.keys(value).length > 0);

export const LaboratoryRequestCreateSchema = z.object({
  encounterId: z.string().regex(/^ENC-[A-Za-z0-9_-]{12}$/),
  expectedRevision: z.number().int().min(0),
  testId: z.string().regex(/^LAB-[A-Za-z0-9_-]{12}$/),
  clinicalNote: z.string().trim().max(1_000).optional(),
}).strict();

export const LaboratoryStatusUpdateSchema = z.object({
  expectedRevision: z.number().int().min(0),
  status: z.enum(["Sample Collected", "In Progress", "Cancelled"]),
  sampleReference: z.string().trim().min(1).max(100).optional(),
}).strict().superRefine((value, context) => {
  if (value.status === "Sample Collected" && !value.sampleReference) {
    context.addIssue({
      code: "custom",
      path: ["sampleReference"],
      message: "Sample reference is required when the sample is collected.",
    });
  }
});

export const LaboratoryObservationSchema = z.object({
  analyte: requiredText(120),
  value: requiredText(500),
  unit: z.string().trim().max(40).optional(),
  referenceRange: z.string().trim().max(120).optional(),
}).strict();

export const LaboratoryResultSchema = z.object({
  expectedRevision: z.number().int().min(0),
  observations: z.array(LaboratoryObservationSchema).min(1).max(100),
  narrative: z.string().trim().max(2_000).optional(),
}).strict();

export const LaboratoryAmendmentSchema = z.object({
  expectedRevision: z.number().int().min(0),
  reason: requiredText(1_000),
  observations: z.array(LaboratoryObservationSchema).min(1).max(100),
  narrative: z.string().trim().max(2_000).optional(),
}).strict();

export type LaboratoryRequestCreateInput = z.infer<typeof LaboratoryRequestCreateSchema>;
export type LaboratoryStatusUpdateInput = z.infer<typeof LaboratoryStatusUpdateSchema>;
export type LaboratoryResultInput = z.infer<typeof LaboratoryResultSchema>;
export type LaboratoryAmendmentInput = z.infer<typeof LaboratoryAmendmentSchema>;

export interface LaboratoryTestResponse {
  testId: string;
  code: string;
  name: string;
  specimenType: string;
  instructions?: string;
  isActive: boolean;
}

export interface LaboratoryObservationResponse {
  analyte: string;
  value: string;
  unit?: string;
  referenceRange?: string;
}

export interface LaboratoryRequestResponse {
  requestId: string;
  encounterId: string;
  patientId: string;
  patientName: string;
  doctorName: string;
  test: LaboratoryTestResponse;
  status: LaboratoryStatus;
  revision: number;
  clinicalNote?: string;
  sampleReference?: string;
  result?: {
    observations: LaboratoryObservationResponse[];
    narrative?: string;
    authorName: string;
    createdAt: string;
  };
  canAmendResult: boolean;
  amendments: Array<{
    reason: string;
    authorName: string;
    createdAt: string;
    observations: LaboratoryObservationResponse[];
    narrative?: string;
  }>;
}
