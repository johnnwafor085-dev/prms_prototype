import "@/models/demoWriterGuard";
import mongoose, { Document, Model, Schema, Types } from "mongoose";
import {
  CLINICAL_ENCOUNTER_STATUS_VALUES,
  ConsultationNoteContentSchema,
  DiagnosisContentSchema,
  ClinicalEncounterStatus,
  PRESCRIPTION_FREQUENCY_VALUES,
  PRESCRIPTION_ROUTE_VALUES,
  PrescriptionContentSchema,
  TreatmentPlanContentSchema,
} from "@/types/clinicalEncounter";
import { COLLECTIONS } from "@/utils/constants";

export interface IClinicalEncounterDocument extends Document {
  encounterId: string;
  patient: Types.ObjectId;
  attendingDoctor: Types.ObjectId;
  encounterDate: Date;
  status: ClinicalEncounterStatus;
  revision: number;
  diagnoses: Types.DocumentArray<DiagnosisDocument>;
  consultationNotes: Types.DocumentArray<ConsultationNoteDocument>;
  treatmentPlans: Types.DocumentArray<TreatmentPlanDocument>;
  prescriptions: Types.DocumentArray<PrescriptionDocument>;
  amendments: Types.DocumentArray<AmendmentDocument>;
  createdAt: Date;
  updatedAt: Date;
}

interface AuthoredClinicalEntry {
  createdBy: Types.ObjectId;
  createdByName: string;
  updatedBy: Types.ObjectId;
  updatedByName: string;
  createdAt: Date;
  updatedAt: Date;
}

interface DiagnosisDocument extends AuthoredClinicalEntry {
  diagnosisId: string;
  description: string;
  code?: string;
  codeSystem?: string;
  isPrimary: boolean;
}

interface ConsultationNoteDocument extends AuthoredClinicalEntry {
  noteId: string;
  noteType: "Initial" | "Progress";
  presentingConcern?: string;
  history?: string;
  examination?: string;
  assessment: string;
  planSummary?: string;
}

interface TreatmentPlanDocument extends AuthoredClinicalEntry {
  planId: string;
  title: string;
  details: string;
  rationale?: string;
  reviewDate?: Date;
}

interface PrescriptionDocument extends AuthoredClinicalEntry {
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
  prescribedBy: Types.ObjectId;
  prescribedByName: string;
}

interface AmendmentDocument {
  amendmentId: string;
  targetType: "Diagnosis" | "ConsultationNote" | "TreatmentPlan" | "Prescription";
  targetId: string;
  reason: string;
  correctedContent: unknown;
  authorId: Types.ObjectId;
  authorName: string;
  createdAt: Date;
}

const authoredEntryFields = {
  createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  createdByName: { type: String, required: true, trim: true, maxlength: 120 },
  updatedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  updatedByName: { type: String, required: true, trim: true, maxlength: 120 },
  createdAt: { type: Date, required: true },
  updatedAt: { type: Date, required: true },
};

const DiagnosisSchema = new Schema<DiagnosisDocument>(
  {
    diagnosisId: { type: String, required: true, immutable: true, maxlength: 64 },
    description: { type: String, required: true, trim: true, minlength: 1, maxlength: 500 },
    code: {
      type: String,
      trim: true,
      minlength: 1,
      maxlength: 32,
      validate: {
        validator(this: DiagnosisDocument, value?: string) {
          return (value === undefined) === (this.codeSystem === undefined);
        },
        message: "Diagnosis code and code system must be supplied together.",
      },
    },
    codeSystem: {
      type: String,
      trim: true,
      minlength: 1,
      maxlength: 40,
      validate: {
        validator(this: DiagnosisDocument, value?: string) {
          return (value === undefined) === (this.code === undefined);
        },
        message: "Diagnosis code and code system must be supplied together.",
      },
    },
    isPrimary: { type: Boolean, required: true, default: false },
    ...authoredEntryFields,
  },
  { _id: false, id: false, strict: "throw" }
);

const ConsultationNoteSchema = new Schema<ConsultationNoteDocument>(
  {
    noteId: { type: String, required: true, immutable: true, maxlength: 64 },
    noteType: { type: String, required: true, enum: ["Initial", "Progress"] },
    presentingConcern: { type: String, trim: true, maxlength: 2_000 },
    history: { type: String, trim: true, maxlength: 5_000 },
    examination: { type: String, trim: true, maxlength: 5_000 },
    assessment: { type: String, required: true, trim: true, minlength: 1, maxlength: 5_000 },
    planSummary: { type: String, trim: true, maxlength: 3_000 },
    ...authoredEntryFields,
  },
  { _id: false, id: false, strict: "throw" }
);

const TreatmentPlanSchema = new Schema<TreatmentPlanDocument>(
  {
    planId: { type: String, required: true, immutable: true, maxlength: 64 },
    title: { type: String, required: true, trim: true, minlength: 1, maxlength: 200 },
    details: { type: String, required: true, trim: true, minlength: 1, maxlength: 5_000 },
    rationale: { type: String, trim: true, maxlength: 3_000 },
    reviewDate: { type: Date },
    ...authoredEntryFields,
  },
  { _id: false, id: false, strict: "throw" }
);

const PrescriptionSchema = new Schema<PrescriptionDocument>(
  {
    prescriptionId: { type: String, required: true, immutable: true, maxlength: 64 },
    medicationName: { type: String, required: true, trim: true, minlength: 1, maxlength: 200 },
    strength: { type: String, trim: true, minlength: 1, maxlength: 100 },
    dosage: { type: String, required: true, trim: true, minlength: 1, maxlength: 200 },
    route: { type: String, required: true, enum: PRESCRIPTION_ROUTE_VALUES },
    frequency: { type: String, required: true, enum: PRESCRIPTION_FREQUENCY_VALUES },
    durationDays: { type: Number, min: 1, max: 3_650, validate: Number.isInteger },
    quantity: { type: Number, min: Number.EPSILON, max: 10_000 },
    quantityUnit: { type: String, trim: true, minlength: 1, maxlength: 40 },
    instructions: { type: String, trim: true, maxlength: 2_000 },
    prescribedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },
    prescribedByName: {
      type: String,
      required: true,
      immutable: true,
      trim: true,
      maxlength: 120,
    },
    ...authoredEntryFields,
  },
  { _id: false, id: false, strict: "throw" }
);

const AmendmentSchema = new Schema<AmendmentDocument>(
  {
    amendmentId: { type: String, required: true, immutable: true, maxlength: 64 },
    targetType: {
      type: String,
      required: true,
      enum: ["Diagnosis", "ConsultationNote", "TreatmentPlan", "Prescription"],
    },
    targetId: { type: String, required: true, maxlength: 64 },
    reason: { type: String, required: true, trim: true, minlength: 1, maxlength: 1_000 },
    correctedContent: {
      type: Schema.Types.Mixed,
      required: true,
      validate: {
        validator(this: AmendmentDocument, value: unknown) {
          switch (this.targetType) {
            case "Diagnosis":
              return DiagnosisContentSchema.safeParse(value).success;
            case "ConsultationNote":
              return ConsultationNoteContentSchema.safeParse(value).success;
            case "TreatmentPlan":
              return TreatmentPlanContentSchema.safeParse(value).success;
            case "Prescription":
              return PrescriptionContentSchema.safeParse(value).success;
            default:
              return false;
          }
        },
        message: "Corrected content must match the amendment target type.",
      },
    },
    authorId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    authorName: { type: String, required: true, trim: true, maxlength: 120 },
    createdAt: { type: Date, required: true },
  },
  { _id: false, id: false, strict: "throw" }
);

const ClinicalEncounterSchema = new Schema<IClinicalEncounterDocument>(
  {
    encounterId: {
      type: String,
      required: true,
      unique: true,
      immutable: true,
      trim: true,
    },
    patient: {
      type: Schema.Types.ObjectId,
      ref: "Patient",
      required: true,
      immutable: true,
    },
    attendingDoctor: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },
    encounterDate: {
      type: Date,
      required: true,
    },
    status: {
      type: String,
      enum: CLINICAL_ENCOUNTER_STATUS_VALUES,
      default: "Draft",
      required: true,
    },
    revision: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
      validate: {
        validator: Number.isInteger,
        message: "Encounter revision must be an integer.",
      },
    },
    diagnoses: { type: [DiagnosisSchema], default: [] },
    consultationNotes: { type: [ConsultationNoteSchema], default: [] },
    treatmentPlans: { type: [TreatmentPlanSchema], default: [] },
    prescriptions: { type: [PrescriptionSchema], default: [] },
    amendments: { type: [AmendmentSchema], default: [] },
  },
  {
    timestamps: true,
    collection: COLLECTIONS.CLINICAL_ENCOUNTERS,
  }
);

ClinicalEncounterSchema.index({ patient: 1, encounterDate: -1 });
ClinicalEncounterSchema.index({ attendingDoctor: 1, encounterDate: -1 });
ClinicalEncounterSchema.index({ encounterDate: -1 });

const ClinicalEncounterModel: Model<IClinicalEncounterDocument> =
  mongoose.models.ClinicalEncounter ??
  mongoose.model<IClinicalEncounterDocument>(
    "ClinicalEncounter",
    ClinicalEncounterSchema
  );

export default ClinicalEncounterModel;
