import { NextRequest, NextResponse } from "next/server";
import { extractTokenFromCookie, verifyToken } from "@/lib/jwt";
import { CurrentUser, getCurrentUser } from "@/lib/currentUser";
import { UserRole } from "@/types";
import { errorResponse } from "@/utils/apiResponse";

export type Sprint8Authentication =
  | { authorized: true; actor: CurrentUser }
  | { authorized: false; response: NextResponse };

export async function authenticateSprint8Request(
  request: NextRequest
): Promise<Sprint8Authentication> {
  const token = extractTokenFromCookie(request.headers.get("cookie"));
  if (!token) {
    return {
      authorized: false,
      response: errorResponse("Authentication is required.", 401),
    };
  }
  const verification = await verifyToken(token);
  if (!verification.valid) {
    return {
      authorized: false,
      response: errorResponse("Authentication is required.", 401),
    };
  }
  const actor = await getCurrentUser(verification.payload.userId);
  if (!actor) {
    return {
      authorized: false,
      response: errorResponse("Authentication is required.", 401),
    };
  }
  return { authorized: true, actor };
}

export function requireSprint8Role(
  actor: CurrentUser,
  allowed: readonly UserRole[]
): NextResponse | null {
  if (allowed.includes(actor.role)) return null;
  return errorResponse("You are not authorized to perform this operation.", 403);
}
