import mongoose from "mongoose";
import type { ClientSession } from "mongodb";
import {
  assertDemoWriterContextActive,
  getDemoWriterContext,
} from "@/lib/demoWriterContext";

export async function startDemoAwareSession(): Promise<ClientSession> {
  const context = getDemoWriterContext();
  if (context) {
    assertDemoWriterContextActive();
    return context.session;
  }
  return mongoose.startSession();
}

export async function runDemoAwareTransaction(
  session: ClientSession,
  operation: () => Promise<void>
): Promise<void> {
  const context = getDemoWriterContext();
  if (context) {
    assertDemoWriterContextActive();
    if (context.session !== session) {
      throw new Error("Service transaction escaped its demo writer session.");
    }
    return operation();
  }
  return session.withTransaction(operation);
}

export async function endDemoAwareSession(
  session: ClientSession
): Promise<void> {
  if (getDemoWriterContext()?.session === session) return;
  await session.endSession();
}

export async function executeDemoAwareTransaction<Result>(
  operation: (session: ClientSession) => Promise<Result>
): Promise<Result> {
  const session = await startDemoAwareSession();
  let outcome: Result | undefined;
  try {
    await runDemoAwareTransaction(session, async () => {
      outcome = await operation(session);
    });
    if (outcome === undefined) {
      throw new Error("Transaction completed without a result.");
    }
    return outcome;
  } finally {
    await endDemoAwareSession(session);
  }
}
