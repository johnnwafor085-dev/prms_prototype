import "@/models/demoWriterGuard";
import mongoose, { Document, Model, Schema } from "mongoose";
import { COLLECTIONS } from "@/utils/constants";

export interface ILaboratoryTestDocument extends Document {
  testId: string;
  code: string;
  name: string;
  specimenType: string;
  instructions?: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const LaboratoryTestSchema = new Schema<ILaboratoryTestDocument>(
  {
    testId: { type: String, required: true, unique: true, immutable: true },
    code: { type: String, required: true, unique: true, trim: true, maxlength: 40 },
    name: { type: String, required: true, trim: true, maxlength: 160 },
    specimenType: { type: String, required: true, trim: true, maxlength: 100 },
    instructions: { type: String, trim: true, maxlength: 1_000 },
    isActive: { type: Boolean, required: true, default: true },
  },
  { timestamps: true, collection: COLLECTIONS.LABORATORY_TESTS }
);

const LaboratoryTestModel: Model<ILaboratoryTestDocument> =
  mongoose.models.LaboratoryTest ??
  mongoose.model<ILaboratoryTestDocument>("LaboratoryTest", LaboratoryTestSchema);

export default LaboratoryTestModel;
