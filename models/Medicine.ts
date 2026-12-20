import "@/models/demoWriterGuard";
import mongoose, { Document, Model, Schema } from "mongoose";
import { COLLECTIONS } from "@/utils/constants";

export interface IMedicineDocument extends Document {
  medicineId: string;
  code: string;
  name: string;
  strength: string;
  dosageForm: string;
  dispensingUnit: string;
  stockOnHand: number;
  revision: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const MedicineSchema = new Schema<IMedicineDocument>(
  {
    medicineId: { type: String, required: true, unique: true, immutable: true },
    code: { type: String, required: true, unique: true, trim: true, maxlength: 40 },
    name: { type: String, required: true, trim: true, maxlength: 160 },
    strength: { type: String, required: true, trim: true, maxlength: 100 },
    dosageForm: { type: String, required: true, trim: true, maxlength: 80 },
    dispensingUnit: { type: String, required: true, trim: true, maxlength: 40 },
    stockOnHand: { type: Number, required: true, default: 0, min: 0 },
    revision: { type: Number, required: true, default: 0, min: 0, validate: Number.isInteger },
    isActive: { type: Boolean, required: true, default: true },
  },
  { timestamps: true, collection: COLLECTIONS.MEDICINES }
);

MedicineSchema.index({ name: 1, strength: 1, isActive: 1 });

const MedicineModel: Model<IMedicineDocument> =
  mongoose.models.Medicine ?? mongoose.model<IMedicineDocument>("Medicine", MedicineSchema);

export default MedicineModel;
