import { NextResponse } from "next/server";
import { errorResponse } from "@/utils/apiResponse";

const STATUS_BY_REASON = {
  VALIDATION: 400,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  SERVER_ERROR: 500,
} as const;

interface ServiceFailure {
  success: false;
  reason: keyof typeof STATUS_BY_REASON;
  message: string;
  fieldErrors?: Record<string, string[]>;
}

export function sprint8FailureResponse(failure: ServiceFailure): NextResponse {
  return errorResponse(
    failure.message,
    STATUS_BY_REASON[failure.reason],
    failure.fieldErrors
  );
}

export function sprint8ServerError(
  tag: string,
  message: string,
  error: unknown
): NextResponse {
  console.error(tag, error);
  return errorResponse(message, 500);
}

export async function readSprint8Body(
  request: Request
): Promise<{ success: true; body: unknown } | { success: false; response: NextResponse }> {
  try {
    return { success: true, body: await request.json() };
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "name" in error &&
      error.name === "SyntaxError"
    ) {
      return {
        success: false,
        response: errorResponse("Request body must be valid JSON.", 400),
      };
    }
    throw error;
  }
}
