import { AsyncLocalStorage } from "node:async_hooks";
import type { ClientSession } from "mongodb";

export interface DemoWriterContext {
  token: string;
  session: ClientSession;
  invalidated: boolean;
}

const demoWriterContext = new AsyncLocalStorage<DemoWriterContext>();

export class DemoWriterPermitLostError extends Error {
  constructor() {
    super("The demo writer permit is no longer valid.");
    this.name = "DemoWriterPermitLostError";
  }
}

export function getDemoWriterContext(): DemoWriterContext | undefined {
  return demoWriterContext.getStore();
}

export function runInDemoWriterContext<Result>(
  context: DemoWriterContext,
  operation: () => Promise<Result>
): Promise<Result> {
  return demoWriterContext.run(context, operation);
}

export function assertDemoWriterContextActive(): DemoWriterContext | undefined {
  const context = getDemoWriterContext();
  if (
    context &&
    (context.invalidated || !context.session.inTransaction())
  ) {
    throw new DemoWriterPermitLostError();
  }
  return context;
}
