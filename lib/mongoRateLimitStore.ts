import type { Connection } from "mongoose";
import type { ClientSession, Document } from "mongodb";
import type { RateLimitResult } from "@/lib/rateLimit";

export type RateLimitDatabase = NonNullable<Connection["db"]>;

const STATE_COLLECTION = "prms_rate_limit_state";
const WRITER_COORDINATION_COLLECTION = "prms_demo_write_coordination";
const WRITER_PERMIT_COLLECTION = "prms_demo_writer_permits";
const RESET_LOCK_ID = "demo-write-gate";
const TTL_INDEX_NAME = "prms_rate_limit_state_expires_at";
const MAX_RATE_LIMIT = 10_000;
const MAX_WINDOW_MILLISECONDS = 31 * 24 * 60 * 60 * 1000;
const MAX_LOCK_TTL_SECONDS = 24 * 60 * 60;
const MAX_WRITER_TTL_SECONDS = 15 * 60;
const RESET_LOCK_RETRY_MILLISECONDS = 75_000;
const indexPromises = new WeakMap<object, Promise<void>>();

interface RateLimitStateDocument extends Document {
  _id: string;
  events?: Date[];
  accepted?: boolean;
  expiresAt: Date;
  ownerToken?: string;
}

function isTransientWriteConflict(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  if ("code" in error && (error.code === 112 || error.code === 251)) return true;
  return "hasErrorLabel" in error &&
    typeof error.hasErrorLabel === "function" &&
    error.hasErrorLabel("TransientTransactionError");
}

function wait(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

interface DemoWritePermitDocument extends Document {
  _id: string;
  expiresAt: Date;
}

interface DemoWriteCoordinationDocument extends Document {
  _id: string;
  fenceSequence?: number;
  ownerToken?: string;
  expiresAt?: Date;
}

export class RateLimitStorageUnavailableError extends Error {
  readonly causeName: string;

  constructor(cause?: unknown) {
    super("MongoDB rate-limit storage is unavailable.", { cause });
    this.name = "RateLimitStorageUnavailableError";
    this.causeName = cause instanceof Error ? cause.name : "NotProvided";
  }
}

export class RateLimitInternalError extends Error {
  constructor() {
    super("Rate-limit enforcement failed internally.");
    this.name = "RateLimitInternalError";
  }
}

function isDuplicateKeyError(error: unknown): boolean {
  return Boolean(
    error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === 11000
  );
}

function getMongoErrorCode(error: unknown): unknown {
  return error && typeof error === "object" && "code" in error
    ? error.code
    : undefined;
}

function validateRateLimitArguments(
  key: string,
  limit: number,
  windowMilliseconds: number
): void {
  if (!key || key.length > 256) {
    throw new RangeError("Rate-limit key must contain 1 to 256 characters.");
  }
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_RATE_LIMIT) {
    throw new RangeError(`Rate-limit limit must be an integer from 1 to ${MAX_RATE_LIMIT}.`);
  }
  if (
    !Number.isSafeInteger(windowMilliseconds) ||
    windowMilliseconds < 1 ||
    windowMilliseconds > MAX_WINDOW_MILLISECONDS
  ) {
    throw new RangeError("Rate-limit window must be a positive integer no longer than 31 days.");
  }
}

function validateResetLockArguments(token: string, ttlSeconds: number): void {
  if (!token || token.length > 256) {
    throw new RangeError("Reset lock token must contain 1 to 256 characters.");
  }
  if (
    !Number.isSafeInteger(ttlSeconds) ||
    ttlSeconds < 1 ||
    ttlSeconds > MAX_LOCK_TTL_SECONDS
  ) {
    throw new RangeError("Reset lock TTL must be an integer from 1 second to 24 hours.");
  }
}

function validateWriterPermitArguments(token: string, ttlSeconds: number): void {
  if (!token || token.length > 256) {
    throw new RangeError("Writer permit token must contain 1 to 256 characters.");
  }
  if (
    !Number.isSafeInteger(ttlSeconds) ||
    ttlSeconds < 1 ||
    ttlSeconds > MAX_WRITER_TTL_SECONDS
  ) {
    throw new RangeError(
      `Writer permit TTL must be an integer from 1 second to ${MAX_WRITER_TTL_SECONDS}.`
    );
  }
}

export class MongoRateLimitStore {
  constructor(private readonly database: RateLimitDatabase) {}

  private async collection() {
    const collection = this.database.collection<RateLimitStateDocument>(
      STATE_COLLECTION
    );
    let indexPromise = indexPromises.get(this.database);
    if (!indexPromise) {
      indexPromise = collection
        .createIndex(
          { expiresAt: 1 },
          { expireAfterSeconds: 0, name: TTL_INDEX_NAME }
        )
        .then(() => undefined);
      indexPromises.set(this.database, indexPromise);
    }

    try {
      await indexPromise;
    } catch (error) {
      indexPromises.delete(this.database);
      throw new RateLimitStorageUnavailableError(error);
    }
    return collection;
  }

  private coordinationCollection() {
    return this.database.collection<DemoWriteCoordinationDocument>(
      WRITER_COORDINATION_COLLECTION
    );
  }

  private writerPermitCollection() {
    return this.database.collection<DemoWritePermitDocument>(
      WRITER_PERMIT_COLLECTION
    );
  }

  private async ensureWriterCoordinationDocument(
    collection = this.coordinationCollection()
  ): Promise<void> {
    try {
      await collection.updateOne(
        { _id: RESET_LOCK_ID },
        { $setOnInsert: { fenceSequence: 0 } },
        { upsert: true }
      );
    } catch (error) {
      if (!isDuplicateKeyError(error)) {
        throw new RateLimitStorageUnavailableError(error);
      }
    }
  }

  async consume(
    key: string,
    limit: number,
    windowMilliseconds: number
  ): Promise<RateLimitResult> {
    validateRateLimitArguments(key, limit, windowMilliseconds);
    const collection = await this.collection();
    const activeEvents = {
      $filter: {
        input: { $ifNull: ["$events", []] },
        as: "event",
        cond: {
          $gt: ["$$event", { $subtract: ["$$NOW", windowMilliseconds] }],
        },
      },
    };
    const canAcceptRequest = {
      $lt: [{ $size: activeEvents }, limit],
    };

    const updatePipeline = [
      {
        $set: {
          events: {
            $cond: [
              canAcceptRequest,
              { $concatArrays: [activeEvents, ["$$NOW"]] },
              activeEvents,
            ],
          },
          accepted: canAcceptRequest,
          expiresAt: {
            $add: [
              {
                $cond: [
                  canAcceptRequest,
                  "$$NOW",
                  { $max: activeEvents },
                ],
              },
              windowMilliseconds,
            ],
          },
        },
      },
    ];
    let updated: RateLimitStateDocument | null;
    try {
      updated = await collection.findOneAndUpdate(
        { _id: key },
        updatePipeline,
        { upsert: true, returnDocument: "after" }
      );
    } catch (error) {
      if (getMongoErrorCode(error) !== 11000) {
        throw new RateLimitStorageUnavailableError(error);
      }
      try {
        updated = await collection.findOneAndUpdate(
          { _id: key },
          updatePipeline,
          { returnDocument: "after" }
        );
      } catch (retryError) {
        throw new RateLimitStorageUnavailableError(retryError);
      }
    }

    if (!updated || !Array.isArray(updated.events) || !updated.events.length) {
      throw new RateLimitInternalError();
    }
    const oldestEvent = updated.events[0];
    if (!(oldestEvent instanceof Date) || typeof updated.accepted !== "boolean") {
      throw new RateLimitInternalError();
    }

    return {
      success: updated.accepted,
      limit,
      remaining: Math.max(0, limit - updated.events.length),
      reset: oldestEvent.getTime() + windowMilliseconds,
    };
  }

  async isDemoResetLocked(): Promise<boolean> {
    const collection = this.coordinationCollection();
    try {
      const activeLock = await collection.findOne({
        _id: RESET_LOCK_ID,
        ownerToken: { $exists: true },
        $expr: { $gt: ["$expiresAt", "$$NOW"] },
      });
      return activeLock !== null;
    } catch (error) {
      throw new RateLimitStorageUnavailableError(error);
    }
  }

  async acquireDemoResetLock(
    token: string,
    ttlSeconds: number
  ): Promise<boolean> {
    validateResetLockArguments(token, ttlSeconds);
    const collection = this.coordinationCollection();
    await this.ensureWriterCoordinationDocument(collection);
    const deadline = Date.now() + RESET_LOCK_RETRY_MILLISECONDS;
    while (true) {
      try {
        const lock = await collection.findOneAndUpdate(
          {
            _id: RESET_LOCK_ID,
            $or: [
              {
                $expr: {
                  $lte: [
                    { $ifNull: ["$expiresAt", new Date(0)] },
                    "$$NOW",
                  ],
                },
              },
              { ownerToken: token },
            ],
          },
          [
            {
              $set: {
                ownerToken: token,
                expiresAt: { $add: ["$$NOW", ttlSeconds * 1000] },
              },
            },
          ],
          { returnDocument: "after" }
        );
        return lock?.ownerToken === token;
      } catch (error) {
        if (isTransientWriteConflict(error) && Date.now() < deadline) {
          await wait(25);
          continue;
        }
        throw new RateLimitStorageUnavailableError(error);
      }
    }
  }

  async extendDemoResetLock(
    token: string,
    ttlSeconds: number,
    session?: ClientSession
  ): Promise<void> {
    validateResetLockArguments(token, ttlSeconds);
    const collection = this.coordinationCollection();
    let lock: DemoWriteCoordinationDocument | null;
    try {
      lock = await collection.findOneAndUpdate(
        {
          _id: RESET_LOCK_ID,
          ownerToken: token,
          $expr: { $gt: ["$expiresAt", "$$NOW"] },
        },
        [
          {
            $set: {
              expiresAt: { $add: ["$$NOW", ttlSeconds * 1000] },
            },
          },
        ],
        { returnDocument: "after", session }
      );
    } catch (error) {
      throw new RateLimitStorageUnavailableError(error);
    }
    if (!lock) {
      throw new RateLimitInternalError();
    }
  }

  async releaseDemoResetLock(token: string): Promise<void> {
    if (!token || token.length > 256) {
      throw new RangeError("Reset lock token must contain 1 to 256 characters.");
    }
    const collection = this.coordinationCollection();
    try {
      await collection.updateOne(
        {
          _id: RESET_LOCK_ID,
          ownerToken: token,
        },
        { $unset: { ownerToken: "", expiresAt: "" } }
      );
    } catch (error) {
      throw new RateLimitStorageUnavailableError(error);
    }
  }

  async acquireDemoWritePermit(
    token: string,
    ttlSeconds: number
  ): Promise<boolean> {
    validateWriterPermitArguments(token, ttlSeconds);
    const coordination = this.coordinationCollection();
    const permits = this.writerPermitCollection();
    await this.ensureWriterCoordinationDocument(coordination);

    const session = this.database.client.startSession();
    let admitted = false;
    try {
      await session.withTransaction(async () => {
        admitted = false;
        const gate = await coordination.findOneAndUpdate(
          {
            _id: RESET_LOCK_ID,
            $expr: {
              $lte: [
                { $ifNull: ["$expiresAt", new Date(0)] },
                "$$NOW",
              ],
            },
          },
          [
            {
              $set: {
                fenceSequence: {
                  $add: [{ $ifNull: ["$fenceSequence", 0] }, 1],
                },
              },
            },
          ],
          {
            returnDocument: "after",
            session,
          }
        );
        if (!gate) return;

        const permit = await permits.findOneAndUpdate(
          { _id: token },
          [
            {
              $set: {
                expiresAt: { $add: ["$$NOW", ttlSeconds * 1000] },
              },
            },
          ],
          {
            upsert: true,
            returnDocument: "after",
            session,
          }
        );
        admitted = Boolean(permit);
      });
      return admitted;
    } catch (error) {
      if (isDuplicateKeyError(error)) return false;
      throw new RateLimitStorageUnavailableError(error);
    } finally {
      await session.endSession();
    }
  }

  async renewDemoWritePermit(token: string, ttlSeconds: number): Promise<void> {
    validateWriterPermitArguments(token, ttlSeconds);
    const collection = this.writerPermitCollection();
    let renewed: DemoWritePermitDocument | null;
    try {
      renewed = await collection.findOneAndUpdate(
        {
          _id: token,
          $expr: { $gt: ["$expiresAt", "$$NOW"] },
        },
        [
          {
            $set: {
              expiresAt: { $add: ["$$NOW", ttlSeconds * 1000] },
            },
          },
        ],
        { returnDocument: "after" }
      );
    } catch (error) {
      throw new RateLimitStorageUnavailableError(error);
    }
    if (!renewed) throw new RateLimitInternalError();
  }

  async releaseDemoWritePermit(token: string): Promise<void> {
    validateWriterPermitArguments(token, 1);
    const collection = this.writerPermitCollection();
    try {
      await collection.deleteOne({ _id: token });
    } catch (error) {
      throw new RateLimitStorageUnavailableError(error);
    }
  }

  async fenceDemoWriterPermit(
    token: string,
    session: ClientSession
  ): Promise<boolean> {
    validateWriterPermitArguments(token, 1);
    const permits = this.writerPermitCollection();
    const coordination = this.coordinationCollection();
    try {
      const activePermit = await permits.findOne(
        {
          _id: token,
          $expr: { $gt: ["$expiresAt", "$$NOW"] },
        },
        { session }
      );
      if (!activePermit) return false;

      const gate = await coordination.findOneAndUpdate(
        {
          _id: RESET_LOCK_ID,
          $expr: {
            $lte: [
              { $ifNull: ["$expiresAt", new Date(0)] },
              "$$NOW",
            ],
          },
        },
        [
          {
            $set: {
              fenceSequence: {
                $add: [{ $ifNull: ["$fenceSequence", 0] }, 1],
              },
            },
          },
        ],
        { returnDocument: "after", session }
      );
      return Boolean(gate);
    } catch (error) {
      throw new RateLimitStorageUnavailableError(error);
    }
  }

  async getActiveDemoWriterCount(resetToken: string): Promise<number> {
    validateResetLockArguments(resetToken, 1);
    const coordination = this.coordinationCollection();
    const permits = this.writerPermitCollection();
    try {
      const state = await coordination.findOne(
        {
          _id: RESET_LOCK_ID,
          ownerToken: resetToken,
          $expr: { $gt: ["$expiresAt", "$$NOW"] },
        }
      );
      if (!state) throw new RateLimitInternalError();
      await permits.deleteMany({
        $expr: { $lte: ["$expiresAt", "$$NOW"] },
      });
      return await permits.countDocuments({
        $expr: { $gt: ["$expiresAt", "$$NOW"] },
      });
    } catch (error) {
      if (error instanceof RateLimitInternalError) throw error;
      throw new RateLimitStorageUnavailableError(error);
    }
  }
}
