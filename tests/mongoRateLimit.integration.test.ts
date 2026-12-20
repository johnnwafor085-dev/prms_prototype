import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import type { Document } from "mongodb";
import { NextRequest } from "next/server";
import {
  MongoRateLimitStore,
  RateLimitInternalError,
  RateLimitStorageUnavailableError,
  type RateLimitDatabase,
} from "../lib/mongoRateLimitStore";
import {
  runInDemoWriterContext,
  type DemoWriterContext,
} from "../lib/demoWriterContext";
import {
  DemoWriterDrainTimeoutError,
  waitForDemoWritersToDrain,
} from "../lib/rateLimit";
import { mongoDatabaseName } from "../lib/demoMode";
import { createProxy } from "../proxy";
import "../models/demoWriterGuard";

const TEST_DATABASE_NAME = "prms_transaction_test";
const INTEGRATION_APPROVED =
  process.env.MONGODB_DEMO_TEST_APPROVED === "true";
const TEST_URI = process.env.MONGODB_DEMO_TEST_URI;

interface IntegrationRateLimitDocument extends Document {
  _id: string;
  ownerToken?: string;
}

interface IntegrationCoordinationDocument extends Document {
  _id: string;
  ownerToken?: string;
  expiresAt?: Date;
  fenceSequence?: number;
}

test("MongoDB rate-limit, writer admission, and reset-drain integration", {
  skip: !INTEGRATION_APPROVED || !TEST_URI,
}, async () => {
  if (!TEST_URI) throw new Error("A dedicated MongoDB test URI is required.");
  assert.equal(mongoDatabaseName(TEST_URI), TEST_DATABASE_NAME);
  if (!process.env.MONGODB_URI) {
    throw new Error("MONGODB_URI must be set so the integration target can be isolated.");
  }
  assert.notEqual(mongoDatabaseName(process.env.MONGODB_URI), TEST_DATABASE_NAME);
  assert.notEqual(TEST_URI, process.env.MONGODB_URI);

  const connection = mongoose.createConnection();
  const ownedLockTokens: string[] = [];
  const rateLimitIds: string[] = [];
  const writerTokens: string[] = [];
  const probeIds: string[] = [];

  try {
    await connection.openUri(TEST_URI, { bufferCommands: false });
    assert.equal(connection.name, TEST_DATABASE_NAME);
    const database = connection.db;
    assert.ok(database);
    const buildInfo = await database.admin().command({ buildInfo: 1 });
    const version = String(buildInfo.version);
    const [major, minor] = version.split(".").map(Number);
    assert.ok(major > 4 || (major === 4 && minor >= 2), "MongoDB 4.2+ is required.");

    const store = new MongoRateLimitStore(database as RateLimitDatabase);
    const collection = database.collection<IntegrationRateLimitDocument>(
      "prms_rate_limit_state"
    );
    const coordinationCollection =
      database.collection<IntegrationCoordinationDocument>(
        "prms_demo_write_coordination"
      );
    const prefix = `integration:${randomUUID()}`;
    const probeModel = connection.model(
      `DemoWriterFenceProbe${randomUUID().replace(/-/g, "")}`,
      new mongoose.Schema<{ probeId: string; value: number }>(
        { probeId: { type: String, required: true }, value: { type: Number, required: true } },
        { collection: "prms_demo_writer_fence_probe" }
      ),
      "prms_demo_writer_fence_probe"
    );
    const concurrentKey = `${prefix}:concurrent`;
    rateLimitIds.push(concurrentKey);

    const simultaneous = await Promise.all(
      Array.from({ length: 30 }, () => store.consume(concurrentKey, 5, 60_000))
    );
    assert.equal(simultaneous.filter((result) => result.success).length, 5);
    assert.equal(simultaneous.filter((result) => !result.success).length, 25);

    const thresholdKey = `${prefix}:threshold`;
    rateLimitIds.push(thresholdKey);
    for (let count = 0; count < 3; count += 1) {
      assert.equal((await store.consume(thresholdKey, 3, 60_000)).success, true);
    }
    assert.equal((await store.consume(thresholdKey, 3, 60_000)).success, false);

    const expiryKey = `${prefix}:expiry`;
    rateLimitIds.push(expiryKey);
    assert.equal((await store.consume(expiryKey, 1, 1_000)).success, true);
    assert.equal((await store.consume(expiryKey, 1, 1_000)).success, false);
    await new Promise((resolve) => setTimeout(resolve, 1_100));
    assert.equal((await store.consume(expiryKey, 1, 1_000)).success, true);

    const lockTokens = Array.from({ length: 6 }, () => `${prefix}:lock:${randomUUID()}`);
    const locks = await Promise.all(
      lockTokens.map((token) => store.acquireDemoResetLock(token, 30))
    );
    assert.equal(locks.filter(Boolean).length, 1);
    const activeToken = lockTokens[locks.findIndex(Boolean)];
    assert.ok(activeToken);
    ownedLockTokens.push(activeToken);
    assert.equal(await store.isDemoResetLocked(), true);
    assert.equal(
      await store.acquireDemoResetLock(`${prefix}:active-contender`, 30),
      false
    );
    await assert.rejects(
      () => store.extendDemoResetLock(`${prefix}:not-the-owner`, 30),
      RateLimitInternalError
    );

    await store.extendDemoResetLock(activeToken, 30);
    await store.releaseDemoResetLock(`${prefix}:not-the-owner`);
    assert.equal(await store.isDemoResetLocked(), true);
    await store.releaseDemoResetLock(activeToken);
    ownedLockTokens.pop();
    assert.equal(await store.isDemoResetLocked(), false);

    const expiringToken = `${prefix}:expiring-lock`;
    assert.equal(await store.acquireDemoResetLock(expiringToken, 1), true);
    ownedLockTokens.push(expiringToken);
    await new Promise((resolve) => setTimeout(resolve, 1_100));
    assert.equal(await store.isDemoResetLocked(), false);

    const reclaimedToken = `${prefix}:reclaimed-lock`;
    assert.equal(await store.acquireDemoResetLock(reclaimedToken, 30), true);
    ownedLockTokens.push(reclaimedToken);
    await store.releaseDemoResetLock(expiringToken);
    assert.equal(await store.isDemoResetLocked(), true);
    await store.releaseDemoResetLock(reclaimedToken);
    ownedLockTokens.pop();

    const concurrentWriters = Array.from(
      { length: 20 },
      () => `${prefix}:writer:${randomUUID()}`
    );
    const writerAdmissions = await Promise.all(
      concurrentWriters.map((token) => store.acquireDemoWritePermit(token, 30))
    );
    assert.equal(writerAdmissions.filter(Boolean).length, concurrentWriters.length);
    writerTokens.push(...concurrentWriters);
    const [rateLimitIndexes, coordinationIndexes, permitIndexes] =
      await Promise.all([
        collection.listIndexes().toArray(),
        coordinationCollection.listIndexes().toArray(),
        database.collection("prms_demo_writer_permits").listIndexes().toArray(),
      ]);
    assert.ok(
      rateLimitIndexes.some(
        (index) =>
          index.name === "prms_rate_limit_state_expires_at" &&
          index.expireAfterSeconds === 0
      )
    );
    assert.equal(
      [...coordinationIndexes, ...permitIndexes].some(
        (index) => index.expireAfterSeconds !== undefined
      ),
      false
    );
    for (const token of concurrentWriters.slice(1)) {
      await store.releaseDemoWritePermit(token);
      writerTokens.splice(writerTokens.indexOf(token), 1);
    }

    const fencedWriter = `${prefix}:fenced-writer`;
    assert.equal(await store.acquireDemoWritePermit(fencedWriter, 30), true);
    writerTokens.push(fencedWriter);
    const probeId = `${prefix}:fence-probe`;
    probeIds.push(probeId);
    await probeModel.create({ probeId, value: 0 });
    const fencedReset = `${prefix}:fenced-reset`;
    const fenceSession = await connection.startSession();
    let unblockFence: (() => void) | undefined;
    let notifyFenceStarted: (() => void) | undefined;
    const fenceBlocked = new Promise<void>((resolve) => {
      unblockFence = resolve;
    });
    const fenceStarted = new Promise<void>((resolve) => {
      notifyFenceStarted = resolve;
    });
    const writerTransaction = fenceSession.withTransaction(async () => {
      assert.equal(
        await store.fenceDemoWriterPermit(fencedWriter, fenceSession),
        true
      );
      const context: DemoWriterContext = {
        token: fencedWriter,
        session: fenceSession,
        invalidated: false,
      };
      await runInDemoWriterContext(context, async () => {
        const update = await probeModel.updateOne(
          { probeId },
          { $set: { value: 1 } }
        );
        assert.equal(update.modifiedCount, 1);
      });
      const uncommittedValue = await probeModel.findOne({ probeId })
        .lean<{ value: number }>()
        .exec();
      assert.equal(uncommittedValue?.value, 0);
      notifyFenceStarted?.();
      await fenceBlocked;
    });
    await fenceStarted;
    let resetAcquired = false;
    const resetAcquisition = store
      .acquireDemoResetLock(fencedReset, 30)
      .then((acquired) => {
        resetAcquired = acquired;
        return acquired;
      });
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(resetAcquired, false);
    unblockFence?.();
    await writerTransaction;
    await fenceSession.endSession();
    assert.equal(await resetAcquisition, true);
    const committedValue = await probeModel.findOne({ probeId })
      .lean<{ value: number }>()
      .exec();
    assert.equal(committedValue?.value, 1);
    ownedLockTokens.push(fencedReset);
    assert.equal(await store.getActiveDemoWriterCount(fencedReset), 2);
    const deniedFenceSession = await connection.startSession();
    await deniedFenceSession.withTransaction(async () => {
      assert.equal(
        await store.fenceDemoWriterPermit(fencedWriter, deniedFenceSession),
        false
      );
    });
    await deniedFenceSession.endSession();
    await store.releaseDemoWritePermit(fencedWriter);
    writerTokens.splice(writerTokens.indexOf(fencedWriter), 1);
    const retainedWriter = concurrentWriters[0];
    assert.ok(retainedWriter);
    await store.releaseDemoWritePermit(retainedWriter);
    writerTokens.splice(writerTokens.indexOf(retainedWriter), 1);
    await waitForDemoWritersToDrain(fencedReset, {
      timeoutMilliseconds: 5_000,
      pollMilliseconds: 5,
      database: database as RateLimitDatabase,
    });
    await store.releaseDemoResetLock(fencedReset);
    ownedLockTokens.splice(ownedLockTokens.indexOf(fencedReset), 1);

    const renewedWriter = `${prefix}:renewed-writer`;
    assert.equal(await store.acquireDemoWritePermit(renewedWriter, 30), true);
    writerTokens.push(renewedWriter);
    await store.renewDemoWritePermit(renewedWriter, 30);

    const drainingReset = `${prefix}:draining-reset`;
    assert.equal(await store.acquireDemoResetLock(drainingReset, 30), true);
    ownedLockTokens.push(drainingReset);
    assert.equal(await store.isDemoResetLocked(), true);
    assert.equal(
      await store.acquireDemoWritePermit(`${prefix}:closed-admission`, 30),
      false
    );
    assert.equal(await store.getActiveDemoWriterCount(drainingReset), 1);
    await store.releaseDemoWritePermit(renewedWriter);
    writerTokens.splice(writerTokens.indexOf(renewedWriter), 1);
    await waitForDemoWritersToDrain(drainingReset, {
      timeoutMilliseconds: 5_000,
      pollMilliseconds: 5,
      database: database as RateLimitDatabase,
    });
    assert.equal(await store.getActiveDemoWriterCount(drainingReset), 0);
    await store.releaseDemoResetLock(drainingReset);
    ownedLockTokens.splice(ownedLockTokens.indexOf(drainingReset), 1);
    assert.equal(
      await store.acquireDemoWritePermit(`${prefix}:reopened-admission`, 30),
      true
    );
    const reopenedWriter = `${prefix}:reopened-admission`;
    writerTokens.push(reopenedWriter);
    await store.releaseDemoWritePermit(reopenedWriter);
    writerTokens.splice(writerTokens.indexOf(reopenedWriter), 1);

    const crashedWriter = `${prefix}:crashed-writer`;
    assert.equal(await store.acquireDemoWritePermit(crashedWriter, 1), true);
    writerTokens.push(crashedWriter);
    const crashRecoveryReset = `${prefix}:crash-recovery-reset`;
    assert.equal(await store.acquireDemoResetLock(crashRecoveryReset, 30), true);
    ownedLockTokens.push(crashRecoveryReset);
    await new Promise((resolve) => setTimeout(resolve, 1_100));
    await waitForDemoWritersToDrain(crashRecoveryReset, {
      timeoutMilliseconds: 5_000,
      pollMilliseconds: 5,
      database: database as RateLimitDatabase,
    });
    assert.equal(await store.getActiveDemoWriterCount(crashRecoveryReset), 0);
    await store.releaseDemoResetLock(crashRecoveryReset);
    ownedLockTokens.splice(ownedLockTokens.indexOf(crashRecoveryReset), 1);
    writerTokens.splice(writerTokens.indexOf(crashedWriter), 1);

    const contestedWriter = `${prefix}:contested-writer`;
    assert.equal(await store.acquireDemoWritePermit(contestedWriter, 30), true);
    writerTokens.push(contestedWriter);
    const resetContenders = Array.from(
      { length: 6 },
      () => `${prefix}:reset-contender:${randomUUID()}`
    );
    const resetAdmissions = await Promise.all(
      resetContenders.map((token) => store.acquireDemoResetLock(token, 30))
    );
    assert.equal(resetAdmissions.filter(Boolean).length, 1);
    const winner = resetContenders[resetAdmissions.findIndex(Boolean)];
    assert.ok(winner);
    ownedLockTokens.push(winner);
    const timedOut = await waitForDemoWritersToDrain(winner, {
      timeoutMilliseconds: 25,
      pollMilliseconds: 2,
      database: database as RateLimitDatabase,
    }).then(() => false, (error: unknown) => {
      assert.ok(error instanceof DemoWriterDrainTimeoutError);
      return true;
    });
    assert.equal(timedOut, true);
    await store.releaseDemoResetLock(winner);
    ownedLockTokens.splice(ownedLockTokens.indexOf(winner), 1);
    await store.releaseDemoWritePermit(contestedWriter);
    writerTokens.splice(writerTokens.indexOf(contestedWriter), 1);

    const ownershipToken = `${prefix}:reset-owner`;
    assert.equal(await store.acquireDemoResetLock(ownershipToken, 30), true);
    ownedLockTokens.push(ownershipToken);
    const replacedOwner = `${prefix}:replacement-owner`;
    await coordinationCollection.updateOne(
      { _id: "demo-write-gate", ownerToken: ownershipToken },
      { $set: { ownerToken: replacedOwner } }
    );
    await assert.rejects(
      () => store.extendDemoResetLock(ownershipToken, 30),
      RateLimitInternalError
    );
    await store.releaseDemoResetLock(replacedOwner);
    ownedLockTokens.splice(ownedLockTokens.indexOf(ownershipToken), 1);

    const previousDemoMode = process.env.DEMO_MODE;
    process.env.DEMO_MODE = "true";
    let notifyLockChecked: (() => void) | undefined;
    let allowProxyToContinue: (() => void) | undefined;
    const lockChecked = new Promise<void>((resolve) => {
      notifyLockChecked = resolve;
    });
    const proxyGate = new Promise<void>((resolve) => {
      allowProxyToContinue = resolve;
    });
    const raceToken = `${prefix}:race-lock`;
    const raceProxy = createProxy({
      getClientIp: () => "203.0.113.99",
      hasTrustedRequestOrigin: () => true,
      demoResetLocked: async () => {
        const locked = await store.isDemoResetLocked();
        notifyLockChecked?.();
        await proxyGate;
        return locked;
      },
      rateLimit: async () => ({
        success: true,
        limit: 60,
        remaining: 59,
        reset: Date.now() + 60_000,
      }),
    });
    try {
      const mutationResponse = raceProxy(
        new NextRequest("https://prms.example.test/api/auth/logout", {
          method: "POST",
          headers: {
            origin: "https://prms.example.test",
            "content-type": "application/json",
          },
          body: "{}",
        })
      );
      await lockChecked;
      assert.equal(await store.acquireDemoResetLock(raceToken, 30), true);
      ownedLockTokens.push(raceToken);
      allowProxyToContinue?.();
      const response = await mutationResponse;
      assert.equal(response.status, 200);
      assert.equal(
        await store.acquireDemoWritePermit(`${prefix}:past-proxy-closed-gate`, 30),
        false
      );
      assert.equal(await store.isDemoResetLocked(), true);
    } finally {
      allowProxyToContinue?.();
      await store.releaseDemoResetLock(raceToken);
      ownedLockTokens.splice(ownedLockTokens.indexOf(raceToken), 1);
      if (previousDemoMode === undefined) delete process.env.DEMO_MODE;
      else process.env.DEMO_MODE = previousDemoMode;
    }

    await collection.deleteMany({ _id: { $in: rateLimitIds } });
    const offlineWriter = `${prefix}:offline-writer`;
    const offlineConnection = mongoose.createConnection();
    try {
      await offlineConnection.openUri(TEST_URI, { bufferCommands: false });
      assert.ok(offlineConnection.db);
      const offlineStore = new MongoRateLimitStore(
        offlineConnection.db as RateLimitDatabase
      );
      assert.equal(await offlineStore.acquireDemoWritePermit(offlineWriter, 30), true);
      writerTokens.push(offlineWriter);
      await offlineConnection.close();
      await assert.rejects(
        () => offlineStore.renewDemoWritePermit(offlineWriter, 30),
        RateLimitStorageUnavailableError
      );
    } finally {
      if (offlineConnection.readyState !== 0) {
        await offlineConnection.close();
      }
    }
    await store.releaseDemoWritePermit(offlineWriter);
    writerTokens.splice(writerTokens.indexOf(offlineWriter), 1);
    await connection.close();
    await assert.rejects(
      () => store.consume(`${prefix}:offline`, 1, 1_000),
      RateLimitStorageUnavailableError
    );
  } finally {
    if (connection.readyState !== 0) {
      const database = connection.db;
      if (database) {
        const collection = database.collection<IntegrationRateLimitDocument>(
          "prms_rate_limit_state"
        );
        const coordinationCollection =
          database.collection<IntegrationCoordinationDocument>(
            "prms_demo_write_coordination"
          );
        await Promise.all([
          collection.deleteMany({ _id: { $in: rateLimitIds } }),
          database.collection("prms_demo_writer_fence_probe").deleteMany({
            probeId: { $in: probeIds },
          }),
          database.collection<{ _id: string }>("prms_demo_writer_permits").deleteMany({
            _id: { $in: writerTokens },
          }),
          ...ownedLockTokens.map((token) =>
            coordinationCollection.updateOne({
              _id: "demo-write-gate",
              ownerToken: token,
            }, { $unset: { ownerToken: "", expiresAt: "" } })
          ),
        ]);
        assert.equal(
          await collection.countDocuments({ _id: { $in: rateLimitIds } }),
          0
        );
        assert.equal(
          await database
            .collection<{ _id: string }>("prms_demo_writer_permits")
            .countDocuments({ _id: { $in: writerTokens } }),
          0
        );
        assert.equal(
          await database
            .collection("prms_demo_writer_fence_probe")
            .countDocuments({ probeId: { $in: probeIds } }),
          0
        );
        const remainingGate =
          await coordinationCollection.findOne({ _id: "demo-write-gate" });
        assert.equal(remainingGate?.ownerToken, undefined);
        assert.equal(remainingGate?.expiresAt, undefined);
      }
      await connection.close();
    }
  }
});
