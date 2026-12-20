import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { isDemoDatabaseConfigured, isDemoMode } from "@/lib/demoMode";
import {
  acquireDemoWritePermit,
  DEMO_WRITE_PERMIT_TTL_SECONDS,
  DEMO_WRITE_PERMIT_RENEWAL_MILLISECONDS,
  fenceDemoWriterPermit,
  releaseDemoWritePermit,
  renewDemoWritePermit,
} from "@/lib/rateLimit";
import {
  DemoWriterPermitLostError,
  runInDemoWriterContext,
  type DemoWriterContext,
} from "@/lib/demoWriterContext";
import {
  RateLimitInternalError,
  RateLimitStorageUnavailableError,
  type RateLimitDatabase,
} from "@/lib/mongoRateLimitStore";

type DemoMutationHandler<Arguments extends unknown[]> = (
  ...arguments_: Arguments
) => Promise<NextResponse>;

const RESULT_NOT_SET = Symbol("result-not-set");

class AbortDemoMutationResponse<Result> extends Error {
  constructor(readonly response: Result) {
    super("The demo mutation returned an unsuccessful response.");
  }
}

export class DemoWriterAdmissionClosedError extends Error {
  constructor() {
    super("Demo reset is in progress. Try again shortly.");
    this.name = "DemoWriterAdmissionClosedError";
  }
}

export class DemoWriterCoordinationError extends Error {
  constructor(cause: unknown) {
    super("Demo writer coordination failed.", { cause });
    this.name = "DemoWriterCoordinationError";
  }
}

function coordinationFailureResponse(error: unknown): NextResponse {
  const unavailable = error instanceof RateLimitStorageUnavailableError;
  console.error(
    unavailable
      ? "[demo-write] coordination storage unavailable"
      : "[demo-write] coordination failed",
    {
      errorName: error instanceof Error ? error.name : "UnknownError",
      causeName: error instanceof RateLimitStorageUnavailableError
        ? error.causeName
        : undefined,
    }
  );
  return NextResponse.json(
    {
      success: false,
      message: unavailable
        ? "Demo write coordination is unavailable."
        : "Demo write coordination failed.",
      data: null,
    },
    { status: unavailable ? 503 : 500 }
  );
}

export async function runWithDemoWriterPermit<Result>(
  operation: () => Promise<Result>,
  database?: RateLimitDatabase
): Promise<Result> {
  const token = randomUUID();
  let connection: import("mongoose").Connection;
  let connectedDatabase!: RateLimitDatabase;
  let admitted: boolean;
  try {
    const { connectToDatabase } = await import("@/lib/mongodb");
    const mongooseInstance = await connectToDatabase();
    connection = mongooseInstance.connection;
    if (!connection.db) {
      throw new Error("Connected MongoDB database handle is unavailable.");
    }
    if (database && database.client !== connection.db.client) {
      throw new Error(
        "Writer coordination and mutation transactions must use the same MongoDB client."
      );
    }
    connectedDatabase = database ?? connection.db;
    admitted = await acquireDemoWritePermit(
      token,
      DEMO_WRITE_PERMIT_TTL_SECONDS,
      connectedDatabase
    );
  } catch (error) {
    throw new DemoWriterCoordinationError(error);
  }
  if (!admitted) throw new DemoWriterAdmissionClosedError();

  let session: import("mongodb").ClientSession;
  try {
    session = await connection.startSession();
  } catch (error) {
    try {
      await releaseDemoWritePermit(token, connectedDatabase);
    } catch (releaseError) {
      throw new DemoWriterCoordinationError(
        new AggregateError(
          [error, releaseError],
          "Could not start the writer transaction or release its permit."
        )
      );
    }
    throw new DemoWriterCoordinationError(error);
  }
  const context: DemoWriterContext = {
    token,
    session,
    invalidated: false,
  };
  let renewalFailure: DemoWriterCoordinationError | undefined;
  let releaseFailure: DemoWriterCoordinationError | undefined;
  let renewalPromise: Promise<void> = Promise.resolve();
  let renewalTimer: ReturnType<typeof setInterval> | undefined;
  const startRenewal = () => {
    if (renewalTimer || renewalFailure) return;
    renewalTimer = setInterval(() => {
      if (renewalFailure) return;
      renewalPromise = renewalPromise
        .then(() =>
          renewDemoWritePermit(
            token,
            DEMO_WRITE_PERMIT_TTL_SECONDS,
            connectedDatabase
          )
        )
        .catch(async (error: unknown) => {
          context.invalidated = true;
          try {
            if (session.inTransaction()) await session.abortTransaction();
            renewalFailure = new DemoWriterCoordinationError(error);
          } catch (abortError) {
            renewalFailure = new DemoWriterCoordinationError(
              new AggregateError(
                [error, abortError],
                "Permit renewal and transaction abort both failed."
              )
            );
          }
        });
    }, DEMO_WRITE_PERMIT_RENEWAL_MILLISECONDS);
  };
  const stopRenewalBeforeCommit = async () => {
    if (renewalTimer) clearInterval(renewalTimer);
    renewalTimer = undefined;
    await renewalPromise;
    if (renewalFailure) throw renewalFailure;
  };
  startRenewal();

  let result: Result | typeof RESULT_NOT_SET = RESULT_NOT_SET;
  let operationFailed = false;
  let operationFailure: unknown;
  try {
    await session.withTransaction(async () => {
      startRenewal();
      if (context.invalidated) throw new DemoWriterPermitLostError();
      const fenced = await fenceDemoWriterPermit(
        token,
        session,
        connectedDatabase
      );
      if (!fenced) throw new DemoWriterAdmissionClosedError();
      const operationResult = await runInDemoWriterContext(
        context,
        operation
      );
      await stopRenewalBeforeCommit();
      if (context.invalidated) throw new DemoWriterPermitLostError();
      if (
        operationResult instanceof Response &&
        operationResult.status >= 400
      ) {
        throw new AbortDemoMutationResponse(operationResult);
      }
      result = operationResult;
    });
  } catch (error) {
    if (error instanceof AbortDemoMutationResponse) {
      result = error.response as Result;
    } else {
      operationFailed = true;
      operationFailure = error;
    }
  } finally {
    if (renewalTimer) clearInterval(renewalTimer);
    renewalTimer = undefined;
    await renewalPromise;
    try {
      await session.endSession();
    } catch (error) {
      releaseFailure = new DemoWriterCoordinationError(error);
    }
    try {
      await releaseDemoWritePermit(token, connectedDatabase);
    } catch (error) {
      releaseFailure = new DemoWriterCoordinationError(error);
    }
  }

  if (operationFailure instanceof DemoWriterAdmissionClosedError) {
    throw operationFailure;
  }
  if (operationFailure instanceof DemoWriterPermitLostError) {
    throw new DemoWriterCoordinationError(operationFailure);
  }
  if (
    operationFailure instanceof RateLimitStorageUnavailableError ||
    operationFailure instanceof RateLimitInternalError
  ) {
    throw new DemoWriterCoordinationError(operationFailure);
  }
  if (renewalFailure) throw renewalFailure;
  if (releaseFailure) throw releaseFailure;
  if (operationFailed) throw operationFailure;
  if (result === RESULT_NOT_SET) throw new RateLimitInternalError();
  return result;
}

export function withDemoWriterPermit<Arguments extends unknown[]>(
  handler: DemoMutationHandler<Arguments>
): DemoMutationHandler<Arguments> {
  return async (...arguments_) => {
    if (!isDemoMode()) {
      if (isDemoDatabaseConfigured()) {
        console.error(
          "[demo-write] refusing a mutation against prms_demo while DEMO_MODE is disabled"
        );
        return NextResponse.json(
          {
            success: false,
            message: "DEMO_MODE must be enabled for writes to the demo database.",
            data: null,
          },
          { status: 503 }
        );
      }
      return handler(...arguments_);
    }

    try {
      return await runWithDemoWriterPermit(() => handler(...arguments_));
    } catch (error) {
      if (error instanceof DemoWriterAdmissionClosedError) {
        return NextResponse.json(
          {
            success: false,
            message: error.message,
            data: null,
          },
          { status: 503, headers: { "Retry-After": "1" } }
        );
      }
      if (error instanceof DemoWriterCoordinationError) {
        return coordinationFailureResponse(error.cause);
      }
      throw error;
    }
  };
}
