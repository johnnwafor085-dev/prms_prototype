import { Redis } from "@upstash/redis";

let redisClient: Redis | null | undefined;

export function getRedisClient(
  environment: Record<string, string | undefined> = process.env
): Redis | null {
  if (redisClient instanceof Redis) return redisClient;

  const url = environment.UPSTASH_REDIS_REST_URL?.trim();
  const token = environment.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (!url || !token) {
    redisClient = null;
    return null;
  }

  redisClient = new Redis({ url, token });
  return redisClient;
}

export function resetRedisClientForTests(): void {
  redisClient = undefined;
}
