import assert from "node:assert/strict";
import test from "node:test";
import mongoose, { Types } from "mongoose";
import AppointmentModel from "../models/Appointment";
import PatientModel from "../models/Patient";
import UserModel from "../models/User";
import { UserRole } from "../types";
import { generatePatientId } from "../utils/generatePatientId";
import { APPOINTMENT_SLOT_BLOCKING_STATUSES } from "../types/appointment";
import type { AppointmentActor } from "../lib/appointmentAuthorization";
import type { AppointmentResult } from "../services/appointmentService";

const TEST_URI = process.env.MONGODB_TEST_URI;
const DEVELOPMENT_URI = process.env.MONGODB_URI;

function uniqueSuffix(): string {
  return `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function requireAppointment(result: AppointmentResult) {
  if (!result.success) throw new Error(result.message);
  return result.appointment;
}

function databaseName(uri: string): string {
  let parsed: URL;
  try {
    parsed = new URL(uri);
  } catch {
    throw new Error("MongoDB integration URI must be a valid MongoDB URL.");
  }
  const name = decodeURIComponent(parsed.pathname.replace(/^\/+/, ""));
  assert.ok(name, "MongoDB integration URI must specify a database name.");
  return name;
}

function isScheduleFenceUpdate(update: unknown): boolean {
  if (typeof update !== "object" || update === null || !("$inc" in update)) {
    return false;
  }
  const increment = update.$inc;
  return (
    typeof increment === "object" &&
    increment !== null &&
    "appointmentScheduleVersion" in increment
  );
}

async function concurrentlyAtDoctorFence<T, U>(
  firstOperation: () => Promise<T>,
  secondOperation: () => Promise<U>
): Promise<[T, U]> {
  let arrivals = 0;
  let releaseBarrier!: () => void;
  const barrier = new Promise<void>((resolve) => {
    releaseBarrier = resolve;
  });
  const originalFindOneAndUpdate = UserModel.findOneAndUpdate;
  const boundFindOneAndUpdate = originalFindOneAndUpdate.bind(UserModel);

  UserModel.findOneAndUpdate = ((
    ...args: Parameters<typeof UserModel.findOneAndUpdate>
  ) => {
    const query = boundFindOneAndUpdate(...args);
    if (!isScheduleFenceUpdate(args[1])) return query;

    const execute = query.exec.bind(query);
    query.exec = (async (...execArgs: Parameters<typeof query.exec>) => {
      arrivals += 1;
      if (arrivals === 2) releaseBarrier();
      if (arrivals <= 2) await barrier;
      return execute(...execArgs);
    }) as typeof query.exec;
    return query;
  }) as typeof UserModel.findOneAndUpdate;

  try {
    const results = await Promise.all([firstOperation(), secondOperation()]);
    assert.ok(
      arrivals >= 2,
      "Both transactions must reach the shared Doctor schedule fence."
    );
    return results;
  } finally {
    releaseBarrier();
    UserModel.findOneAndUpdate = originalFindOneAndUpdate;
  }
}

function assertFailure(
  result: { success: boolean; reason?: string },
  reason: string
): void {
  assert.equal(result.success, false);
  if (!result.success) {
    assert.notEqual(result.reason, "SERVER_ERROR");
    assert.equal(result.reason, reason);
  }
}

test(
  "production appointment services enforce availability, roles, audit, and concurrency",
  { skip: TEST_URI ? false : "MONGODB_TEST_URI is not configured; no URI fallback is used." },
  async () => {
    assert.ok(TEST_URI, "MONGODB_TEST_URI is required; development URI fallback is disabled.");
    assert.ok(DEVELOPMENT_URI, "MONGODB_URI is required to verify test database separation.");
    assert.notEqual(
      TEST_URI,
      DEVELOPMENT_URI,
      "MONGODB_TEST_URI must be distinct from MONGODB_URI."
    );
    assert.notEqual(
      databaseName(TEST_URI),
      databaseName(DEVELOPMENT_URI),
      "MONGODB_TEST_URI must use a database separate from MONGODB_URI."
    );

    const originalMongoUri = process.env.MONGODB_URI;
    process.env.MONGODB_URI = TEST_URI;
    const createdUserIds: Types.ObjectId[] = [];
    const createdPatientIds: Types.ObjectId[] = [];
    const createdAppointmentIds: string[] = [];
    let receptionistObjectId: Types.ObjectId | null = null;

    try {
      const { connectToDatabase } = await import("../lib/mongodb");
      const {
        cancelAppointment,
        createAppointment,
        getAppointments,
        getAssignableDoctors,
        rescheduleAppointment,
        updateAppointmentStatus,
      } = await import("../services/appointmentService");
      const { deletePatient } = await import("../services/patientService");
      await connectToDatabase();

      const hello = await mongoose.connection.db?.admin().command({ hello: 1 });
      assert.equal(hello?.isWritablePrimary, true);
      assert.equal(
        typeof hello?.setName === "string",
        true,
        "MONGODB_TEST_URI must target a MongoDB replica set for transactions."
      );
      const probe = await mongoose.startSession();
      try {
        await probe.withTransaction(async () => {
          await AppointmentModel.countDocuments({ appointmentId: "__sprint7_probe__" })
            .session(probe)
            .exec();
        });
      } finally {
        await probe.endSession();
      }

      const suffix = uniqueSuffix();
      const doctor = await UserModel.create({
        username: `sprint7-${suffix}-doctor`,
        email: `sprint7-${suffix}-doctor@synthetic.example`,
        password: "$2b$synthetic-not-a-real-password",
        role: UserRole.DOCTOR,
      });
      createdUserIds.push(doctor._id as Types.ObjectId);
      const otherDoctor = await UserModel.create({
        username: `sprint7-${suffix}-other-doctor`,
        email: `sprint7-${suffix}-other-doctor@synthetic.example`,
        password: "$2b$synthetic-not-a-real-password",
        role: UserRole.DOCTOR,
      });
      createdUserIds.push(otherDoctor._id as Types.ObjectId);
      const receptionist = await UserModel.create({
        username: `sprint7-${suffix}-receptionist`,
        email: `sprint7-${suffix}-receptionist@synthetic.example`,
        password: "$2b$synthetic-not-a-real-password",
        role: UserRole.RECEPTIONIST,
      });
      createdUserIds.push(receptionist._id as Types.ObjectId);
      receptionistObjectId = receptionist._id as Types.ObjectId;
      const admin = await UserModel.create({
        username: `sprint7-${suffix}-admin`,
        email: `sprint7-${suffix}-admin@synthetic.example`,
        password: "$2b$synthetic-not-a-real-password",
        role: UserRole.ADMIN,
      });
      createdUserIds.push(admin._id as Types.ObjectId);

      const activePatient = await PatientModel.create({
        patientId: generatePatientId(),
        firstName: "Synthetic",
        lastName: `Appointment${suffix}`,
        dateOfBirth: new Date("1980-01-01T00:00:00.000Z"),
        gender: "Other",
        phoneNumber: "000-000-0000",
        address: "Synthetic test address",
        status: "Active",
      });
      createdPatientIds.push(activePatient._id as Types.ObjectId);
      const inactivePatient = await PatientModel.create({
        patientId: generatePatientId(),
        firstName: "Synthetic",
        lastName: `Inactive${suffix}`,
        dateOfBirth: new Date("1981-01-01T00:00:00.000Z"),
        gender: "Other",
        phoneNumber: "000-000-0001",
        address: "Synthetic test address",
        status: "Inactive",
      });
      createdPatientIds.push(inactivePatient._id as Types.ObjectId);
      const patients = [activePatient, inactivePatient];

      const receptionistActor: AppointmentActor = {
        userId: String(receptionist._id),
        role: UserRole.RECEPTIONIST,
      };
      const doctorActor: AppointmentActor = {
        userId: String(doctor._id),
        role: UserRole.DOCTOR,
      };
      const otherDoctorActor: AppointmentActor = {
        userId: String(otherDoctor._id),
        role: UserRole.DOCTOR,
      };
      const adminActor: AppointmentActor = {
        userId: String(admin._id),
        role: UserRole.ADMIN,
      };
      const patientId = patients[0].patientId;
      const inactivePatientId = patients[1].patientId;
      const doctorId = String(doctor._id);
      const base = {
        patientId,
        doctorId,
        appointmentDate: "2099-03-20",
        startTime: "09:00",
        durationMinutes: 30,
      };

      async function create(input: Record<string, unknown>) {
        const result = await createAppointment(input, receptionistActor);
        if (result.success) createdAppointmentIds.push(result.appointment.appointmentId);
        return result;
      }

      const original = requireAppointment(await create(base));
      assert.equal(original.status, "Scheduled");
      assert.equal(original.revision, 0);

      const blockedPatientDeletion = await deletePatient(patientId);
      assert.equal(blockedPatientDeletion.success, false);
      if (!blockedPatientDeletion.success) {
        assert.equal(blockedPatientDeletion.reason, "CONFLICT");
      }

      for (const candidate of [
        { ...base },
        { ...base, startTime: "09:15" },
        { ...base, startTime: "09:05", durationMinutes: 10 },
        { ...base, startTime: "09:00", durationMinutes: 10 },
      ]) {
        assertFailure(await create(candidate), "CONFLICT");
      }

      const adjacent = await create({ ...base, startTime: "09:30" });
      const adjacentAppointment = requireAppointment(adjacent);

      const rescheduledToSelf = await rescheduleAppointment(
        original.appointmentId,
        {
          expectedRevision: 0,
          appointmentDate: "2099-03-20",
          startTime: "09:00",
          durationMinutes: 30,
        },
        receptionistActor
      );
      const rescheduledAppointment = requireAppointment(rescheduledToSelf);
      assert.equal(rescheduledAppointment.revision, 1);
      assert.equal(rescheduledAppointment.history.length, 1);
      assert.equal(rescheduledAppointment.history[0].type, "RESCHEDULED");
      assert.equal(rescheduledAppointment.history[0].previous.startAt, original.startAt);
      assert.equal(rescheduledAppointment.history[0].next.startAt, original.startAt);

      assertFailure(
        await rescheduleAppointment(
          original.appointmentId,
          {
            expectedRevision: 1,
            appointmentDate: "2099-03-20",
            startTime: "09:30",
            durationMinutes: 30,
          },
          receptionistActor
        ),
        "CONFLICT"
      );

      const cancelled = await cancelAppointment(
        original.appointmentId,
        { expectedRevision: 1, cancellationReason: "Synthetic cancellation test" },
        receptionistActor
      );
      const cancelledAppointment = requireAppointment(cancelled);
      assert.equal(cancelledAppointment.status, "Cancelled");
      assert.equal(cancelledAppointment.revision, 2);
      assert.equal(cancelledAppointment.history.length, 2);
      assert.equal(
        cancelledAppointment.history[1].cancellationReason,
        "Synthetic cancellation test"
      );
      assert.equal(cancelledAppointment.history[1].next.status, "Cancelled");

      const reused = await create(base);
      const reusedAppointment = requireAppointment(reused);

      const completed = await updateAppointmentStatus(
        reusedAppointment.appointmentId,
        { expectedRevision: 0, status: "Completed" },
        doctorActor
      );
      const completedAppointment = requireAppointment(completed);
      assert.equal(completedAppointment.status, "Completed");
      assert.equal(completedAppointment.revision, 1);
      assertFailure(
        await create({ ...base, startTime: "09:00", durationMinutes: 15 }),
        "CONFLICT"
      );
      assertFailure(
        await updateAppointmentStatus(
          reusedAppointment.appointmentId,
          { expectedRevision: 1, status: "No-show" },
          doctorActor
        ),
        "CONFLICT"
      );
      assertFailure(
        await rescheduleAppointment(
          cancelledAppointment.appointmentId,
          {
            expectedRevision: 2,
            appointmentDate: "2099-03-21",
            startTime: "09:00",
            durationMinutes: 30,
          },
          receptionistActor
        ),
        "CONFLICT"
      );

      const noShow = await updateAppointmentStatus(
        adjacentAppointment.appointmentId,
        { expectedRevision: 0, status: "No-show" },
        doctorActor
      );
      const noShowAppointment = requireAppointment(noShow);
      assert.equal(noShowAppointment.status, "No-show");
      assertFailure(
        await updateAppointmentStatus(
          adjacentAppointment.appointmentId,
          { expectedRevision: 1, status: "Completed" },
          doctorActor
        ),
        "CONFLICT"
      );
      assertFailure(
        await create({
          ...base,
          startTime: "09:30",
          durationMinutes: 30,
        }),
        "CONFLICT"
      );
      assertFailure(
        await updateAppointmentStatus(
          cancelledAppointment.appointmentId,
          { expectedRevision: 2, status: "Completed" },
          doctorActor
        ),
        "CONFLICT"
      );

      assertFailure(
        await updateAppointmentStatus(
          adjacentAppointment.appointmentId,
          { expectedRevision: 1, status: "Completed" },
          otherDoctorActor
        ),
        "FORBIDDEN"
      );
      assertFailure(
        await cancelAppointment(
          adjacentAppointment.appointmentId,
          { expectedRevision: 1, cancellationReason: "Not permitted" },
          adminActor
        ),
        "FORBIDDEN"
      );

      assertFailure(
        await create({
          ...base,
          patientId: inactivePatientId,
          startTime: "10:00",
        }),
        "CONFLICT"
      );
      assertFailure(
        await create({ ...base, patientId: "PAT-ZZZ999", startTime: "10:00" }),
        "NOT_FOUND"
      );
      assertFailure(
        await create({
          ...base,
          doctorId: String(admin._id),
          startTime: "10:00",
        }),
        "VALIDATION"
      );

      const otherDoctorList = await getAppointments(
        otherDoctorActor,
        { date: "2099-03-20" }
      );
      assert.equal(otherDoctorList.success, true);
      if (otherDoctorList.success) assert.equal(otherDoctorList.appointments.length, 0);

      const receptionistList = await getAppointments(
        receptionistActor,
        { date: "2099-03-20" }
      );
      const ownerDoctorList = await getAppointments(doctorActor, {
        date: "2099-03-20",
      });
      const adminList = await getAppointments(adminActor, { date: "2099-03-20" });
      assert.equal(receptionistList.success, true);
      assert.equal(ownerDoctorList.success, true);
      assert.equal(adminList.success, true);
      if (receptionistList.success && ownerDoctorList.success && adminList.success) {
        assert.equal(receptionistList.appointments.length, adminList.appointments.length);
        assert.equal(
          ownerDoctorList.appointments.some(
            (appointment) => appointment.appointmentId === adjacentAppointment.appointmentId
          ),
          true
        );
        const serialized = JSON.stringify(receptionistList.appointments[0]);
        assert.equal(serialized.includes(String(doctor._id)), false);
        assert.equal(serialized.includes(String(patients[0]._id)), false);
      }

      const doctorOptions = await getAssignableDoctors(receptionistActor);
      assert.equal(doctorOptions.success, true);
      if (doctorOptions.success) {
        assert.equal(doctorOptions.doctors.some((option) => option.id === doctorId), true);
        assert.equal(
          doctorOptions.doctors.some((option) => option.id === String(admin._id)),
          false
        );
      }

      const concurrentStart = new Date("2099-03-20T11:00:00.000Z");
      const concurrentInput = {
        ...base,
        startTime: "11:00",
        durationMinutes: 30,
      };
      const [firstConcurrent, secondConcurrent] = await concurrentlyAtDoctorFence(
        () => createAppointment(concurrentInput, receptionistActor),
        () => createAppointment(concurrentInput, receptionistActor)
      );
      for (const result of [firstConcurrent, secondConcurrent]) {
        assert.notEqual(
          result.success ? "SUCCESS" : result.reason,
          "SERVER_ERROR",
          "Unexpected SERVER_ERROR in the concurrent transaction test."
        );
        if (result.success) createdAppointmentIds.push(result.appointment.appointmentId);
      }
      assert.equal(
        [firstConcurrent, secondConcurrent].filter((result) => result.success).length,
        1,
        "Exactly one concurrent overlapping appointment must be created."
      );
      assertFailure(
        [firstConcurrent, secondConcurrent].find((result) => !result.success)!,
        "CONFLICT"
      );

      const concurrentSlot = await AppointmentModel.find({
        doctor: doctor._id,
        status: { $in: APPOINTMENT_SLOT_BLOCKING_STATUSES },
        startsAt: { $lt: new Date(concurrentStart.getTime() + 30 * 60_000) },
        endsAt: { $gt: concurrentStart },
      })
        .lean()
        .exec();
      assert.equal(concurrentSlot.length, 1);

      const remainingBlocking = await AppointmentModel.find({
        doctor: doctor._id,
        status: { $in: APPOINTMENT_SLOT_BLOCKING_STATUSES },
      })
        .sort({ startsAt: 1 })
        .lean<Array<{ startsAt: Date; endsAt: Date }>>()
        .exec();
      for (let index = 1; index < remainingBlocking.length; index += 1) {
        assert.ok(
          remainingBlocking[index - 1].endsAt <= remainingBlocking[index].startsAt,
          "Final database state must not contain overlapping appointments."
        );
      }
    } finally {
      try {
        const cleanupTasks: Promise<unknown>[] = [];
        if (createdAppointmentIds.length > 0) {
          cleanupTasks.push(
            AppointmentModel.deleteMany({
              appointmentId: { $in: createdAppointmentIds },
            }).exec()
          );
        }
        if (receptionistObjectId) {
          cleanupTasks.push(
            AppointmentModel.deleteMany({ createdBy: receptionistObjectId }).exec()
          );
        }
        if (createdPatientIds.length > 0) {
          cleanupTasks.push(
            PatientModel.deleteMany({ _id: { $in: createdPatientIds } }).exec()
          );
        }
        if (createdUserIds.length > 0) {
          cleanupTasks.push(
            UserModel.deleteMany({ _id: { $in: createdUserIds } }).exec()
          );
        }
        const cleanupResults = await Promise.allSettled(cleanupTasks);
        if (cleanupResults.some((result) => result.status === "rejected")) {
          throw new Error("One or more Sprint 7 fixture cleanup operations failed.");
        }
      } finally {
        await mongoose.disconnect();
        if (originalMongoUri === undefined) delete process.env.MONGODB_URI;
        else process.env.MONGODB_URI = originalMongoUri;
      }
    }
  }
);
