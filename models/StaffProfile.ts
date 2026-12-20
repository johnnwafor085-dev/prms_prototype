import "@/models/demoWriterGuard";
import mongoose, { Document, Model, Schema, Types } from "mongoose";
import { COLLECTIONS } from "@/utils/constants";

export interface IStaffProfileDocument extends Document {
  staffId: string;
  employeeId: string;
  fullName: string;
  jobTitle: string;
  phone?: string;
  department?: Types.ObjectId;
  user?: Types.ObjectId;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const StaffProfileSchema = new Schema<IStaffProfileDocument>(
  {
    staffId: { type: String, required: true, unique: true, immutable: true },
    employeeId: { type: String, required: true, unique: true, trim: true, maxlength: 40 },
    fullName: { type: String, required: true, trim: true, maxlength: 120 },
    jobTitle: { type: String, required: true, trim: true, maxlength: 100 },
    phone: { type: String, trim: true, maxlength: 40 },
    department: { type: Schema.Types.ObjectId, ref: "Department" },
    user: { type: Schema.Types.ObjectId, ref: "User", unique: true, sparse: true },
    isActive: { type: Boolean, required: true, default: true },
  },
  { timestamps: true, collection: COLLECTIONS.STAFF }
);

const StaffProfileModel: Model<IStaffProfileDocument> =
  mongoose.models.StaffProfile ??
  mongoose.model<IStaffProfileDocument>("StaffProfile", StaffProfileSchema);

export default StaffProfileModel;
