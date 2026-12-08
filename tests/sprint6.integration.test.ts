import assert from "node:assert/strict";
import test from "node:test";
import mongoose, { Types } from "mongoose";
import ClinicalEncounterModel from "../models/ClinicalEncounter";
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

function targetsEncounterFilter(filter: unknown, encounterId: string): boolean {
  return (
    typeof filter === "object" &&
    filter !== null &&
    "encounterId" in filter &&
    filter.encounterId === encounterId
  );
}

async function concurrentlyAtEncounterCas<T, U>(
  encounterId: string,
  firstOperation: () => Promise<T>,
  secondOperation: () => Promise<U>
): Promise<[T, U]> {
  let arrivals = 0;
  let releaseBarrier!: () => void;
  const barrier = new Promise<void>((resolve) => {
    releaseBarrier = resolve;
  });
  const originalFindOneAndUpdate = ClinicalEncounterModel.findOneAndUpdate;
  const boundFindOneAndUpdate = originalFindOneAndUpdate.bind(
    ClinicalEncounterModel
  );

  ClinicalEncounterModel.findOneAndUpdate = ((
    ...args: Parameters<typeof ClinicalEncounterModel.findOneAndUpdate>
  ) => {
    const query = boundFindOneAndUpdate(...args);
    if (!targetsEncounterFilter(args[0], encounterId)) return query;

    const execute = query.exec.bind(query);
    query.exec = (async (...execArgs: Parameters<typeof query.exec>) => {
      arrivals += 1;
      if (arrivals === 2) releaseBarrier();
      if (arrivals <= 2) await barrier;
      return execute(...execArgs);
    }) as typeof query.exec;
    return query;
  }) as typeof ClinicalEncounterModel.findOneAndUpdate;

  try {
    const results = await Promise.all([firstOperation(), secondOperation()]);
    assert.equal(arrivals, 2, "Both service operations must reach the aggregate CAS.");
    return results;
  } finally {
    releaseBarrier();
    ClinicalEncounterModel.findOneAndUpdate = originalFindOneAndUpdate;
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
      { createClinicalEncounter, updateClinicalEncounter },
      {
        addConsultationNote,
        addDiagnosis,
        addTreatmentPlan,
        appendClinicalAmendment,
        getClinicalRecord,
        updateConsultationNote,
      },
      { deletePatient },
      { default: UserModel },
      { default: ClinicalEncounterModel },
      { generatePatientId },
    ] = await Promise.all([
      import("../lib/mongodb"),
      import("../services/clinicalEncounterService"),
      import("../services/clinicalRecordService"),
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

      const initialClinicalRecord = await getClinicalRecord(
        created.encounter.encounterId,
        actor
      );
      if (!initialClinicalRecord.success) {
        assert.fail(`Clinical record read failed: ${initialClinicalRecord.reason}`);
      }
      assert.equal(initialClinicalRecord.record.revision, 0);

      const diagnosis = await addDiagnosis(
        created.encounter.encounterId,
        {
          expectedRevision: initialClinicalRecord.record.revision,
          description: "Synthetic integration diagnosis",
          isPrimary: true,
        },
        actor
      );
      if (!diagnosis.success) assert.fail(`Diagnosis write failed: ${diagnosis.reason}`);
      assert.equal(
        diagnosis.record.revision,
        initialClinicalRecord.record.revision + 1
      );
      assert.equal(diagnosis.record.diagnoses[0].isPrimary, true);

      const nonPrimaryDiagnosis = await addDiagnosis(
        created.encounter.encounterId,
        {
          expectedRevision: diagnosis.record.revision,
          description: "Synthetic non-primary integration diagnosis",
          isPrimary: false,
        },
        actor
      );
      if (!nonPrimaryDiagnosis.success) {
        assert.fail(`Non-primary diagnosis write failed: ${nonPrimaryDiagnosis.reason}`);
      }
      assert.equal(
        nonPrimaryDiagnosis.record.revision,
        diagnosis.record.revision + 1
      );
      assert.equal(nonPrimaryDiagnosis.record.diagnoses[0].isPrimary, true);

      const beforeStaleDiagnosisWrite = await getClinicalRecord(
        created.encounter.encounterId,
        actor
      );
      if (!beforeStaleDiagnosisWrite.success) {
        assert.fail(`Pre-conflict clinical read failed: ${beforeStaleDiagnosisWrite.reason}`);
      }
      const staleDiagnosis = await addDiagnosis(
        created.encounter.encounterId,
        {
          expectedRevision: diagnosis.record.revision,
          description: "Synthetic stale integration diagnosis",
          isPrimary: true,
        },
        actor
      );
      assert.equal(staleDiagnosis.success, false);
      if (!staleDiagnosis.success) assert.equal(staleDiagnosis.reason, "CONFLICT");
      const afterStaleDiagnosisWrite = await getClinicalRecord(
        created.encounter.encounterId,
        actor
      );
      if (!afterStaleDiagnosisWrite.success) {
        assert.fail(`Post-conflict clinical read failed: ${afterStaleDiagnosisWrite.reason}`);
      }
      assert.deepEqual(
        afterStaleDiagnosisWrite.record,
        beforeStaleDiagnosisWrite.record,
        "A stale diagnosis write must not change any stored record data."
      );

      const replacementPrimaryDiagnosis = await addDiagnosis(
        created.encounter.encounterId,
        {
          expectedRevision: nonPrimaryDiagnosis.record.revision,
          description: "$synthetic replacement primary diagnosis",
          isPrimary: true,
        },
        actor
      );
      if (!replacementPrimaryDiagnosis.success) {
        assert.fail(
          `Replacement primary diagnosis write failed: ${replacementPrimaryDiagnosis.reason}`
        );
      }
      assert.equal(
        replacementPrimaryDiagnosis.record.revision,
        nonPrimaryDiagnosis.record.revision + 1
      );
      assert.deepEqual(replacementPrimaryDiagnosis.record.diagnoses[0], {
        ...diagnosis.record.diagnoses[0],
        isPrimary: false,
      });
      assert.equal(replacementPrimaryDiagnosis.record.diagnoses[1].isPrimary, false);
      assert.equal(replacementPrimaryDiagnosis.record.diagnoses[2].isPrimary, true);
      assert.equal(
        replacementPrimaryDiagnosis.record.diagnoses[2].description,
        "$synthetic replacement primary diagnosis"
      );
      assert.equal(
        replacementPrimaryDiagnosis.record.diagnoses.filter((entry) => entry.isPrimary)
          .length,
        1
      );

      const note = await addConsultationNote(
        created.encounter.encounterId,
        {
          expectedRevision: replacementPrimaryDiagnosis.record.revision,
          noteType: "Initial",
          assessment: "Synthetic integration assessment",
        },
        actor
      );
      if (!note.success) assert.fail(`Note write failed: ${note.reason}`);

      const plan = await addTreatmentPlan(
        created.encounter.encounterId,
        {
          expectedRevision: note.record.revision,
          title: "Synthetic integration plan",
          details: "Synthetic plan details",
        },
        actor
      );
      if (!plan.success) assert.fail(`Plan write failed: ${plan.reason}`);

      const started = await updateClinicalEncounter(
        created.encounter.encounterId,
        { expectedRevision: plan.record.revision, status: "In Progress" },
        actor
      );
      if (!started.success) assert.fail(`Encounter start failed: ${started.reason}`);

      const editedNote = await updateConsultationNote(
        created.encounter.encounterId,
        note.record.consultationNotes[0].noteId,
        {
          expectedRevision: started.encounter.revision,
          assessment: "Updated synthetic integration assessment",
        },
        actor
      );
      if (!editedNote.success) assert.fail(`Note update failed: ${editedNote.reason}`);

      const completed = await updateClinicalEncounter(
        created.encounter.encounterId,
        { expectedRevision: editedNote.record.revision, status: "Completed" },
        actor
      );
      if (!completed.success) assert.fail(`Encounter completion failed: ${completed.reason}`);

      const firstAmendment = await appendClinicalAmendment(
        created.encounter.encounterId,
        {
          expectedRevision: completed.encounter.revision,
          targetType: "Diagnosis",
          targetId: diagnosis.record.diagnoses[0].diagnosisId,
          reason: "Synthetic integration correction",
          correctedContent: {
            description: "Corrected synthetic integration diagnosis",
          },
        },
        actor
      );
      if (!firstAmendment.success) {
        assert.fail(`Amendment failed: ${firstAmendment.reason}`);
      }
      assert.equal(firstAmendment.record.diagnoses[0].description, "Synthetic integration diagnosis");
      assert.equal(firstAmendment.record.amendments.length, 1);

      const [amendmentOne, amendmentTwo] = await concurrentlyAtEncounterCas(
        created.encounter.encounterId,
        () =>
          appendClinicalAmendment(
            created.encounter.encounterId,
            {
              expectedRevision: firstAmendment.record.revision,
              targetType: "Diagnosis",
              targetId: diagnosis.record.diagnoses[0].diagnosisId,
              reason: "First concurrent synthetic amendment",
              correctedContent: { description: "Synthetic correction A" },
            },
            actor
          ),
        () =>
          appendClinicalAmendment(
            created.encounter.encounterId,
            {
              expectedRevision: firstAmendment.record.revision,
              targetType: "Diagnosis",
              targetId: diagnosis.record.diagnoses[0].diagnosisId,
              reason: "Second concurrent synthetic amendment",
              correctedContent: { description: "Synthetic correction B" },
            },
            actor
          )
      );
      const amendmentResults = [amendmentOne, amendmentTwo];
      assert.equal(amendmentResults.filter((result) => result.success).length, 1);
      assert.equal(amendmentResults.filter((result) => !result.success).length, 1);
      const amendmentConflict = amendmentResults.find((result) => !result.success);
      if (amendmentConflict && !amendmentConflict.success) {
        assert.equal(amendmentConflict.reason, "CONFLICT");
      }
      const afterAmendmentRace = await getClinicalRecord(
        created.encounter.encounterId,
        actor
      );
      if (!afterAmendmentRace.success) {
        assert.fail(`Post-amendment read failed: ${afterAmendmentRace.reason}`);
      }
      assert.equal(afterAmendmentRace.record.revision, firstAmendment.record.revision + 1);
      assert.equal(afterAmendmentRace.record.amendments.length, 2);

      const raceEncounter = await createClinicalEncounter(
        { patientId: patientIds[0], encounterDate: "2026-12-07" },
        actor
      );
      if (!raceEncounter.success) assert.fail(`Race encounter failed: ${raceEncounter.reason}`);
      const raceStarted = await updateClinicalEncounter(
        raceEncounter.encounter.encounterId,
        { expectedRevision: raceEncounter.encounter.revision, status: "In Progress" },
        actor
      );
      if (!raceStarted.success) assert.fail(`Race encounter start failed: ${raceStarted.reason}`);

      const raceNote = await addConsultationNote(
        raceEncounter.encounter.encounterId,
        {
          expectedRevision: raceStarted.encounter.revision,
          noteType: "Initial",
          assessment: "Synthetic race assessment",
        },
        actor
      );
      if (!raceNote.success) assert.fail(`Race note failed: ${raceNote.reason}`);

      const [noteRaceResult, completionRaceResult] = await concurrentlyAtEncounterCas(
        raceEncounter.encounter.encounterId,
        () =>
          updateConsultationNote(
            raceEncounter.encounter.encounterId,
            raceNote.record.consultationNotes[0].noteId,
            {
              expectedRevision: raceNote.record.revision,
              assessment: "Concurrent synthetic note update",
            },
            actor
          ),
        () =>
          updateClinicalEncounter(
            raceEncounter.encounter.encounterId,
            {
              expectedRevision: raceNote.record.revision,
              status: "Completed",
            },
            actor
          )
      );
      const raceResults = [noteRaceResult, completionRaceResult];
      assert.equal(raceResults.filter((result) => result.success).length, 1);
      assert.equal(raceResults.filter((result) => !result.success).length, 1);
      const losingRaceResult = raceResults.find((result) => !result.success);
      if (losingRaceResult && !losingRaceResult.success) {
        assert.equal(losingRaceResult.reason, "CONFLICT");
      }

      let raceFinal = await getClinicalRecord(
        raceEncounter.encounter.encounterId,
        actor
      );
      if (!raceFinal.success) assert.fail(`Race read failed: ${raceFinal.reason}`);
      if (raceFinal.record.status === "In Progress") {
        const retriedCompletion = await updateClinicalEncounter(
          raceEncounter.encounter.encounterId,
          {
            expectedRevision: raceFinal.record.revision,
            status: "Completed",
          },
          actor
        );
        if (!retriedCompletion.success) {
          assert.fail(`Retried completion failed: ${retriedCompletion.reason}`);
        }
        raceFinal = await getClinicalRecord(
          raceEncounter.encounter.encounterId,
          actor
        );
        if (!raceFinal.success) assert.fail(`Final race read failed: ${raceFinal.reason}`);
      }
      assert.equal(raceFinal.record.status, "Completed");
      const forbiddenPostCompletionWrite = await updateConsultationNote(
        raceEncounter.encounter.encounterId,
        raceFinal.record.consultationNotes[0].noteId,
        {
          expectedRevision: raceFinal.record.revision,
          assessment: "Must not commit after completion",
        },
        actor
      );
      assert.equal(forbiddenPostCompletionWrite.success, false);
      if (!forbiddenPostCompletionWrite.success) {
        assert.equal(forbiddenPostCompletionWrite.reason, "CONFLICT");
      }

      const cancelEncounter = await createClinicalEncounter(
        { patientId: patientIds[0], encounterDate: "2026-12-07" },
        actor
      );
      if (!cancelEncounter.success) assert.fail(`Cancel encounter failed: ${cancelEncounter.reason}`);
      const cancelStarted = await updateClinicalEncounter(
        cancelEncounter.encounter.encounterId,
        { expectedRevision: cancelEncounter.encounter.revision, status: "In Progress" },
        actor
      );
      if (!cancelStarted.success) assert.fail(`Cancel encounter start failed: ${cancelStarted.reason}`);

      const [cancelNoteResult, cancellationResult] = await concurrentlyAtEncounterCas(
        cancelEncounter.encounter.encounterId,
        () =>
          addConsultationNote(
            cancelEncounter.encounter.encounterId,
            {
              expectedRevision: cancelStarted.encounter.revision,
              noteType: "Progress",
              assessment: "Synthetic cancellation race note",
            },
            actor
          ),
        () =>
          updateClinicalEncounter(
            cancelEncounter.encounter.encounterId,
            {
              expectedRevision: cancelStarted.encounter.revision,
              status: "Cancelled",
            },
            actor
          )
      );
      const cancelResults = [cancelNoteResult, cancellationResult];
      assert.equal(cancelResults.filter((result) => result.success).length, 1);
      assert.equal(cancelResults.filter((result) => !result.success).length, 1);
      const cancelConflict = cancelResults.find((result) => !result.success);
      if (cancelConflict && !cancelConflict.success) {
        assert.equal(cancelConflict.reason, "CONFLICT");
      }
      const cancelState = await ClinicalEncounterModel.findOne({
        encounterId: cancelEncounter.encounter.encounterId,
      }).lean<{ status: string; revision: number; consultationNotes: unknown[] }>();
      assert.ok(cancelState);
      if (cancelState.status === "In Progress") {
        const retriedCancellation = await updateClinicalEncounter(
          cancelEncounter.encounter.encounterId,
          {
            expectedRevision: cancelState.revision,
            status: "Cancelled",
          },
          actor
        );
        if (!retriedCancellation.success) {
          assert.fail(`Retried cancellation failed: ${retriedCancellation.reason}`);
        }
      }
      const finalCancelled = await ClinicalEncounterModel.findOne({
        encounterId: cancelEncounter.encounter.encounterId,
      }).lean<{ status: string; revision: number; consultationNotes: unknown[] }>();
      assert.equal(finalCancelled?.status, "Cancelled");
      assert.equal(finalCancelled?.consultationNotes.length, cancelNoteResult.success ? 1 : 0);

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
    } catch (error) {
      console.error("[sprint6.integration.test]", error);
      throw error;
    } finally {
      try {
        if (doctorObjectId) {
          if (mongoose.connection.readyState !== 1) {
            await mongoose.connect(TEST_URI, { bufferCommands: false });
          }
          await ClinicalEncounterModel.deleteMany({
            attendingDoctor: doctorObjectId,
            patient: { $in: patientObjectIds },
          });
          await PatientModel.deleteMany({ _id: { $in: patientObjectIds } });
          await UserModel.deleteMany({ email: syntheticEmail });
        }
      } catch (cleanupError) {
        console.error("[sprint6.integration.cleanup]", cleanupError);
      } finally {
        await mongoose.disconnect();
      }
    }
  }
);
