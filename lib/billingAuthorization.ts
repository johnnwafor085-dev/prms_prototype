import { NextRequest, NextResponse } from "next/server";
import { extractTokenFromCookie, verifyToken } from "@/lib/jwt";
import { getCurrentUser, CurrentUser } from "@/lib/currentUser";
import { UserRole } from "@/types";
import { errorResponse } from "@/utils/apiResponse";

export type BillingAuthentication =
  | { authorized: true; actor: CurrentUser }
  | { authorized: false; response: NextResponse };

export async function authenticateBillingRequest(
  request: NextRequest
): Promise<BillingAuthentication> {
  const token = extractTokenFromCookie(request.headers.get("cookie"));
  if (!token) {
    return { authorized: false, response: errorResponse("Authentication is required.", 401) };
  }
  const verification = await verifyToken(token);
  if (!verification.valid) {
    return { authorized: false, response: errorResponse("Authentication is required.", 401) };
  }
  const actor = await getCurrentUser(verification.payload.userId);
  if (!actor) {
    return { authorized: false, response: errorResponse("Authentication is required.", 401) };
  }
  return { authorized: true, actor };
}

export function requireBillingRole(
  actor: CurrentUser,
  allowed: readonly UserRole[]
): NextResponse | null {
  if (allowed.includes(actor.role)) return null;
  return errorResponse("You are not authorized to perform this operation.", 403);
}
