import { withDemoWriterPermit } from "@/lib/demoWriterPermit";
import { NextRequest, NextResponse } from "next/server";
import {
  authenticateClinicalEncounterRequest,
  authorizeClinicalEncounterRole,
  CLINICAL_ENCOUNTER_READ_ROLES,
  CLINICAL_ENCOUNTER_UPDATE_ROLES,
} from "@/lib/clinicalEncounterAuthorization";
import {
  ClinicalEncounterFailureReason,
  getClinicalEncounter,
  updateClinicalEncounter,
} from "@/services/clinicalEncounterService";
import { errorResponse, isMalformedJsonError, successResponse } from "@/utils/apiResponse";

interface RouteContext {
  params: Promise<{ encounterId: string }>;
}

const FAILURE_STATUS: Record<ClinicalEncounterFailureReason, number> = {
  VALIDATION: 400,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  MIGRATION_REQUIRED: 503,
  SERVER_ERROR: 500,
};

export async function GET(
  request: NextRequest,
  { params }: RouteContext
): Promise<NextResponse> {
  const authentication = await authenticateClinicalEncounterRequest(request);
  if (!authentication.authorized) return authentication.response;

  const authorizationError = authorizeClinicalEncounterRole(
    authentication.actor.role,
    CLINICAL_ENCOUNTER_READ_ROLES
  );
  if (authorizationError) return authorizationError;

  const { encounterId } = await params;
  const result = await getClinicalEncounter(encounterId, authentication.actor);
  if (!result.success) {
    return errorResponse(result.message, FAILURE_STATUS[result.reason], result.fieldErrors);
  }

  return successResponse("Encounter retrieved successfully.", {
    encounter: result.encounter,
  });
}

async function put(
  request: NextRequest,
  { params }: RouteContext
): Promise<NextResponse> {
  const authentication = await authenticateClinicalEncounterRequest(request);
  if (!authentication.authorized) return authentication.response;

  const authorizationError = authorizeClinicalEncounterRole(
    authentication.actor.role,
    CLINICAL_ENCOUNTER_UPDATE_ROLES
  );
  if (authorizationError) return authorizationError;

  try {
    const { encounterId } = await params;
    const body: unknown = await request.json();
    const result = await updateClinicalEncounter(
      encounterId,
      body,
      authentication.actor
    );
    if (!result.success) {
      return errorResponse(
        result.message,
        FAILURE_STATUS[result.reason],
        result.fieldErrors
      );
    }

    return successResponse("Encounter updated successfully.", {
      encounter: result.encounter,
    });
  } catch (error) {
    if (isMalformedJsonError(error)) {
      return errorResponse("Request body must be valid JSON.", 400);
    }
    console.error("[PUT /api/clinical-encounters/[encounterId]]", error);
    return errorResponse("Unable to update the encounter.", 500);
  }
}

export const PUT = withDemoWriterPermit(put);
