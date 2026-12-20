import "@/models/demoWriterGuard";
import mongoose, { Document, Model, Schema, Types } from "mongoose";
import { BillingCurrency, CURRENCIES, PAYMENT_METHODS, PaymentMethod } from "@/types/billing";
import { COLLECTIONS } from "@/utils/constants";

export interface PaymentAllocationDocument {
  invoice: Types.ObjectId;
  invoiceId: string;
  amountMinor: number;
}

export interface IPaymentDocument extends Document {
  paymentId: string;
  amountMinor: number;
  currency: BillingCurrency;
  method: PaymentMethod;
  reference?: string;
  receivedAt: Date;
  recordedBy: Types.ObjectId;
  recordedByName: string;
  allocations: Types.DocumentArray<PaymentAllocationDocument>;
  idempotencyKey: string;
  createdAt: Date;
}

const PaymentAllocationSchema = new Schema<PaymentAllocationDocument>(
  {
    invoice: { type: Schema.Types.ObjectId, ref: "Invoice", required: true, immutable: true },
    invoiceId: { type: String, required: true, immutable: true },
    amountMinor: { type: Number, required: true, min: 1, validate: Number.isInteger, immutable: true },
  },
  { _id: false, strict: "throw" }
);

const PaymentSchema = new Schema<IPaymentDocument>(
  {
    paymentId: { type: String, required: true, unique: true, immutable: true },
    amountMinor: { type: Number, required: true, min: 1, validate: Number.isInteger, immutable: true },
    currency: { type: String, enum: CURRENCIES, required: true, immutable: true },
    method: { type: String, enum: PAYMENT_METHODS, required: true, immutable: true },
    reference: { type: String, trim: true, maxlength: 120, immutable: true },
    receivedAt: { type: Date, required: true, immutable: true },
    recordedBy: { type: Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
    recordedByName: { type: String, required: true, trim: true, maxlength: 120, immutable: true },
    allocations: { type: [PaymentAllocationSchema], required: true, immutable: true },
    idempotencyKey: { type: String, required: true, unique: true, trim: true, maxlength: 100, immutable: true },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: COLLECTIONS.PAYMENTS }
);

PaymentSchema.index({ receivedAt: -1 });
PaymentSchema.index({ currency: 1, receivedAt: -1 });

const PaymentModel: Model<IPaymentDocument> =
  mongoose.models.Payment ?? mongoose.model<IPaymentDocument>("Payment", PaymentSchema);

export default PaymentModel;
