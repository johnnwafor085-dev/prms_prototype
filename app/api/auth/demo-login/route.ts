import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { loginAsDemoRole } from "@/services/demoAuthService";
import { isDemoMode } from "@/lib/demoMode";
import { AUTH_COOKIE_OPTIONS } from "@/lib/authCookie";
import { AUTH_COOKIE_NAME } from "@/utils/constants";
import { errorResponse, successResponse } from "@/utils/apiResponse";
import { UserRole } from "@/types";

const DemoLoginSchema = z.object({
  role: z.enum(UserRole),
}).strict();

export async function POST(request: NextRequest): Promise<NextResponse> {
  if (!isDemoMode()) {
    return errorResponse("Demo sign-in is unavailable.", 404);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorResponse("Request body must be valid JSON.", 400);
  }

  const parsed = DemoLoginSchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse("Select one of the available demo roles.", 400);
  }

  try {
    const result = await loginAsDemoRole(parsed.data.role);
    if (!result.success) return errorResponse(result.message, 503);

    const response = successResponse("Demo sign-in successful.", null);
    response.cookies.set(AUTH_COOKIE_NAME, result.token, AUTH_COOKIE_OPTIONS);
    return response;
  } catch {
    return errorResponse("Demo sign-in is temporarily unavailable.", 503);
  }
}
