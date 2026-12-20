/**
 * lib/mongodb.ts
 *
 * Reusable MongoDB connection utility using Mongoose.
 *
 * WHY THIS FILE EXISTS:
 * Next.js runs in a serverless/edge environment where each API route
 * invocation may spin up a new module instance. Without connection
 * caching, every request would open a new MongoDB connection,
 * exhausting the connection pool rapidly.
 *
 * SOLUTION:
 * Store the Mongoose connection promise on the Node.js `global` object.
 * On subsequent calls, reuse the cached promise instead of reconnecting.
 *
 * This pattern is the standard recommendation for Next.js + Mongoose.
 */

import mongoose, { Mongoose } from "mongoose";
import {
  assertDemoConnectedDatabase,
  assertDemoDatabaseTarget,
  assertDemoDatabaseUri,
  isDemoMode,
  runtimeMongoUriVariable,
} from "@/lib/demoMode";

export function validateMongoUri(
  uri: string | undefined,
  variableName = "MONGODB_URI"
): string {
  if (!uri || uri.trim() !== uri) {
    throw new Error(`${variableName} must be set to a valid MongoDB connection URI.`);
  }
  const match = /^(mongodb(?:\+srv)?:\/\/)([^/?#]+)(?:\/[^?#]*)?(?:\?[^#]*)?$/i.exec(uri);
  const authority = match?.[2];
  const host = authority?.slice(authority.lastIndexOf("@") + 1);
  if (!match || !host || /\s/.test(host)) {
    throw new Error(`${variableName} must be a valid mongodb:// or mongodb+srv:// URI.`);
  }
  let parsed: URL;
  try {
    parsed = new URL(uri);
  } catch {
    throw new Error(`${variableName} must be a valid mongodb:// or mongodb+srv:// URI.`);
  }
  if (!parsed.hostname) {
    throw new Error(`${variableName} must include a MongoDB host.`);
  }
  if (
    parsed.protocol === "mongodb+srv:" &&
    (host.includes(",") || parsed.port)
  ) {
    throw new Error(`${variableName} uses an invalid MongoDB SRV host.`);
  }
  return uri;
}

const MONGODB_URI_VARIABLE = runtimeMongoUriVariable();
const MONGODB_URI = validateMongoUri(
  process.env[MONGODB_URI_VARIABLE],
  MONGODB_URI_VARIABLE
);

/**
 * Extend the Node.js global type to include our mongoose cache.
 * This prevents TypeScript from complaining about a non-standard
 * property on `global`.
 */
declare global {
  var mongooseCache: MongooseCache | undefined;
}

/** Shape of the connection cache stored on `global`. */
interface MongooseCache {
  conn: Mongoose | null;
  promise: Promise<Mongoose> | null;
}

// Initialise the cache if it does not exist yet.
const cache: MongooseCache = global.mongooseCache ?? { conn: null, promise: null };
global.mongooseCache = cache;

/**
 * connectToDatabase
 *
 * Establishes (or reuses) a Mongoose connection to MongoDB.
 * Call this at the top of every Route Handler or server action
 * that needs database access.
 *
 * @returns A resolved Mongoose instance.
 */
export async function connectToDatabase(): Promise<Mongoose> {
  if (isDemoMode()) {
    assertDemoDatabaseUri(MONGODB_URI);
  }

  // Return existing connection if available.
  if (cache.conn) {
    if (isDemoMode()) {
      assertDemoConnectedDatabase(cache.conn.connection.name);
    }
    return cache.conn;
  }

  // If no pending promise, create one.
  if (!cache.promise) {
    cache.promise = mongoose.connect(MONGODB_URI, {
      bufferCommands: false, // Fail fast — do not queue operations if disconnected.
    });
  }

  // Await the connection and cache the result.
  cache.conn = await cache.promise;
  if (isDemoMode()) {
    assertDemoDatabaseTarget(MONGODB_URI, cache.conn.connection.name);
  }
  return cache.conn;
}