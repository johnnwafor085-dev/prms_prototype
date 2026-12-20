import mongoose from "mongoose";
import { DEMO_DATABASE_NAME } from "../lib/demoMode";
import { runWithDemoWriterPermit } from "../lib/demoWriterPermit";
import ClinicalEncounterModel from "../models/ClinicalEncounter";

type MigrationEnvironment = "development" | "test";

interface MigrationConfiguration {
  databaseName: string;
  environment: MigrationEnvironment;
  uri: string;
}

interface MongoTarget {
  databaseName: string;
  hostIdentity: string;
}

class MigrationConfigurationError extends Error {}

function configurationError(message: string): never {
  throw new MigrationConfigurationError(message);
}

function identifiesProductionOrLive(value: string): boolean {
  return /(^|[^a-z0-9])(prod|production|live)([^a-z0-9]|$)/i.test(value);
}

function requiredArgument(name: string): string {
  const matches = process.argv.filter((argument) =>
    argument.startsWith(`${name}=`)
  );
  if (matches.length !== 1) {
    return configurationError(`Pass exactly one ${name}=<value> argument.`);
  }

  const value = matches[0].slice(name.length + 1);
  if (!value) {
    return configurationError(`${name} must not be empty.`);
  }
  return value;
}

function normalizeHostIdentity(value: string): string {
  if (
    !value ||
    value.trim() !== value ||
    /[/*?,@#\s]/.test(value)
  ) {
    return configurationError("A valid exact MongoDB host identity is required.");
  }

  let parsed: URL;
  try {
    parsed = new URL(`mongodb://${value}/`);
  } catch {
    return configurationError("A MongoDB host identity is malformed.");
  }

  if (
    parsed.username ||
    parsed.password ||
    parsed.pathname !== "/" ||
    parsed.search ||
    parsed.hash
  ) {
    return configurationError("Host identities must not contain credentials or a database.");
  }

  const hostname = parsed.hostname.toLowerCase().replace(/\.$/, "");
  const identity = `${hostname}${parsed.port ? `:${parsed.port}` : ""}`;
  if (!hostname || identity !== value.toLowerCase()) {
    return configurationError("A valid exact MongoDB host identity is required.");
  }
  return identity;
}

function parseMongoTarget(uri: string): MongoTarget {
  if (uri.trim() !== uri) {
    return configurationError(
      "MONGODB_MIGRATION_URI must not contain surrounding whitespace."
    );
  }

  const match = /^(mongodb(?:\+srv)?:\/\/)([^/?#]+)(\/[^?#]*)?(?:\?[^#]*)?$/i.exec(
    uri
  );
  if (!match) {
    return configurationError(
      "MONGODB_MIGRATION_URI must be a valid mongodb:// or mongodb+srv:// URI."
    );
  }

  const authority = match[2];
  const hostAndPort = authority.slice(authority.lastIndexOf("@") + 1);
  if (!hostAndPort || hostAndPort.includes(",")) {
    return configurationError(
      "The migration URI must identify exactly one host or SRV cluster."
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(uri);
  } catch {
    return configurationError("MONGODB_MIGRATION_URI is malformed.");
  }

  if (
    (parsed.protocol !== "mongodb:" && parsed.protocol !== "mongodb+srv:") ||
    (parsed.protocol === "mongodb+srv:" && parsed.port)
  ) {
    return configurationError(
      "The migration URI uses an unsupported or ambiguous MongoDB target."
    );
  }

  const hostIdentity = normalizeHostIdentity(
    `${parsed.hostname}${parsed.port ? `:${parsed.port}` : ""}`
  );

  let databaseName: string;
  try {
    databaseName = decodeURIComponent(parsed.pathname.replace(/^\/+/, ""));
  } catch {
    return configurationError("The migration URI database name is malformed.");
  }
  if (!databaseName || databaseName.includes("/")) {
    return configurationError(
      "MONGODB_MIGRATION_URI must identify exactly one database."
    );
  }

  return { databaseName, hostIdentity };
}

function migrationConfiguration(): MigrationConfiguration {
  const uri = process.env.MONGODB_MIGRATION_URI;
  if (!uri?.trim()) {
    return configurationError(
      "Set MONGODB_MIGRATION_URI to the reviewed migration connection URI."
    );
  }

  const approvedHostsSetting = process.env.MONGODB_MIGRATION_APPROVED_HOSTS;
  if (!approvedHostsSetting?.trim()) {
    return configurationError(
      "Set MONGODB_MIGRATION_APPROVED_HOSTS to the owner-managed non-production host allowlist."
    );
  }

  const approvedHostValues = approvedHostsSetting.split(",");
  if (approvedHostValues.some((host) => !host.trim())) {
    return configurationError(
      "MONGODB_MIGRATION_APPROVED_HOSTS contains an empty host entry."
    );
  }
  const approvedHosts = new Set(
    approvedHostValues.map((host) => normalizeHostIdentity(host.trim()))
  );

  const target = parseMongoTarget(uri);
  if (identifiesProductionOrLive(target.hostIdentity)) {
    return configurationError(
      "MongoDB host identities identifying production or live environments are not permitted."
    );
  }
  if (!approvedHosts.has(target.hostIdentity)) {
    return configurationError(
      "The URI host is not in the owner-approved non-production host allowlist."
    );
  }

  const confirmedHost = normalizeHostIdentity(requiredArgument("--confirm-host"));
  if (confirmedHost !== target.hostIdentity) {
    return configurationError(
      "--confirm-host must exactly match the MongoDB host identity in MONGODB_MIGRATION_URI."
    );
  }

  const confirmedDatabase = requiredArgument("--confirm-database");
  if (confirmedDatabase !== target.databaseName) {
    return configurationError(
      "--confirm-database must exactly match the database in MONGODB_MIGRATION_URI."
    );
  }
  if (identifiesProductionOrLive(target.databaseName)) {
    return configurationError(
      "Database names identifying production or live environments are not permitted."
    );
  }

  const environment = requiredArgument("--environment");
  if (environment !== "development" && environment !== "test") {
    return configurationError(
      "--environment must be exactly development or test."
    );
  }

  return {
    databaseName: target.databaseName,
    environment,
    uri,
  };
}

async function main(): Promise<void> {
  const configuration = migrationConfiguration();
  await mongoose.connect(configuration.uri, { bufferCommands: false });
  try {
    const database = mongoose.connection.db;
    if (!database) throw new Error("Migration database connection is unavailable.");
    const migrate = async () =>
      ClinicalEncounterModel.updateMany(
        { revision: { $exists: false } },
        { $set: { revision: 0 } },
        { timestamps: false }
      ).exec();
    const result = configuration.databaseName === DEMO_DATABASE_NAME
      ? await runWithDemoWriterPermit(migrate, database)
      : await migrate();
    console.log(
      `Revision backfill completed for ${configuration.environment} database "${configuration.databaseName}": ${result.modifiedCount} encounter(s) updated.`
    );
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((error: unknown) => {
  const message =
    error instanceof MigrationConfigurationError
      ? error.message
      : "Migration failed after target validation. Check connectivity and permissions; connection details were suppressed.";
  console.error(`[migrateClinicalEncounterRevision] ${message}`);
  process.exitCode = 1;
});
