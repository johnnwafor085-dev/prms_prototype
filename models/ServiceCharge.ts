import "@/models/demoWriterGuard";
import mongoose, { Document, Model, Schema } from "mongoose";
import { CURRENCIES, BillingCurrency } from "@/types/billing";
import { COLLECTIONS } from "@/utils/constants";

export interface IServiceChargeDocument extends Document {
  chargeId: string;
  code: string;
  name: string;
  description?: string;
  amountMinor: number;
  currency: BillingCurrency;
  isActive: boolean;
  revision: number;
  createdAt: Date;
  updatedAt: Date;
}

const ServiceChargeSchema = new Schema<IServiceChargeDocument>(
  {
    chargeId: { type: String, required: true, unique: true, immutable: true },
    code: { type: String, required: true, unique: true, trim: true, maxlength: 40, immutable: true },
    name: { type: String, required: true, trim: true, maxlength: 160 },
    description: { type: String, trim: true, maxlength: 1_000 },
    amountMinor: { type: Number, required: true, min: 1, validate: Number.isInteger },
    currency: { type: String, enum: CURRENCIES, required: true },
    isActive: { type: Boolean, required: true, default: true },
    revision: { type: Number, required: true, min: 0, default: 0, validate: Number.isInteger },
  },
  { timestamps: true, collection: COLLECTIONS.SERVICE_CHARGES }
);

ServiceChargeSchema.index({ isActive: 1, name: 1 });

const ServiceChargeModel: Model<IServiceChargeDocument> =
  mongoose.models.ServiceCharge ??
  mongoose.model<IServiceChargeDocument>("ServiceCharge", ServiceChargeSchema);

export default ServiceChargeModel;
