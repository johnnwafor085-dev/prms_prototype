import "@/models/demoWriterGuard";
import mongoose, { Document, Model, Schema } from "mongoose";
import { COLLECTIONS } from "@/utils/constants";

export interface IHospitalSettingsDocument extends Document {
  settingsId: string;
  name: string;
  address: string;
  phone: string;
  contactEmail: string;
  timezone: string;
  operatingHours: string;
  updatedAt: Date;
}

const HospitalSettingsSchema = new Schema<IHospitalSettingsDocument>(
  {
    settingsId: { type: String, required: true, unique: true, default: "hospital-profile" },
    name: { type: String, required: true, trim: true, maxlength: 160 },
    address: { type: String, required: true, trim: true, maxlength: 500 },
    phone: { type: String, required: true, trim: true, maxlength: 40 },
    contactEmail: { type: String, required: true, trim: true, lowercase: true, maxlength: 254 },
    timezone: { type: String, required: true, trim: true, maxlength: 80 },
    operatingHours: { type: String, required: true, trim: true, maxlength: 500 },
  },
  { timestamps: true, collection: COLLECTIONS.HOSPITAL_SETTINGS, versionKey: false }
);

const HospitalSettingsModel: Model<IHospitalSettingsDocument> =
  mongoose.models.HospitalSettings ??
  mongoose.model<IHospitalSettingsDocument>("HospitalSettings", HospitalSettingsSchema);

export default HospitalSettingsModel;
