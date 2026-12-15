import { Redis } from "@upstash/redis";

function hasRedisConfiguration(
  environment: Record<string, string | undefined> = process.env
): boolean {
  return Boolean(
    environment.UPSTASH_REDIS_REST_URL?.trim() &&
    environment.UPSTASH_REDIS_REST_TOKEN?.trim()
  );
}

export const redis: Redis | null = hasRedisConfiguration()
  ? Redis.fromEnv()
  : null;
