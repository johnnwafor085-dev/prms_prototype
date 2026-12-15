import { UserRole } from "@/types";

export const DEMO_DATABASE_NAME = "prms_demo";

export const DEMO_ROLE_ACCOUNTS = [
  {
    id: "650000000000000000000001",
    username: "greenfield-admin",
    email: "admin@greenfield.example.test",
    role: UserRole.ADMIN,
  },
  {
    id: "650000000000000000000002",
    username: "greenfield-doctor",
    email: "doctor@greenfield.example.test",
    role: UserRole.DOCTOR,
  },
  {
    id: "650000000000000000000003",
    username: "greenfield-reception",
    email: "reception@greenfield.example.test",
    role: UserRole.RECEPTIONIST,
  },
  {
    id: "650000000000000000000004",
    username: "greenfield-pharmacy",
    email: "pharmacy@greenfield.example.test",
    role: UserRole.PHARMACIST,
  },
  {
    id: "650000000000000000000005",
    username: "greenfield-lab",
    email: "laboratory@greenfield.example.test",
    role: UserRole.LABORATORY_TECHNICIAN,
  },
] as const;

export type DemoBlockedOperation = "account" | "staff" | "service-charge" | "delete";

export function isDemoMode(
  environment: Record<string, string | undefined> = process.env
): boolean {
  return environment.DEMO_MODE === "true";
}

export function mongoDatabaseName(uri: string): string {
  let parsed: URL;
  try {
    parsed = new URL(uri);
  } catch {
    throw new Error("The MongoDB database name cannot be verified.");
  }

  if (parsed.protocol !== "mongodb:" && parsed.protocol !== "mongodb+srv:") {
    throw new Error("The MongoDB database name cannot be verified.");
  }

  let databaseName: string;
  try {
    databaseName = decodeURIComponent(parsed.pathname.replace(/^\/+/, ""));
  } catch {
    throw new Error("The MongoDB database name cannot be verified.");
  }
  if (!databaseName || databaseName.includes("/") || databaseName.includes("\\")) {
    throw new Error("The MongoDB database name cannot be verified.");
  }
  return databaseName;
}

export function assertDemoDatabaseTarget(
  uri: string,
  connectedDatabaseName: string | undefined
): void {
  assertDemoDatabaseUri(uri);
  assertDemoConnectedDatabase(connectedDatabaseName);
}

export function assertDemoDatabaseUri(uri: string): void {
  const configuredName = mongoDatabaseName(uri);
  if (configuredName !== DEMO_DATABASE_NAME) {
    throw new Error("DEMO_MODE requires MONGODB_URI to target prms_demo.");
  }
}

export function assertDemoConnectedDatabase(
  connectedDatabaseName: string | undefined
): void {
  if (!connectedDatabaseName) {
    throw new Error("DEMO_MODE cannot verify the connected MongoDB database.");
  }
  if (connectedDatabaseName !== DEMO_DATABASE_NAME) {
    throw new Error("DEMO_MODE refused a connection outside prms_demo.");
  }
}

export function isDemoAccountId(userId: string): boolean {
  return DEMO_ROLE_ACCOUNTS.some((account) => account.id === userId);
}

export function isDemoBlockedOperation(
  operation: DemoBlockedOperation,
  environment: Record<string, string | undefined> = process.env
): boolean {
  return isDemoMode(environment) &&
    (operation === "account" ||
      operation === "staff" ||
      operation === "service-charge" ||
      operation === "delete");
}

export class DemoResetInProgressError extends Error {
  constructor() {
    super("Demo writes are temporarily paused for a reset.");
    this.name = "DemoResetInProgressError";
  }
}

export async function assertDemoWritesAvailable(): Promise<void> {
  if (!isDemoMode()) return;
  const { isDemoResetLocked } = await import("@/lib/rateLimit");
  if (await isDemoResetLocked()) throw new DemoResetInProgressError();
}

export function demoBlockedMessage(operation: DemoBlockedOperation): string {
  switch (operation) {
    case "account":
      return "Account changes are disabled in demo mode.";
    case "staff":
      return "Staff changes are disabled in demo mode.";
    case "service-charge":
      return "Service charge changes are disabled in demo mode.";
    case "delete":
      return "Deleting records is disabled in demo mode.";
  }
}
