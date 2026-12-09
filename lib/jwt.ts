/**
 * lib/jwt.ts
 *
 * JWT utility — the single point of contact for all token operations.
 *
 * RESPONSIBILITIES:
 *   - Sign a JWT from a payload           → signToken()
 *   - Verify and decode an incoming JWT   → verifyToken()
 *   - Extract a token from a cookie string → extractTokenFromCookie()
 *
 * jose uses Web Crypto and supports token signing and verification in the
 * application runtime. Next.js Proxy now runs on Node.js.
 *
 * DESIGN NOTES:
 *   - jose is imported ONLY here, preserving the original
 *     dependency-isolation principle.
 *
 *   - signToken() and verifyToken() are now both async, since
 *     jose's API is Promise-based throughout — unlike jsonwebtoken,
 *     which was synchronous. Every call site was updated to await
 *     these functions (see authService.ts, proxy.ts, and
 *     app/(dashboard)/layout.tsx).
 *
 *   - The secret must be converted to a Uint8Array via
 *     new TextEncoder().encode(...) — jose does not accept a raw
 *     string secret the way jsonwebtoken did.
 *
 * CYCLOMATIC COMPLEXITY:
 *   signToken():               CC = 1  (no branching)
 *   verifyToken():              CC = 2  (one try/catch)
 *   extractTokenFromCookie():   CC = 2  (two conditionals)
 *
 *   These values are unchanged from the jsonwebtoken implementation
 *   — only the underlying library and async signature changed, not
 *   the control-flow shape.
 */

import { SignJWT, jwtVerify } from "jose";
import { JwtPayload, UserRole } from "@/types";
import { AUTH_COOKIE_NAME } from "@/utils/constants";
import { z } from "zod";

// ─── Environment Guard ────────────────────────────────────────────────────────

const JWT_SECRET_RAW = process.env.JWT_SECRET;

if (!JWT_SECRET_RAW) {
  throw new Error(
    "JWT_SECRET is not defined. Add it to your .env.local file."
  );
}

/**
 * jose requires the secret as a Uint8Array, not a raw string.
 * Encoded once here so every call to sign/verify reuses the
 * same encoded value rather than re-encoding on every request.
 */
const JWT_SECRET = new TextEncoder().encode(JWT_SECRET_RAW);

export function assertJwtSecretStrength(secret: Uint8Array, production: boolean): void {
  if (production && secret.byteLength < 32) {
    throw new Error("JWT_SECRET must be at least 32 bytes in production.");
  }
}

// ─── Constants ────────────────────────────────────────────────────────────────

/** Token lifetime. 8 hours covers a full clinical shift. */
const TOKEN_EXPIRY = "8h";

// ─── Token Signing ────────────────────────────────────────────────────────────

/**
 * signToken
 *
 * Creates a signed JWT from a JwtPayload using HS256.
 *
 * Now async (jose's SignJWT API is Promise-based), where the
 * jsonwebtoken version was synchronous. All call sites updated
 * accordingly.
 *
 * CC = 1 (no branching)
 *
 * @param payload - The data to embed in the token.
 * @returns A Promise resolving to a signed JWT string.
 */
export async function signToken(payload: JwtPayload): Promise<string> {
  assertJwtSecretStrength(JWT_SECRET, process.env.NODE_ENV === "production");
  return new SignJWT({ ...payload })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(TOKEN_EXPIRY)
    .sign(JWT_SECRET);
}

// ─── Token Verification ───────────────────────────────────────────────────────

export type TokenVerificationResult =
  | { valid: true; payload: JwtPayload }
  | { valid: false; payload: null };

/**
 * verifyToken
 *
 * Verifies the signature and expiry of a JWT string.
 * jose verifies the token signature and expiry using Web Crypto.
 *
 * CC = 2 (one try/catch decision point)
 *
 * @param token - The raw JWT string to verify.
 * @returns A Promise resolving to TokenVerificationResult.
 */
export async function verifyToken(token: string): Promise<TokenVerificationResult> {
  assertJwtSecretStrength(JWT_SECRET, process.env.NODE_ENV === "production");
  try {
    const { payload } = await jwtVerify(token, JWT_SECRET, {
      algorithms: ["HS256"],
    });

    const { userId, email, role } = payload;
    if (
      typeof userId !== "string" ||
      !/^[a-f\d]{24}$/i.test(userId) ||
      typeof email !== "string" ||
      !z.string().email().safeParse(email).success ||
      typeof role !== "string" ||
      !Object.values(UserRole).includes(role as UserRole)
    ) {
      return { valid: false, payload: null };
    }

    return {
      valid: true,
      payload: { userId, email, role: role as UserRole },
    };
  } catch {
    // Covers: expired tokens, bad signatures, malformed strings
    return { valid: false, payload: null };
  }
}

// ─── Cookie Extraction ────────────────────────────────────────────────────────

/**
 * extractTokenFromCookie
 *
 * Unchanged — pure string parsing, no cryptographic operations,
 * so this function does not perform cryptographic verification.
 *
 * CC = 2 (one conditional: found / not found)
 */
export function extractTokenFromCookie(cookieHeader: string | null): string | null {
  if (!cookieHeader) return null;

  const match = cookieHeader
    .split(";")
    .map((pair) => pair.trim())
    .find((pair) => pair.startsWith(`${AUTH_COOKIE_NAME}=`));

  if (!match) return null;

  return match.split("=")[1] ?? null;
}