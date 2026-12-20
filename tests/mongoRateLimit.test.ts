import assert from "node:assert/strict";
import test from "node:test";
import {
  MongoRateLimitStore,
  RateLimitDatabase,
  RateLimitInternalError,
  RateLimitStorageUnavailableError,
} from "../lib/mongoRateLimitStore";
import {
  createConnectedRateLimitStore,
  createMongoRateLimitCheck,
  DemoWriterDrainTimeoutError,
  RATE_LIMIT_POLICIES,
  waitForDemoWritersToDrain,
} from "../lib/rateLimit";

interface StoredDocument {
  _id: string;
  events?: Date[];
  accepted?: boolean;
  expiresAt: Date;
  ownerToken?: string;
}

interface UpdatePipelineStage {
  $set: Record<string, unknown>;
}

class AtomicCollectionFake {
  readonly documents = new Map<string, StoredDocument>();
  readonly indexes: Array<{
    keys: Record<string, number>;
    options: Record<string, unknown>;
  }> = [];
  now = Date.parse("2026-12-01T00:00:00.000Z");
  failCreateIndex = false;
  failUpdate = false;
  duplicateNextRateUpsert = false;
  duplicateNextLockUpsert = false;
  lastUpdate: UpdatePipelineStage[] | null = null;

  async createIndex(
    keys: Record<string, number>,
    options: Record<string, unknown>
  ): Promise<string> {
    if (this.failCreateIndex) throw new Error("synthetic index failure");
    this.indexes.push({ keys, options });
    return String(options.name);
  }

  async findOneAndUpdate(
    filter: Record<string, unknown>,
    pipeline: UpdatePipelineStage[],
    options?: { upsert?: boolean }
  ): Promise<StoredDocument | null> {
    if (this.failUpdate) throw new Error("synthetic operation failure");
    this.lastUpdate = pipeline;
    const key = String(filter._id);
    const existing = this.documents.get(key);
    const set = pipeline[0].$set;

    if (
      this.duplicateNextRateUpsert &&
      options?.upsert &&
      set.events !== undefined
    ) {
      this.duplicateNextRateUpsert = false;
      const duplicate = new Error("duplicate key") as Error & { code: number };
      duplicate.code = 11000;
      throw duplicate;
    }

    if (typeof set.ownerToken === "string") {
      if (
        this.duplicateNextLockUpsert &&
        options?.upsert &&
        key === "demo-reset-lock"
      ) {
        this.duplicateNextLockUpsert = false;
        const duplicate = new Error("duplicate key") as Error & { code: number };
        duplicate.code = 11000;
        throw duplicate;
      }
      const ownerToken = set.ownerToken;
      if (
        !filter.$or &&
        existing &&
        existing.expiresAt.getTime() > this.now
      ) {
        return null;
      }
      if (
        filter.$or &&
        existing &&
        existing.expiresAt.getTime() > this.now &&
        existing.ownerToken !== ownerToken
      ) {
        const duplicate = new Error("duplicate key") as Error & { code: number };
        duplicate.code = 11000;
        throw duplicate;
      }
      const ttlMilliseconds = Number(
        (set.expiresAt as { $add: unknown[] }).$add[1]
      );
      const lock: StoredDocument = {
        _id: key,
        ownerToken,
        expiresAt: new Date(this.now + ttlMilliseconds),
      };
      this.documents.set(key, lock);
      return lock;
    }

    if (set.events === undefined) {
      if (
        !existing ||
        existing.ownerToken !== filter.ownerToken ||
        existing.expiresAt.getTime() <= this.now
      ) {
        return null;
      }
      const ttlMilliseconds = Number(
        (set.expiresAt as { $add: unknown[] }).$add[1]
      );
      const extended = {
        ...existing,
        expiresAt: new Date(this.now + ttlMilliseconds),
      };
      this.documents.set(key, extended);
      return extended;
    }

    const eventCondition = (
      set.events as { $cond: [Record<string, unknown>, unknown, unknown] }
    ).$cond[0];
    const limit = Number((eventCondition.$lt as unknown[])[1]);
    const windowMilliseconds = Number(
      (set.expiresAt as { $add: unknown[] }).$add[1]
    );
    const activeEvents = (existing?.events ?? []).filter(
      (event) => event.getTime() > this.now - windowMilliseconds
    );
    const accepted = activeEvents.length < limit;
    const events = accepted
      ? [...activeEvents, new Date(this.now)]
      : activeEvents;
    const expiryExpression = (
      set.expiresAt as { $add: [unknown, unknown] }
    ).$add[0] as { $cond?: [unknown, unknown, unknown] } | string;
    const expiryBase = typeof expiryExpression === "string"
      ? this.now
      : accepted
        ? this.now
        : Math.max(...activeEvents.map((event) => event.getTime()));
    const updated: StoredDocument = {
      _id: key,
      events,
      accepted,
      expiresAt: new Date(expiryBase + windowMilliseconds),
    };
    this.documents.set(key, updated);
    return updated;
  }

  async findOne(filter: Record<string, unknown>): Promise<StoredDocument | null> {
    const document = this.documents.get(String(filter._id));
    return document && document.expiresAt.getTime() > this.now
      ? document
      : null;
  }

  async deleteOne(filter: Record<string, unknown>): Promise<{ deletedCount: number }> {
    const key = String(filter._id);
    const document = this.documents.get(key);
    if (!document || document.ownerToken !== filter.ownerToken) {
      return { deletedCount: 0 };
    }
    this.documents.delete(key);
    return { deletedCount: 1 };
  }
}

interface CoordinationDocument {
  _id: string;
  writers?: Array<{ token: string; expiresAt: Date }>;
  ownerToken?: string;
  expiresAt?: Date;
  fenceSequence?: number;
}

class AtomicCoordinationCollectionFake {
  readonly documents = new Map<string, CoordinationDocument>();
  failOperation = false;
  lastLockAcquisition: {
    filter: Record<string, unknown>;
    options?: { upsert?: boolean };
  } | null = null;
  constructor(private readonly now: () => number) {}

  async findOneAndUpdate(
    filter: Record<string, unknown>,
    pipeline: Array<{ $set: Record<string, unknown> }>,
    options?: { upsert?: boolean }
  ): Promise<CoordinationDocument | null> {
    if (this.failOperation) throw new Error("synthetic coordination failure");
    const key = String(filter._id);
    const existing = this.documents.get(key);
    const set = pipeline[0].$set;

    if (set.fenceSequence !== undefined) {
      const admissionClosed = Boolean(
        existing?.expiresAt && existing.expiresAt.getTime() > this.now()
      );
      if (admissionClosed) {
        if (options?.upsert) throw duplicateKeyError();
        return null;
      }
      const updated = {
        ...existing,
        _id: key,
        fenceSequence: (existing?.fenceSequence ?? 0) + 1,
      };
      this.documents.set(key, updated);
      return updated;
    }

    if (typeof set.ownerToken === "string") {
      this.lastLockAcquisition = { filter, options };
      if (options?.upsert) {
        const unsupported = new Error(
          "$expr is not allowed in the query predicate for an upsert"
        ) as Error & { code: number };
        unsupported.code = 224;
        throw unsupported;
      }
      const ownerToken = set.ownerToken;
      const activeOwner = Boolean(
        existing?.expiresAt && existing.expiresAt.getTime() > this.now()
      );
      if (
        !existing ||
        (activeOwner && existing.ownerToken !== ownerToken)
      ) {
        return null;
      }
      const ttl = Number((set.expiresAt as { $add: unknown[] }).$add[1]);
      const updated = {
        ...existing,
        _id: key,
        ownerToken,
        expiresAt: new Date(this.now() + ttl),
      };
      this.documents.set(key, updated);
      return updated;
    }

    if (set.expiresAt !== undefined && set.writers === undefined) {
      if (
        !existing ||
        existing.ownerToken !== filter.ownerToken ||
        !existing.expiresAt ||
        existing.expiresAt.getTime() <= this.now()
      ) {
        return null;
      }
      const ttl = Number((set.expiresAt as { $add: unknown[] }).$add[1]);
      const updated = {
        ...existing,
        expiresAt: new Date(this.now() + ttl),
      };
      this.documents.set(key, updated);
      return updated;
    }

    const writers = set.writers as Record<string, unknown> | undefined;
    if (writers && "$cond" in writers) {
      const condition = writers.$cond as [
        unknown,
        { $concatArrays: [unknown, Array<{ token: { $literal: string }; expiresAt: { $add: unknown[] } }>] },
        unknown,
      ];
      const resetActive = Boolean(
        existing?.ownerToken &&
          existing.expiresAt &&
          existing.expiresAt.getTime() > this.now()
      );
      const activeWriters = (existing?.writers ?? []).filter(
        (writer) => writer.expiresAt.getTime() > this.now()
      );
      const inserted = condition[1].$concatArrays[1][0];
      const updated: CoordinationDocument = {
        ...existing,
        _id: key,
        writers: resetActive
          ? activeWriters
          : [
              ...activeWriters,
              {
                token: inserted.token.$literal,
                expiresAt: new Date(
                  this.now() + Number(inserted.expiresAt.$add[1])
                ),
              },
            ],
      };
      this.documents.set(key, updated);
      return updated;
    }

    if (writers && "$map" in writers) {
      const token = findTokenFromExpression(filter);
      const writer = existing?.writers?.find(
        (item) => item.token === token && item.expiresAt.getTime() > this.now()
      );
      if (!existing || !writer) return null;
      const map = writers.$map as {
        in: { $cond: [unknown, { $mergeObjects: [unknown, { expiresAt: { $add: unknown[] } }] }, unknown] };
      };
      const ttl = Number(map.in.$cond[1].$mergeObjects[1].expiresAt.$add[1]);
      const updated = {
        ...existing,
        writers: existing.writers?.map((item) =>
          item.token === token
            ? { ...item, expiresAt: new Date(this.now() + ttl) }
            : item
        ),
      };
      this.documents.set(key, updated);
      return updated;
    }

    if (writers && "$filter" in writers) {
      if (
        !existing ||
        existing.ownerToken !== filter.ownerToken ||
        !existing.expiresAt ||
        existing.expiresAt.getTime() <= this.now()
      ) {
        return null;
      }
      const updated = {
        ...existing,
        writers: existing.writers?.filter(
          (writer) => writer.expiresAt.getTime() > this.now()
        ) ?? [],
      };
      this.documents.set(key, updated);
      return updated;
    }

    return null;
  }

  async findOne(filter: Record<string, unknown>): Promise<CoordinationDocument | null> {
    if (this.failOperation) throw new Error("synthetic coordination failure");
    const document = this.documents.get(String(filter._id));
    if (
      !document ||
      !document.expiresAt ||
      document.expiresAt.getTime() <= this.now() ||
      !document.ownerToken
    ) {
      return null;
    }
    return document;
  }

  async updateOne(
    filter: Record<string, unknown>,
    update: {
      $unset?: Record<string, string>;
      $pull?: { writers?: { token: string } };
      $setOnInsert?: Record<string, unknown>;
    } | Array<{ $set: Record<string, unknown> }>,
    options?: { upsert?: boolean }
  ): Promise<{ modifiedCount: number }> {
    if (this.failOperation) throw new Error("synthetic coordination failure");
    const key = String(filter._id);
    const document = this.documents.get(key);
    if (
      !Array.isArray(update) &&
      update.$setOnInsert &&
      !document &&
      options?.upsert
    ) {
      this.documents.set(key, {
        _id: key,
        fenceSequence: Number(update.$setOnInsert.fenceSequence ?? 0),
      });
      return { modifiedCount: 1 };
    }
    if (!document) return { modifiedCount: 0 };
    if (
      !Array.isArray(update) &&
      update.$unset &&
      document.ownerToken === filter.ownerToken
    ) {
      delete document.ownerToken;
      delete document.expiresAt;
      return { modifiedCount: 1 };
    }
    const token = Array.isArray(update)
      ? (
          (
            update[0].$set.writers as {
              $filter: {
                cond: { $ne: [unknown, { $literal: string }] };
              };
            }
          ).$filter.cond.$ne[1] as { $literal: string }
        ).$literal
      : !Array.isArray(update)
        ? update.$pull?.writers?.token
        : undefined;
    if (token) {
      document.writers = document.writers?.filter(
        (writer) => writer.token !== token
      );
      return { modifiedCount: 1 };
    }
    return { modifiedCount: 0 };
  }
}

interface PermitDocument {
  _id: string;
  expiresAt: Date;
}

class AtomicWriterPermitCollectionFake {
  readonly documents = new Map<string, PermitDocument>();
  failOperation = false;
  constructor(private readonly now: () => number) {}

  async findOneAndUpdate(
    filter: Record<string, unknown>,
    pipeline: Array<{ $set: Record<string, unknown> }>,
    options?: { upsert?: boolean }
  ): Promise<PermitDocument | null> {
    if (this.failOperation) throw new Error("synthetic permit-store failure");
    const key = String(filter._id);
    const existing = this.documents.get(key);
    const expiryExpression = pipeline[0].$set.expiresAt as { $add: unknown[] };
    const ttl = Number(expiryExpression.$add[1]);
    if (
      !options?.upsert &&
      (!existing || existing.expiresAt.getTime() <= this.now())
    ) {
      return null;
    }
    const updated = {
      _id: key,
      expiresAt: new Date(this.now() + ttl),
    };
    this.documents.set(key, updated);
    return updated;
  }

  async findOne(filter: Record<string, unknown>): Promise<PermitDocument | null> {
    if (this.failOperation) throw new Error("synthetic permit-store failure");
    const permit = this.documents.get(String(filter._id));
    return permit && permit.expiresAt.getTime() > this.now() ? permit : null;
  }

  async deleteOne(filter: Record<string, unknown>): Promise<{ deletedCount: number }> {
    if (this.failOperation) throw new Error("synthetic permit-store failure");
    return { deletedCount: Number(this.documents.delete(String(filter._id))) };
  }

  async deleteMany(): Promise<{ deletedCount: number }> {
    if (this.failOperation) throw new Error("synthetic permit-store failure");
    let deletedCount = 0;
    for (const [token, permit] of this.documents) {
      if (permit.expiresAt.getTime() <= this.now()) {
        this.documents.delete(token);
        deletedCount += 1;
      }
    }
    return { deletedCount };
  }

  async countDocuments(): Promise<number> {
    if (this.failOperation) throw new Error("synthetic permit-store failure");
    return [...this.documents.values()].filter(
      (permit) => permit.expiresAt.getTime() > this.now()
    ).length;
  }
}

function duplicateKeyError(): Error & { code: number } {
  const duplicate = new Error("duplicate key") as Error & { code: number };
  duplicate.code = 11000;
  return duplicate;
}

function findTokenFromExpression(filter: Record<string, unknown>): string {
  const values: string[] = [];
  const visit = (value: unknown) => {
    if (typeof value === "string") values.push(value);
    else if (Array.isArray(value)) value.forEach(visit);
    else if (value && typeof value === "object") {
      Object.values(value).forEach(visit);
    }
  };
  visit(filter);
  return values.find(
    (value) => !value.startsWith("$") && value !== filter._id
  ) ?? "";
}

function createStore() {
  const collection = new AtomicCollectionFake();
  const coordinationCollection = new AtomicCoordinationCollectionFake(
    () => collection.now
  );
  const writerPermitCollection = new AtomicWriterPermitCollectionFake(
    () => collection.now
  );
  const database = {
    client: {
      startSession() {
        return {
          async withTransaction<T>(operation: () => Promise<T>): Promise<T> {
            return operation();
          },
          async endSession() {},
        };
      },
    },
    collection(name: string) {
      if (name === "prms_rate_limit_state") return collection;
      if (name === "prms_demo_write_coordination") return coordinationCollection;
      assert.equal(name, "prms_demo_writer_permits");
      return writerPermitCollection;
    },
  } as unknown as RateLimitDatabase;
  return {
    collection,
    coordinationCollection,
    writerPermitCollection,
    database,
    store: new MongoRateLimitStore(database),
  };
}

test("MongoDB rate limits enforce thresholds atomically for concurrent requests", async () => {
  const { collection, store } = createStore();
  const check = createMongoRateLimitCheck(store);
  const outcomes = await Promise.all(
    Array.from({ length: 8 }, () => check("login", "203.0.113.10"))
  );

  assert.equal(outcomes.filter((result) => result.success).length, 5);
  assert.equal(outcomes.filter((result) => !result.success).length, 3);
  assert.equal(outcomes.filter((result) => result.remaining === 0).length, 4);
  assert.equal(collection.indexes.length, 1);
  assert.deepEqual(collection.indexes[0], {
    keys: { expiresAt: 1 },
    options: {
      expireAfterSeconds: 0,
      name: "prms_rate_limit_state_expires_at",
    },
  });
  assert.ok(collection.lastUpdate?.[0].$set.events);
});

test("MongoDB rate limits isolate identifiers and expire old sliding-window events", async () => {
  const { collection, store } = createStore();
  const check = createMongoRateLimitCheck(store);

  for (let attempt = 0; attempt < RATE_LIMIT_POLICIES.login.limit; attempt += 1) {
    assert.equal((await check("login", "203.0.113.20")).success, true);
  }
  assert.equal((await check("login", "203.0.113.20")).success, false);
  assert.equal((await check("login", "203.0.113.21")).success, true);

  collection.now += 15 * 60_000 + 1;
  assert.equal((await check("login", "203.0.113.20")).success, true);
});

test("denied requests do not extend the active window or its expiry", async () => {
  const { collection, store } = createStore();
  const key = "203.0.113.22";

  assert.equal((await store.consume(key, 1, 900_000)).success, true);
  const stateKey = [...collection.documents.keys()][0];
  const firstExpiry = collection.documents.get(stateKey)?.expiresAt.getTime();
  collection.now += 10_000;

  const denied = await store.consume(key, 1, 900_000);
  assert.equal(denied.success, false);
  assert.equal(collection.documents.get(stateKey)?.expiresAt.getTime(), firstExpiry);
  assert.equal(denied.reset, firstExpiry);
});

test("invalid rate-limit values are rejected before database access", async () => {
  const { collection, store } = createStore();
  await assert.rejects(() => store.consume("", 5, 60_000), RangeError);
  await assert.rejects(() => store.consume("test", 0, 60_000), RangeError);
  await assert.rejects(() => store.consume("test", 1.5, 60_000), RangeError);
  await assert.rejects(() => store.consume("test", 5, 0), RangeError);
  await assert.rejects(() => store.consume("test", 5, Number.POSITIVE_INFINITY), RangeError);
  assert.equal(collection.indexes.length, 0);
});

test("MongoDB enforcement fails closed on index and atomic-operation failures", async () => {
  const indexFailure = createStore();
  indexFailure.collection.failCreateIndex = true;
  await assert.rejects(
    () => indexFailure.store.consume("login:test", 5, 900_000),
    RateLimitStorageUnavailableError
  );

  const operationFailure = createStore();
  operationFailure.collection.failUpdate = true;
  await assert.rejects(
    () => operationFailure.store.consume("login:test", 5, 900_000),
    RateLimitStorageUnavailableError
  );

  const invalidResult = createStore();
  invalidResult.collection.findOneAndUpdate = async () => null;
  await assert.rejects(
    () => invalidResult.store.consume("login:test", 5, 900_000),
    RateLimitInternalError
  );
});

test("a concurrent first-use key collision retries the atomic rate update", async () => {
  const { collection, store } = createStore();
  collection.duplicateNextRateUpsert = true;

  const result = await store.consume("login:first-use", 5, 900_000);

  assert.equal(result.success, true);
  assert.equal(result.remaining, 4);
});

test("MongoDB connection failures and missing database handles fail closed", async () => {
  await assert.rejects(
    () => createConnectedRateLimitStore(async () => {
      throw new Error("synthetic connection failure");
    }),
    (error: unknown) =>
      error instanceof RateLimitStorageUnavailableError &&
      error.causeName === "Error"
  );
  await assert.rejects(
    () => createConnectedRateLimitStore(async () => ({
      connection: { db: undefined },
    })),
    RateLimitStorageUnavailableError
  );
});

test("MongoDB reset lock is shared, expires, renews, and releases only for its owner", async () => {
  const { collection, store } = createStore();

  assert.equal(await store.acquireDemoResetLock("reset-a", 15), true);
  assert.equal(await store.isDemoResetLocked(), true);
  assert.equal(await store.acquireDemoResetLock("reset-b", 15), false);
  await assert.rejects(
    () => store.extendDemoResetLock("reset-b", 15),
    RateLimitInternalError
  );

  collection.now += 16_000;
  assert.equal(await store.isDemoResetLocked(), false);
  assert.equal(await store.acquireDemoResetLock("reset-b", 15), true);
  await store.extendDemoResetLock("reset-b", 30);
  assert.equal(await store.isDemoResetLocked(), true);
  await store.releaseDemoResetLock("reset-a");
  assert.equal(await store.isDemoResetLocked(), true);

  await store.releaseDemoResetLock("reset-b");
  await store.releaseDemoResetLock("reset-b");
  assert.equal(await store.isDemoResetLocked(), false);
});

test("concurrent MongoDB reset-lock acquisitions have a single owner", async () => {
  const { store } = createStore();
  const outcomes = await Promise.all([
    store.acquireDemoResetLock("reset-a", 900),
    store.acquireDemoResetLock("reset-b", 900),
    store.acquireDemoResetLock("reset-c", 900),
  ]);
  assert.equal(outcomes.filter(Boolean).length, 1);
  assert.equal(await store.acquireDemoResetLock("reset-followup", 900), false);
});

test("reset lock atomically reclaims an expired document without an expr upsert", async () => {
  const { collection, coordinationCollection, store } = createStore();
  coordinationCollection.documents.set("demo-write-gate", {
    _id: "demo-write-gate",
    ownerToken: "expired-owner",
    expiresAt: new Date(collection.now - 1),
  });

  assert.equal(await store.acquireDemoResetLock("new-owner", 60), true);
  assert.equal(
    coordinationCollection.lastLockAcquisition?.options?.upsert,
    undefined
  );
  assert.ok(coordinationCollection.lastLockAcquisition?.filter.$or);
  assert.equal(
    coordinationCollection.documents.get("demo-write-gate")?.ownerToken,
    "new-owner"
  );
});

test("writer permits admit concurrent writers and reject admission during reset", async () => {
  const { database, store } = createStore();
  const tokens = Array.from({ length: 20 }, (_, index) => `writer-${index}`);
  const admissions = await Promise.all(
    tokens.map((token) => store.acquireDemoWritePermit(token, 30))
  );
  assert.equal(admissions.filter(Boolean).length, tokens.length);

  assert.equal(await store.acquireDemoResetLock("reset-drain", 60), true);
  assert.equal(await store.acquireDemoWritePermit("writer-after-close", 30), false);
  assert.equal(await store.getActiveDemoWriterCount("reset-drain"), tokens.length);
  for (const token of tokens) await store.releaseDemoWritePermit(token);
  await waitForDemoWritersToDrain("reset-drain", {
    timeoutMilliseconds: 10,
    pollMilliseconds: 1,
    database,
  });
  await store.releaseDemoResetLock("reset-drain");
  assert.equal(await store.acquireDemoWritePermit("writer-after-reopen", 30), true);
});

test("writer transaction fencing rejects writes after reset closes admission", async () => {
  const { database, store } = createStore();
  assert.equal(await store.acquireDemoWritePermit("fenced-writer", 30), true);
  const writerSession = database.client.startSession();
  let admittedBeforeReset = false;
  await writerSession.withTransaction(async () => {
    admittedBeforeReset = await store.fenceDemoWriterPermit(
      "fenced-writer",
      writerSession
    );
  });
  assert.equal(admittedBeforeReset, true);

  assert.equal(await store.acquireDemoResetLock("fenced-reset", 60), true);
  const rejectedSession = database.client.startSession();
  let admittedAfterReset = true;
  await rejectedSession.withTransaction(async () => {
    admittedAfterReset = await store.fenceDemoWriterPermit(
      "fenced-writer",
      rejectedSession
    );
  });
  assert.equal(admittedAfterReset, false);

  await store.releaseDemoWritePermit("fenced-writer");
  await waitForDemoWritersToDrain("fenced-reset", {
    timeoutMilliseconds: 10,
    pollMilliseconds: 1,
    database,
  });
  await store.releaseDemoResetLock("fenced-reset");
});

test("expired and crashed writer permits are reclaimed before reset proceeds", async () => {
  const { collection, database, store } = createStore();
  assert.equal(await store.acquireDemoWritePermit("crashed-writer", 1), true);
  assert.equal(await store.acquireDemoResetLock("reset-recovery", 60), true);
  collection.now += 1_001;
  await waitForDemoWritersToDrain("reset-recovery", {
    timeoutMilliseconds: 10,
    pollMilliseconds: 1,
    database,
  });
  assert.equal(await store.getActiveDemoWriterCount("reset-recovery"), 0);
  await store.releaseDemoResetLock("reset-recovery");
});

test("writer renewal fails closed when storage or reset ownership is lost", async () => {
  const storageFailure = createStore();
  assert.equal(
    await storageFailure.store.acquireDemoWritePermit("renewal-test", 30),
    true
  );
  storageFailure.writerPermitCollection.failOperation = true;
  await assert.rejects(
    () => storageFailure.store.renewDemoWritePermit("renewal-test", 30),
    RateLimitStorageUnavailableError
  );

  const ownershipLoss = createStore();
  assert.equal(await ownershipLoss.store.acquireDemoResetLock("reset-owner-a", 60), true);
  const gate = ownershipLoss.coordinationCollection.documents.get("demo-write-gate");
  assert.ok(gate);
  gate.ownerToken = "reset-owner-b";
  await assert.rejects(
    () => ownershipLoss.store.extendDemoResetLock("reset-owner-a", 60),
    RateLimitInternalError
  );
});

test("reset timeout leaves the gate recoverable and releases no active writers", async () => {
  const { database, store } = createStore();
  assert.equal(await store.acquireDemoWritePermit("slow-writer", 30), true);
  assert.equal(await store.acquireDemoResetLock("reset-timeout", 60), true);
  await assert.rejects(
    () => waitForDemoWritersToDrain("reset-timeout", {
      timeoutMilliseconds: 1,
      pollMilliseconds: 1,
      database,
    }),
    DemoWriterDrainTimeoutError
  );
  await store.releaseDemoResetLock("reset-timeout");
  assert.equal(await store.acquireDemoWritePermit("writer-after-recovery", 30), true);
  await store.releaseDemoWritePermit("slow-writer");
});

test("concurrent reset attempts still elect one owner with writers present", async () => {
  const { store } = createStore();
  await store.acquireDemoWritePermit("active-writer", 30);
  const owners = await Promise.all(
    Array.from({ length: 6 }, (_, index) =>
      store.acquireDemoResetLock(`reset-owner-${index}`, 60)
    )
  );
  assert.equal(owners.filter(Boolean).length, 1);
});
