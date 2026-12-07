import assert from "node:assert/strict";
import test from "node:test";
import mongoose, { Types } from "mongoose";
import PatientModel from "../models/Patient";
import { UserRole } from "../types";
import type { ClinicalEncounterActor } from "../lib/clinicalEncounterAuthorization";

const TEST_URI = process.env.MONGODB_TEST_URI;
const DEVELOPMENT_URI = process.env.MONGODB_URI;

function uniqueSuffix(): string {
  return `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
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

function isWriteFenceUpdate(update: unknown): boolean {
  if (typeof update !== "object" || update === null || !("$inc" in update)) {
    return false;
  }
  const increment = update.$inc;
  return (
    typeof increment === "object" &&
    increment !== null &&
    "clinicalEncounterWriteVersion" in increment
  );
}

async function concurrentlyAtWriteFence<T, U>(
  firstOperation: () => Promise<T>,
  secondOperation: () => Promise<U>
): Promise<[T, U]> {
  let arrivals = 0;
  let releaseBarrier!: () => void;
  const barrier = new Promise<void>((resolve) => {
    releaseBarrier = resolve;
  });
  const originalFindOneAndUpdate = PatientModel.findOneAndUpdate;
  const boundFindOneAndUpdate = originalFindOneAndUpdate.bind(PatientModel);

  PatientModel.findOneAndUpdate = ((
    ...args: Parameters<typeof PatientModel.findOneAndUpdate>
  ) => {
    const query = boundFindOneAndUpdate(...args);
    if (!isWriteFenceUpdate(args[1])) return query;

    const execute = query.exec.bind(query);
    query.exec = (async (...execArgs: Parameters<typeof query.exec>) => {
      arrivals += 1;
      if (arrivals === 2) releaseBarrier();
      if (arrivals <= 2) await barrier;
      return execute(...execArgs);
    }) as typeof query.exec;
    return query;
  }) as typeof PatientModel.findOneAndUpdate;

  try {
    const results = await Promise.all([firstOperation(), secondOperation()]);
    assert.ok(arrivals >= 2, "Both transactions must reach the shared Patient write fence.");
    return results;
  } finally {
    releaseBarrier();
    PatientModel.findOneAndUpdate = originalFindOneAndUpdate;
  }
}

test(
  "production Patient and Clinical Encounter services preserve transaction integrity",
  { skip: TEST_URI ? false : "MONGODB_TEST_URI is not configured." },
  async () => {
    assert.ok(TEST_URI, "MONGODB_TEST_URI is required; development URI fallback is disabled.");
    assert.ok(DEVELOPMENT_URI, "MONGODB_URI is required to verify test database separation.");
    assert.notEqual(
      databaseName(TEST_URI),
      databaseName(DEVELOPMENT_URI),
      "MONGODB_TEST_URI must target a database separate from MONGODB_URI."
    );

    process.env.MONGODB_URI = TEST_URI;

    const [
      { connectToDatabase },
      { createClinicalEncounter },
      { deletePatient },
      { default: UserModel },
      { default: ClinicalEncounterModel },
      { generatePatientId },
    ] = await Promise.all([
      import("../lib/mongodb"),
      import("../services/clinicalEncounterService"),
      import("../services/patientService"),
      import("../models/User"),
      import("../models/ClinicalEncounter"),
      import("../utils/generatePatientId"),
    ]);

    const suffix = uniqueSuffix();
    const syntheticEmail = `sprint6-${suffix}@synthetic.example`;
    const patientIds = [
      generatePatientId(),
      generatePatientId(),
      generatePatientId(),
    ];
    const patientObjectIds: Types.ObjectId[] = [];
    let doctorObjectId: Types.ObjectId | null = null;

    try {
      await connectToDatabase();
      const hello = await mongoose.connection.db?.admin().command({ hello: 1 });
      assert.equal(hello?.isWritablePrimary, true);
      assert.equal(
        typeof hello?.setName === "string",
        true,
        "MONGODB_TEST_URI must target a MongoDB replica set."
      );

      const transactionSession = await mongoose.startSession();
      try {
        await transactionSession.withTransaction(async () => {
          await PatientModel.countDocuments({ patientId: "__sprint6_probe__" })
            .session(transactionSession)
            .exec();
        });
      } finally {
        await transactionSession.endSession();
      }

      const doctor = await UserModel.create({
        username: `sprint6-${suffix}-doctor`,
        email: syntheticEmail,
        password: "$2b$synthetic-not-a-real-password",
        role: UserRole.DOCTOR,
      });
      doctorObjectId = doctor._id as Types.ObjectId;
      const actor: ClinicalEncounterActor = {
        userId: String(doctorObjectId),
        role: UserRole.DOCTOR,
      };

      const patients = await PatientModel.create(
        patientIds.map((patientId, index) => ({
          patientId,
          firstName: "Synthetic",
          lastName: `Encounter${index + 1}`,
          dateOfBirth: new Date(`199${index}-01-01T00:00:00.000Z`),
          gender: "Other",
          phoneNumber: `+234800000000${index}`,
          address: "Synthetic integration test address",
        }))
      );
      patientObjectIds.push(
        ...patients.map((patient) => patient._id as Types.ObjectId)
      );

      const created = await createClinicalEncounter(
        { patientId: patientIds[0], encounterDate: "2026-12-07" },
        actor
      );
      if (!created.success) {
        assert.fail(`Encounter creation failed: ${created.reason}`);
      }

      const createdRecord = await ClinicalEncounterModel.findOne({
        encounterId: created.encounter.encounterId,
      }).lean<{ patient: Types.ObjectId }>();
      assert.ok(createdRecord);
      assert.equal(String(createdRecord.patient), String(patientObjectIds[0]));

      const blockedDeletion = await deletePatient(patientIds[0]);
      assert.equal(blockedDeletion.success, false);
      if (!blockedDeletion.success) {
        assert.equal(blockedDeletion.reason, "CONFLICT");
      }
      assert.ok(await PatientModel.exists({ _id: patientObjectIds[0] }));

      const successfulDeletion = await deletePatient(patientIds[1]);
      assert.equal(successfulDeletion.success, true);
      assert.equal(await PatientModel.exists({ _id: patientObjectIds[1] }), null);

      const deletedPatientCreation = await createClinicalEncounter(
        { patientId: patientIds[1], encounterDate: "2026-12-07" },
        actor
      );
      assert.equal(deletedPatientCreation.success, false);
      if (!deletedPatientCreation.success) {
        assert.equal(deletedPatientCreation.reason, "NOT_FOUND");
      }
      assert.equal(
        await ClinicalEncounterModel.exists({ patient: patientObjectIds[1] }),
        null
      );

      const [creationResult, deletionResult] = await concurrentlyAtWriteFence(
        () =>
          createClinicalEncounter(
            { patientId: patientIds[2], encounterDate: "2026-12-07" },
            actor
          ),
        () => deletePatient(patientIds[2])
      );

      if (creationResult.success) {
        assert.equal(deletionResult.success, false);
        if (!deletionResult.success) {
          assert.equal(deletionResult.reason, "CONFLICT");
        }
      } else {
        assert.equal(creationResult.reason, "NOT_FOUND");
        assert.equal(deletionResult.success, true);
      }

      const remainingPatient = await PatientModel.findById(patientObjectIds[2]).lean();
      const concurrentEncounter = await ClinicalEncounterModel.findOne({
        patient: patientObjectIds[2],
      }).lean();
      assert.equal(
        Boolean(remainingPatient),
        Boolean(concurrentEncounter),
        "Final patient and encounter state must not contain an orphan reference."
      );
      if (concurrentEncounter) {
        assert.ok(
          await PatientModel.exists({ _id: concurrentEncounter.patient }),
          "A committed encounter must reference an existing Patient."
        );
      }
    } finally {
      try {
        if (doctorObjectId) {
          await ClinicalEncounterModel.deleteMany({
            attendingDoctor: doctorObjectId,
            patient: { $in: patientObjectIds },
          });
        }
        await PatientModel.deleteMany({ _id: { $in: patientObjectIds } });
        await UserModel.deleteMany({ email: syntheticEmail });
      } finally {
        await mongoose.disconnect();
      }
    }
  }
);
