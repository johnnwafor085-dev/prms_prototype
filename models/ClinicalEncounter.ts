import mongoose, { Document, Model, Schema, Types } from "mongoose";
import {
  CLINICAL_ENCOUNTER_STATUS_VALUES,
  ClinicalEncounterStatus,
} from "@/types/clinicalEncounter";
import { COLLECTIONS } from "@/utils/constants";

export interface IClinicalEncounterDocument extends Document {
  encounterId: string;
  patient: Types.ObjectId;
  attendingDoctor: Types.ObjectId;
  encounterDate: Date;
  status: ClinicalEncounterStatus;
  createdAt: Date;
  updatedAt: Date;
}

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
