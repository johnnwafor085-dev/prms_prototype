import { NextRequest, NextResponse } from "next/server";
import { ClinicalEncounterFailureReason } from "@/services/clinicalEncounterService";
import { errorResponse, isMalformedJsonError } from "@/utils/apiResponse";

const FAILURE_STATUS: Record<ClinicalEncounterFailureReason, number> = {
  VALIDATION: 400,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  MIGRATION_REQUIRED: 503,
  SERVER_ERROR: 500,
};

export async function readClinicalRequestBody(
  request: NextRequest
): Promise<{ success: true; body: unknown } | { success: false; response: NextResponse }> {
  try {
    return { success: true, body: await request.json() };
  } catch (error) {
    if (isMalformedJsonError(error)) {
      return {
        success: false,
        response: errorResponse("Request body must be valid JSON.", 400),
      };
    }
    throw error;
  }
}

export function clinicalFailureResponse(result: {
  reason: ClinicalEncounterFailureReason;
  message: string;
  fieldErrors?: Record<string, string[]>;
}): NextResponse {
  return errorResponse(
    result.message,
    FAILURE_STATUS[result.reason],
    result.fieldErrors
  );
}
