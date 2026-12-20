import "@/models/demoWriterGuard";
import mongoose, { Document, Model, Schema, Types } from "mongoose";
import { BillingCurrency, INVOICE_STATUSES, InvoiceStatus } from "@/types/billing";
import { COLLECTIONS } from "@/utils/constants";

export interface InvoiceItemDocument {
  charge: Types.ObjectId;
  chargeId: string;
  code: string;
  name: string;
  quantity: number;
  unitAmountMinor: number;
  lineTotalMinor: number;
  currency: BillingCurrency;
}

export interface InvoiceHistoryDocument {
  type: "CREATED" | "ISSUED" | "PAYMENT_ALLOCATED" | "VOIDED";
  actor: Types.ObjectId;
  actorName: string;
  timestamp: Date;
  message: string;
}

export interface IInvoiceDocument extends Document {
  invoiceId: string;
  patient: Types.ObjectId;
  patientId: string;
  patientName: string;
  encounterId?: string;
  appointmentId?: string;
  status: InvoiceStatus;
  currency: BillingCurrency;
  items: Types.DocumentArray<InvoiceItemDocument>;
  subtotalMinor: number;
  totalMinor: number;
  paidMinor: number;
  outstandingMinor: number;
  revision: number;
  idempotencyKey?: string;
  issuedAt?: Date;
  voidedAt?: Date;
  history: Types.DocumentArray<InvoiceHistoryDocument>;
  createdAt: Date;
  updatedAt: Date;
}

const InvoiceItemSchema = new Schema<InvoiceItemDocument>(
  {
    charge: { type: Schema.Types.ObjectId, ref: "ServiceCharge", required: true, immutable: true },
    chargeId: { type: String, required: true, immutable: true },
    code: { type: String, required: true, immutable: true },
    name: { type: String, required: true, immutable: true },
    quantity: { type: Number, required: true, min: 1, validate: Number.isInteger, immutable: true },
    unitAmountMinor: { type: Number, required: true, min: 1, validate: Number.isInteger, immutable: true },
    lineTotalMinor: { type: Number, required: true, min: 1, validate: Number.isInteger, immutable: true },
    currency: { type: String, required: true, immutable: true },
  },
  { _id: false, strict: "throw" }
);

const InvoiceHistorySchema = new Schema<InvoiceHistoryDocument>(
  {
    type: { type: String, enum: ["CREATED", "ISSUED", "PAYMENT_ALLOCATED", "VOIDED"], required: true, immutable: true },
    actor: { type: Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
    actorName: { type: String, required: true, immutable: true },
    timestamp: { type: Date, required: true, immutable: true },
    message: { type: String, required: true, trim: true, maxlength: 1_000, immutable: true },
  },
  { _id: false, strict: "throw" }
);

const InvoiceSchema = new Schema<IInvoiceDocument>(
  {
    invoiceId: { type: String, required: true, unique: true, immutable: true },
    patient: { type: Schema.Types.ObjectId, ref: "Patient", required: true, immutable: true },
    patientId: { type: String, required: true, immutable: true },
    patientName: { type: String, required: true, immutable: true },
    encounterId: { type: String, immutable: true },
    appointmentId: { type: String, immutable: true },
    status: { type: String, enum: INVOICE_STATUSES, required: true, default: "Draft" },
    currency: { type: String, required: true, immutable: true },
    items: { type: [InvoiceItemSchema], required: true, immutable: true },
    subtotalMinor: { type: Number, required: true, min: 0, validate: Number.isInteger, immutable: true },
    totalMinor: { type: Number, required: true, min: 1, validate: Number.isInteger, immutable: true },
    paidMinor: { type: Number, required: true, min: 0, default: 0, validate: Number.isInteger },
    outstandingMinor: { type: Number, required: true, min: 0, validate: Number.isInteger },
    revision: { type: Number, required: true, min: 0, default: 0, validate: Number.isInteger },
    idempotencyKey: { type: String, trim: true, maxlength: 100, sparse: true, unique: true, immutable: true },
    issuedAt: { type: Date },
    voidedAt: { type: Date },
    history: { type: [InvoiceHistorySchema], required: true, default: [] },
  },
  { timestamps: true, collection: COLLECTIONS.INVOICES }
);

InvoiceSchema.index({ patient: 1, createdAt: -1 });
InvoiceSchema.index({ status: 1, createdAt: -1 });
InvoiceSchema.index({ currency: 1, status: 1 });

const InvoiceModel: Model<IInvoiceDocument> =
  mongoose.models.Invoice ?? mongoose.model<IInvoiceDocument>("Invoice", InvoiceSchema);

export default InvoiceModel;
