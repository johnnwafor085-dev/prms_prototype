import "@/models/demoWriterGuard";
import mongoose, { Document, Model, Schema, Types } from "mongoose";
import { LABORATORY_STATUSES, LaboratoryStatus } from "@/types/laboratory";
import { COLLECTIONS } from "@/utils/constants";

export interface LaboratoryObservation {
  analyte: string;
  value: string;
  unit?: string;
  referenceRange?: string;
}

interface LaboratoryResult {
  observations: LaboratoryObservation[];
  narrative?: string;
  author: Types.ObjectId;
  authorName: string;
  createdAt: Date;
}

interface LaboratoryAmendment {
  reason: string;
  observations: LaboratoryObservation[];
  narrative?: string;
  author: Types.ObjectId;
  authorName: string;
  createdAt: Date;
}

export interface ILaboratoryRequestDocument extends Document {
  requestId: string;
  encounter: Types.ObjectId;
  encounterId: string;
  patient: Types.ObjectId;
  doctor: Types.ObjectId;
  test: Types.ObjectId;
  status: LaboratoryStatus;
  revision: number;
  clinicalNote?: string;
  sampleReference?: string;
  sampleCollectedBy?: Types.ObjectId;
  sampleCollectedByName?: string;
  sampleCollectedAt?: Date;
  result?: LaboratoryResult;
  amendments: Types.DocumentArray<AmendmentDocument>;
  createdAt: Date;
  updatedAt: Date;
}

type AmendmentDocument = LaboratoryAmendment;

const ObservationSchema = new Schema<LaboratoryObservation>(
  {
    analyte: { type: String, required: true, trim: true, maxlength: 120 },
    value: { type: String, required: true, trim: true, maxlength: 500 },
    unit: { type: String, trim: true, maxlength: 40 },
    referenceRange: { type: String, trim: true, maxlength: 120 },
  },
  { _id: false, strict: "throw" }
);

const ResultSchema = new Schema<LaboratoryResult>(
  {
    observations: { type: [ObservationSchema], required: true },
    narrative: { type: String, trim: true, maxlength: 2_000 },
    author: { type: Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
    authorName: { type: String, required: true, trim: true, maxlength: 120, immutable: true },
    createdAt: { type: Date, required: true, immutable: true },
  },
  { _id: false, strict: "throw" }
);

const AmendmentSchema = new Schema<AmendmentDocument>(
  {
    reason: { type: String, required: true, trim: true, maxlength: 1_000, immutable: true },
    observations: { type: [ObservationSchema], required: true, immutable: true },
    narrative: { type: String, trim: true, maxlength: 2_000, immutable: true },
    author: { type: Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
    authorName: { type: String, required: true, trim: true, maxlength: 120, immutable: true },
    createdAt: { type: Date, required: true, immutable: true },
  },
  { _id: false, strict: "throw" }
);

const LaboratoryRequestSchema = new Schema<ILaboratoryRequestDocument>(
  {
    requestId: { type: String, required: true, unique: true, immutable: true },
    encounter: { type: Schema.Types.ObjectId, ref: "ClinicalEncounter", required: true, immutable: true },
    encounterId: { type: String, required: true, immutable: true },
    patient: { type: Schema.Types.ObjectId, ref: "Patient", required: true, immutable: true },
    doctor: { type: Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
    test: { type: Schema.Types.ObjectId, ref: "LaboratoryTest", required: true, immutable: true },
    status: { type: String, required: true, enum: LABORATORY_STATUSES, default: "Requested" },
    revision: { type: Number, required: true, min: 0, default: 0, validate: Number.isInteger },
    clinicalNote: { type: String, trim: true, maxlength: 1_000 },
    sampleReference: { type: String, trim: true, maxlength: 100 },
    sampleCollectedBy: { type: Schema.Types.ObjectId, ref: "User", immutable: true },
    sampleCollectedByName: { type: String, trim: true, maxlength: 120, immutable: true },
    sampleCollectedAt: { type: Date, immutable: true },
    result: { type: ResultSchema },
    amendments: { type: [AmendmentSchema], default: [] },
  },
  { timestamps: true, collection: COLLECTIONS.LABORATORY_REQUESTS }
);

LaboratoryRequestSchema.index({ doctor: 1, createdAt: -1 });
LaboratoryRequestSchema.index({ status: 1, createdAt: -1 });
LaboratoryRequestSchema.index({ patient: 1, createdAt: -1 });

const LaboratoryRequestModel: Model<ILaboratoryRequestDocument> =
  mongoose.models.LaboratoryRequest ??
  mongoose.model<ILaboratoryRequestDocument>("LaboratoryRequest", LaboratoryRequestSchema);

export default LaboratoryRequestModel;
