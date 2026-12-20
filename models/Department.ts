import "@/models/demoWriterGuard";
import mongoose, { Document, Model, Schema } from "mongoose";
import { COLLECTIONS } from "@/utils/constants";

export interface IDepartmentDocument extends Document {
  departmentId: string;
  name: string;
  description?: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const DepartmentSchema = new Schema<IDepartmentDocument>(
  {
    departmentId: { type: String, required: true, unique: true, immutable: true },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    description: { type: String, trim: true, maxlength: 500 },
    isActive: { type: Boolean, required: true, default: true },
  },
  { timestamps: true, collection: COLLECTIONS.DEPARTMENTS }
);

const DepartmentModel: Model<IDepartmentDocument> =
  mongoose.models.Department ??
  mongoose.model<IDepartmentDocument>("Department", DepartmentSchema);

export default DepartmentModel;
