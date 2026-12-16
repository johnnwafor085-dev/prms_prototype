import { Ratelimit } from "@upstash/ratelimit";
import type { Redis } from "@upstash/redis";
import { getRedisClient } from "@/lib/redis";

export const RATE_LIMIT_POLICIES = {
  login: { limit: 5, window: "15 m" },
  demoLogin: { limit: 20, window: "15 m" },
  authenticatedApi: { limit: 120, window: "1 m" },
  generalApi: { limit: 300, window: "1 m" },
  demoMutation: { limit: 60, window: "1 m" },
} as const;

export type RateLimitPolicy = keyof typeof RATE_LIMIT_POLICIES;

export interface RateLimitResult {
  success: boolean;
  limit: number;
  remaining: number;
  reset: number;
}

export interface RateLimitInstance {
  limit(identifier: string): Promise<RateLimitResult>;
}

export type RateLimitInstances = Record<RateLimitPolicy, RateLimitInstance>;
export type RateLimitCheck = (
  policy: RateLimitPolicy,
  identifier: string
) => Promise<RateLimitResult>;

export class RateLimitConfigurationError extends Error {
  constructor() {
    super("Upstash rate-limit configuration is unavailable.");
    this.name = "RateLimitConfigurationError";
  }
}

export function validateRateLimitConfiguration(
  environment: Record<string, string | undefined>,
  production: boolean
): boolean {
  const url = environment.UPSTASH_REDIS_REST_URL;
  const token = environment.UPSTASH_REDIS_REST_TOKEN;
  const configured = Boolean(url?.trim() && token?.trim());
  if (production && !configured) throw new RateLimitConfigurationError();
  return configured;
}

async function hashIdentifier(identifier: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(identifier)
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0")
  ).join("");
}

export function createRateLimitService(instances: RateLimitInstances): RateLimitCheck {
  return async (policy, identifier) =>
    instances[policy].limit(await hashIdentifier(identifier));
}

export interface ClientIpOptions {
  production: boolean;
  netlify: boolean;
}

function validIpv4(value: string): boolean {
  const parts = value.split(".");
  return parts.length === 4 &&
    parts.every((part) =>
      /^\d{1,3}$/.test(part) &&
      Number(part) >= 0 &&
      Number(part) <= 255 &&
      String(Number(part)) === part
    );
}

function validIpv6(value: string): boolean {
  if (!value.includes(":")) return false;
  if (!/^[0-9a-fA-F:.]+$/.test(value)) return false;
  const doubleColonCount = value.split("::").length - 1;
  if (doubleColonCount > 1) return false;

  const [leftText, rightText] = doubleColonCount
    ? value.split("::")
    : [value, ""];
  const left = leftText ? leftText.split(":") : [];
  const right = rightText ? rightText.split(":") : [];
  const allParts = [...left, ...right];
  if (allParts.some((part) =>
    part.includes(".")
      ? !validIpv4(part)
      : !/^[0-9a-fA-F]{1,4}$/.test(part)
  )) return false;

  if (allParts.length > 8) return false;
  if (doubleColonCount === 0) return allParts.length === 8;
  return allParts.length < 8;
}

function validIp(value: string | null): string | null {
  if (!value || value.trim() !== value) return null;
  return validIpv4(value) || validIpv6(value) ? value : null;
}

export function getClientIp(
  request: Pick<Request, "headers">,
  options: ClientIpOptions
): string | null {
  if (options.netlify) {
    return validIp(request.headers.get("x-nf-client-connection-ip"));
  }
  if (options.production) return null;

  const forwardedIp = request.headers.get("x-forwarded-for")?.split(",", 1)[0]?.trim();
  return validIp(forwardedIp ?? null) ?? "127.0.0.1";
}

function createUpstashLimiters(client: Redis): RateLimitInstances {
  return {
    login: new Ratelimit({
      redis: client,
      limiter: Ratelimit.slidingWindow(
        RATE_LIMIT_POLICIES.login.limit,
        RATE_LIMIT_POLICIES.login.window
      ),
      prefix: "prms:rate-limit:login",
      ephemeralCache: false,
    }),
    demoLogin: new Ratelimit({
      redis: client,
      limiter: Ratelimit.slidingWindow(
        RATE_LIMIT_POLICIES.demoLogin.limit,
        RATE_LIMIT_POLICIES.demoLogin.window
      ),
      prefix: "prms:rate-limit:demo-login",
      ephemeralCache: false,
    }),
    authenticatedApi: new Ratelimit({
      redis: client,
      limiter: Ratelimit.slidingWindow(
        RATE_LIMIT_POLICIES.authenticatedApi.limit,
        RATE_LIMIT_POLICIES.authenticatedApi.window
      ),
      prefix: "prms:rate-limit:authenticated-api",
      ephemeralCache: false,
    }),
    generalApi: new Ratelimit({
      redis: client,
      limiter: Ratelimit.slidingWindow(
        RATE_LIMIT_POLICIES.generalApi.limit,
        RATE_LIMIT_POLICIES.generalApi.window
      ),
      prefix: "prms:rate-limit:general-api",
      ephemeralCache: false,
    }),
    demoMutation: new Ratelimit({
      redis: client,
      limiter: Ratelimit.slidingWindow(
        RATE_LIMIT_POLICIES.demoMutation.limit,
        RATE_LIMIT_POLICIES.demoMutation.window
      ),
      prefix: "prms:rate-limit:demo-mutation",
      ephemeralCache: false,
    }),
  };
}

let configuredRateLimit: RateLimitCheck | null | undefined;

function getConfiguredRateLimit(): RateLimitCheck | null {
  if (configuredRateLimit) return configuredRateLimit;
  const redis = getRedisClient(process.env);
  configuredRateLimit = redis
    ? createRateLimitService(createUpstashLimiters(redis))
    : null;
  return configuredRateLimit;
}

export function resetRateLimitForTests(): void {
  configuredRateLimit = undefined;
}

export async function checkRateLimit(
  policy: RateLimitPolicy,
  identifier: string
): Promise<RateLimitResult> {
  validateRateLimitConfiguration(process.env, process.env.NODE_ENV === "production");
  const rateLimit = getConfiguredRateLimit();
  if (!rateLimit) throw new RateLimitConfigurationError();
  return rateLimit(policy, identifier);
}

const DEMO_RESET_LOCK_KEY = "prms:demo:reset-lock";
const releaseLockScript =
  "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) else return 0 end";
const acquireResetLockScript =
  "if redis.call('SET', KEYS[1], ARGV[1], 'NX', 'EX', ARGV[2]) then return 1 else return 0 end";

function requireRedis(): Redis {
  const redis = getRedisClient(process.env);
  if (!redis) throw new RateLimitConfigurationError();
  return redis;
}

export async function isDemoResetLocked(): Promise<boolean> {
  const lockToken = await requireRedis().get<string>(DEMO_RESET_LOCK_KEY);
  return lockToken !== null;
}

export async function acquireDemoResetLock(
  token: string,
  ttlSeconds = 900
): Promise<boolean> {
  const client = requireRedis();
  const result = await client.eval<unknown[], number>(
    acquireResetLockScript,
    [DEMO_RESET_LOCK_KEY],
    [token, String(ttlSeconds)]
  );
  return result === 1;
}

export async function releaseDemoResetLock(token: string): Promise<void> {
  const removed = await requireRedis().eval<unknown[], number>(
    releaseLockScript,
    [DEMO_RESET_LOCK_KEY],
    [token]
  );
  if (removed !== 1) {
    throw new Error("The demo reset lock was not held by this run.");
  }
}

export function getRateLimitHeaders(
  result: Pick<RateLimitResult, "limit" | "remaining" | "reset">,
  now = Date.now()
): Headers {
  const retryAfter = Math.max(0, Math.ceil((result.reset - now) / 1000));
  return new Headers({
    "Retry-After": String(retryAfter),
    "X-RateLimit-Limit": String(result.limit),
    "X-RateLimit-Remaining": String(Math.max(0, result.remaining)),
    "X-RateLimit-Reset": String(result.reset),
  });
}
