export interface SeedConfiguration {
  uri: string;
  databaseName: string;
  environment: "development" | "test";
}

interface MongoTarget {
  databaseName: string;
  hostIdentity: string;
}

function configurationError(message: string): never {
  throw new Error(message);
}

function requiredArgument(name: string, args: string[]): string {
  const matches = args.filter((argument) => argument.startsWith(`${name}=`));
  if (matches.length !== 1 || !matches[0].slice(name.length + 1)) {
    return configurationError(`Pass exactly one ${name}=<value> argument.`);
  }
  return matches[0].slice(name.length + 1);
}

function parseMongoTarget(uri: string): MongoTarget {
  const match = /^(mongodb(?:\+srv)?:\/\/)([^/?#]+)(\/[^?#]+)(?:\?[^#]*)?$/i.exec(uri);
  if (!match || match[2].slice(match[2].lastIndexOf("@") + 1).includes(",")) {
    return configurationError("The seed URI must identify one MongoDB host and database.");
  }

  let parsed: URL;
  try {
    parsed = new URL(uri);
  } catch {
    return configurationError("The seed MongoDB URI is malformed.");
  }
  if (
    (parsed.protocol !== "mongodb:" && parsed.protocol !== "mongodb+srv:") ||
    (parsed.protocol === "mongodb+srv:" && parsed.port)
  ) {
    return configurationError("The seed MongoDB URI has an unsupported target.");
  }

  let databaseName: string;
  try {
    databaseName = decodeURIComponent(parsed.pathname.slice(1));
  } catch {
    return configurationError("The seed database name is malformed.");
  }
  if (!databaseName || databaseName.includes("/")) {
    return configurationError("The seed URI must identify exactly one database.");
  }

  const hostname = parsed.hostname.toLowerCase().replace(/\.$/, "");
  const hostIdentity = `${hostname}${parsed.port ? `:${parsed.port}` : ""}`;
  if (!hostname) return configurationError("The seed host is invalid.");
  return { databaseName, hostIdentity };
}

function normalizeHostIdentity(value: string): string {
  if (!value || value.trim() !== value || /[/*?,@#\s]/.test(value)) {
    return configurationError("A valid exact seed host identity is required.");
  }
  let parsed: URL;
  try {
    parsed = new URL(`mongodb://${value}/`);
  } catch {
    return configurationError("A seed host identity is malformed.");
  }
  if (parsed.username || parsed.password || parsed.pathname !== "/" || parsed.search || parsed.hash) {
    return configurationError("Seed host identities must not include credentials or a database.");
  }
  const hostname = parsed.hostname.toLowerCase().replace(/\.$/, "");
  const identity = `${hostname}${parsed.port ? `:${parsed.port}` : ""}`;
  if (!hostname || identity !== value.toLowerCase()) {
    return configurationError("A valid exact seed host identity is required.");
  }
  return identity;
}

function identifiesLiveEnvironment(value: string): boolean {
  return /(^|[^a-z0-9])(prod|production|live)([^a-z0-9]|$)/i.test(value);
}

export function getSeedConfiguration(
  environment: Record<string, string | undefined>,
  args: string[]
): SeedConfiguration {
  const uri = environment.MONGODB_SEED_URI;
  if (!uri || uri.trim() !== uri) {
    return configurationError("Set MONGODB_SEED_URI to an explicitly reviewed non-production URI.");
  }

  const approvedHostsSetting = environment.MONGODB_SEED_APPROVED_HOSTS;
  if (!approvedHostsSetting?.trim()) {
    return configurationError("Set MONGODB_SEED_APPROVED_HOSTS to an owner-approved host allowlist.");
  }
  const approvedHostValues = approvedHostsSetting.split(",");
  if (approvedHostValues.some((host) => !host.trim())) {
    return configurationError("MONGODB_SEED_APPROVED_HOSTS contains an empty host entry.");
  }
  const approvedHosts = new Set(
    approvedHostValues.map((host) => normalizeHostIdentity(host.trim()))
  );
  const target = parseMongoTarget(uri);
  if (
    identifiesLiveEnvironment(target.hostIdentity) ||
    identifiesLiveEnvironment(target.databaseName) ||
    !approvedHosts.has(target.hostIdentity)
  ) {
    return configurationError("Seed target is not an approved non-production MongoDB target.");
  }

  if (normalizeHostIdentity(requiredArgument("--confirm-host", args)) !== target.hostIdentity) {
    return configurationError("--confirm-host must match the seed URI host.");
  }
  if (requiredArgument("--confirm-database", args) !== target.databaseName) {
    return configurationError("--confirm-database must match the seed URI database.");
  }

  const selectedEnvironment = requiredArgument("--environment", args);
  if (selectedEnvironment !== "development" && selectedEnvironment !== "test") {
    return configurationError("--environment must be development or test.");
  }

  return {
    uri,
    databaseName: target.databaseName,
    environment: selectedEnvironment,
  };
}
