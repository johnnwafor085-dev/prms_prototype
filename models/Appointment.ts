import "@/models/demoWriterGuard";
import mongoose, { Document, Model, Schema, Types } from "mongoose";
import {
  APPOINTMENT_STATUS_VALUES,
  AppointmentStatus,
} from "@/types/appointment";
import { COLLECTIONS } from "@/utils/constants";

interface AppointmentScheduleHistory {
  startsAt: Date;
  endsAt: Date;
  durationMinutes: number;
  status: "Scheduled" | "Cancelled";
}

interface AppointmentHistoryEntry {
  type: "RESCHEDULED" | "CANCELLED";
  actor: Types.ObjectId;
  actorName: string;
  timestamp: Date;
  previous: AppointmentScheduleHistory;
  next: AppointmentScheduleHistory;
  cancellationReason?: string;
}

export interface IAppointmentDocument extends Document {
  appointmentId: string;
  patient: Types.ObjectId;
  doctor: Types.ObjectId;
  createdBy: Types.ObjectId;
  startsAt: Date;
  endsAt: Date;
  durationMinutes: number;
  status: AppointmentStatus;
  revision: number;
  history: Types.DocumentArray<AppointmentHistoryEntry>;
  createdAt: Date;
  updatedAt: Date;
}

const AppointmentScheduleHistorySchema = new Schema<AppointmentScheduleHistory>(
  {
    startsAt: { type: Date, required: true },
    endsAt: { type: Date, required: true },
    durationMinutes: { type: Number, required: true, min: 5, max: 480 },
    status: { type: String, enum: ["Scheduled", "Cancelled"], required: true },
  },
  { _id: false, id: false, strict: "throw" }
);

const AppointmentHistorySchema = new Schema<AppointmentHistoryEntry>(
  {
    type: { type: String, enum: ["RESCHEDULED", "CANCELLED"], required: true },
    actor: { type: Schema.Types.ObjectId, ref: "User", required: true },
    actorName: { type: String, required: true, trim: true, maxlength: 120 },
    timestamp: { type: Date, required: true },
    previous: { type: AppointmentScheduleHistorySchema, required: true },
    next: { type: AppointmentScheduleHistorySchema, required: true },
    cancellationReason: { type: String, trim: true, maxlength: 1_000 },
  },
  { _id: false, id: false, strict: "throw" }
);

const AppointmentSchema = new Schema<IAppointmentDocument>(
  {
    appointmentId: {
      type: String,
      required: true,
      unique: true,
      immutable: true,
      trim: true,
      match: /^APT-[A-Za-z0-9_-]{12}$/,
    },
    patient: {
      type: Schema.Types.ObjectId,
      ref: "Patient",
      required: true,
      immutable: true,
    },
    doctor: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },
    startsAt: { type: Date, required: true },
    endsAt: { type: Date, required: true },
    durationMinutes: {
      type: Number,
      required: true,
      min: 5,
      max: 480,
      validate: Number.isInteger,
    },
    status: {
      type: String,
      enum: APPOINTMENT_STATUS_VALUES,
      default: "Scheduled",
      required: true,
    },
    revision: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
      validate: Number.isInteger,
    },
    history: { type: [AppointmentHistorySchema], default: [] },
  },
  {
    timestamps: true,
    collection: COLLECTIONS.APPOINTMENTS,
  }
);

AppointmentSchema.index({ doctor: 1, startsAt: 1, status: 1 });
AppointmentSchema.index({ patient: 1, startsAt: -1 });

const AppointmentModel: Model<IAppointmentDocument> =
  mongoose.models.Appointment ??
  mongoose.model<IAppointmentDocument>("Appointment", AppointmentSchema);

export default AppointmentModel;
