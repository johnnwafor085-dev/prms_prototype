import assert from "node:assert/strict";
import test from "node:test";
import type { Mongoose } from "mongoose";
import {
  DemoWriterCoordinationError,
  runWithDemoWriterPermit,
} from "../lib/demoWriterPermit";
import { assertDemoWriterContextActive } from "../lib/demoWriterContext";
import type { RateLimitDatabase } from "../lib/mongoRateLimitStore";

test("renewal failure aborts before mutation completion and cannot race with commit", async () => {
  const previousDemoMode = process.env.DEMO_MODE;
  const previousMongoUri = process.env.MONGODB_URI;
  const previousCache = global.mongooseCache;
  const previousSetInterval = global.setInterval;
  const permits = new Map<string, Date>();
  const gate = { _id: "demo-write-gate", fenceSequence: 0 };
  let transactionAborted = false;
  let transactionCommitted = false;
  let attemptedWriteAfterLoss = false;
  let commitPhaseEnabled = false;
  let commitStarted = false;
  assert.equal(
    Reflect.set(
      global,
      "setInterval",
      (callback: () => void) =>
        previousSetInterval(() => {
          if (!commitPhaseEnabled || commitStarted) callback();
        }, 1)
    ),
    true
  );
  const createSession = (trackMutation: boolean) => {
    let active = false;
    return {
      inTransaction: () => active,
      async withTransaction<Result>(operation: () => Promise<Result>) {
        active = true;
        try {
          const result = await operation();
          if (trackMutation) {
            if (commitPhaseEnabled) {
              commitStarted = true;
              await new Promise((resolve) => setTimeout(resolve, 30));
            }
            transactionCommitted = true;
          }
          return result;
        } catch (error) {
          if (trackMutation) transactionAborted = true;
          throw error;
        } finally {
          active = false;
        }
      },
      async abortTransaction() {
        if (trackMutation) transactionAborted = true;
        active = false;
      },
      async endSession() {
        active = false;
      },
    };
  };
  const coordinationCollection = {
    async updateOne() {
      return { modifiedCount: 1 };
    },
    async findOneAndUpdate() {
      gate.fenceSequence += 1;
      return gate;
    },
  };
  const writerPermitCollection = {
    async findOneAndUpdate(
      filter: Record<string, unknown>,
      _pipeline: unknown,
      options?: { upsert?: boolean }
    ) {
      const token = String(filter._id);
      if (!options?.upsert) throw new Error("synthetic renewal failure");
      const permit = { _id: token, expiresAt: new Date(Date.now() + 60_000) };
      permits.set(token, permit.expiresAt);
      return permit;
    },
    async findOne(filter: Record<string, unknown>) {
      const token = String(filter._id);
      const expiresAt = permits.get(token);
      return expiresAt && expiresAt.getTime() > Date.now()
        ? { _id: token, expiresAt }
        : null;
    },
    async deleteOne(filter: Record<string, unknown>) {
      const deleted = permits.delete(String(filter._id));
      return { deletedCount: Number(deleted) };
    },
  };
  const database = {
    client: { startSession: () => createSession(false) },
    collection(name: string) {
      if (name === "prms_demo_write_coordination") return coordinationCollection;
      assert.equal(name, "prms_demo_writer_permits");
      return writerPermitCollection;
    },
  } as unknown as RateLimitDatabase;

  process.env.DEMO_MODE = "true";
  process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/prms_demo";
  global.mongooseCache = {
    conn: {
      connection: {
        name: "prms_demo",
        db: database,
        startSession: () => createSession(true),
      },
    } as unknown as Mongoose,
    promise: null,
  };

  try {
    await assert.rejects(
      runWithDemoWriterPermit(async () => {
        await new Promise((resolve) => setTimeout(resolve, 20));
        assertDemoWriterContextActive();
        attemptedWriteAfterLoss = true;
      }, database),
      DemoWriterCoordinationError
    );
    assert.equal(transactionAborted, true);
    assert.equal(transactionCommitted, false);
    assert.equal(attemptedWriteAfterLoss, false);
    assert.equal(permits.size, 0);

    transactionAborted = false;
    transactionCommitted = false;
    commitPhaseEnabled = true;
    const result = await runWithDemoWriterPermit(
      async () => "mutation-result",
      database
    );
    assert.equal(result, "mutation-result");
    assert.equal(transactionCommitted, true);
    assert.equal(transactionAborted, false);
    assert.equal(permits.size, 0);
  } finally {
    assert.equal(Reflect.set(global, "setInterval", previousSetInterval), true);
    global.mongooseCache = previousCache;
    if (previousDemoMode === undefined) delete process.env.DEMO_MODE;
    else process.env.DEMO_MODE = previousDemoMode;
    if (previousMongoUri === undefined) delete process.env.MONGODB_URI;
    else process.env.MONGODB_URI = previousMongoUri;
  }
});
