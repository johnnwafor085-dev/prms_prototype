import "@/models/demoWriterGuard";
import mongoose, { Document, Model, Schema, Types } from "mongoose";
import { COLLECTIONS } from "@/utils/constants";

export interface IDispenseDocument extends Document {
  dispenseId: string;
  encounterId: string;
  prescriptionId: string;
  patient: Types.ObjectId;
  medicine: Types.ObjectId;
  quantity: number;
  unit: string;
  medicationName: string;
  strength?: string;
  dosage: string;
  actor: Types.ObjectId;
  actorName: string;
  createdAt: Date;
}

const DispenseSchema = new Schema<IDispenseDocument>(
  {
    dispenseId: { type: String, required: true, unique: true, immutable: true },
    encounterId: { type: String, required: true, immutable: true },
    prescriptionId: { type: String, required: true, immutable: true },
    patient: { type: Schema.Types.ObjectId, ref: "Patient", required: true, immutable: true },
    medicine: { type: Schema.Types.ObjectId, ref: "Medicine", required: true, immutable: true },
    quantity: { type: Number, required: true, min: Number.EPSILON, immutable: true },
    unit: { type: String, required: true, trim: true, maxlength: 40, immutable: true },
    medicationName: { type: String, required: true, trim: true, maxlength: 200, immutable: true },
    strength: { type: String, trim: true, maxlength: 100, immutable: true },
    dosage: { type: String, required: true, trim: true, maxlength: 200, immutable: true },
    actor: { type: Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
    actorName: { type: String, required: true, trim: true, maxlength: 120, immutable: true },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: COLLECTIONS.DISPENSES }
);

DispenseSchema.index({ encounterId: 1, prescriptionId: 1 }, { unique: true });

const DispenseModel: Model<IDispenseDocument> =
  mongoose.models.Dispense ?? mongoose.model<IDispenseDocument>("Dispense", DispenseSchema);

export default DispenseModel;
