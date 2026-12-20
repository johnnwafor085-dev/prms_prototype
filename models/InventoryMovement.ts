import "@/models/demoWriterGuard";
import mongoose, { Document, Model, Schema, Types } from "mongoose";
import { COLLECTIONS } from "@/utils/constants";

export interface IInventoryMovementDocument extends Document {
  movementId: string;
  medicine: Types.ObjectId;
  direction: "RECEIVE" | "REMOVE";
  quantity: number;
  unit: string;
  reason: string;
  actor: Types.ObjectId;
  actorName: string;
  createdAt: Date;
}

const InventoryMovementSchema = new Schema<IInventoryMovementDocument>(
  {
    movementId: { type: String, required: true, unique: true, immutable: true },
    medicine: { type: Schema.Types.ObjectId, ref: "Medicine", required: true, immutable: true },
    direction: { type: String, required: true, enum: ["RECEIVE", "REMOVE"], immutable: true },
    quantity: { type: Number, required: true, min: Number.EPSILON, immutable: true },
    unit: { type: String, required: true, trim: true, maxlength: 40, immutable: true },
    reason: { type: String, required: true, trim: true, maxlength: 500, immutable: true },
    actor: { type: Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
    actorName: { type: String, required: true, trim: true, maxlength: 120, immutable: true },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: COLLECTIONS.INVENTORY_MOVEMENTS }
);

const InventoryMovementModel: Model<IInventoryMovementDocument> =
  mongoose.models.InventoryMovement ??
  mongoose.model<IInventoryMovementDocument>("InventoryMovement", InventoryMovementSchema);

export default InventoryMovementModel;
