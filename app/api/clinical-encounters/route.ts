import { withDemoWriterPermit } from "@/lib/demoWriterPermit";
import { NextRequest, NextResponse } from "next/server";
import {
  authenticateClinicalEncounterRequest,
  authorizeClinicalEncounterRole,
  CLINICAL_ENCOUNTER_CREATE_ROLES,
  CLINICAL_ENCOUNTER_READ_ROLES,
} from "@/lib/clinicalEncounterAuthorization";
import {
  createClinicalEncounter,
  getClinicalEncounters,
  ClinicalEncounterFailureReason,
} from "@/services/clinicalEncounterService";
import {
  ClinicalEncounterListQuerySchema,
} from "@/types/clinicalEncounter";
import { errorResponse, isMalformedJsonError, successResponse } from "@/utils/apiResponse";

const FAILURE_STATUS: Record<ClinicalEncounterFailureReason, number> = {
  VALIDATION: 400,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  MIGRATION_REQUIRED: 503,
  SERVER_ERROR: 500,
};

export async function GET(request: NextRequest): Promise<NextResponse> {
  const authentication = await authenticateClinicalEncounterRequest(request);
  if (!authentication.authorized) return authentication.response;

  const authorizationError = authorizeClinicalEncounterRole(
    authentication.actor.role,
    CLINICAL_ENCOUNTER_READ_ROLES
  );
  if (authorizationError) return authorizationError;

  const query = Object.fromEntries(new URL(request.url).searchParams.entries());
  const parsedQuery = ClinicalEncounterListQuerySchema.safeParse(query);
  if (!parsedQuery.success) {
    return errorResponse("Invalid encounter search parameters.", 400);
  }

  const result = await getClinicalEncounters(
    authentication.actor,
    parsedQuery.data.patientId
  );
  if (!result.success) {
    return errorResponse(result.message, FAILURE_STATUS[result.reason], result.fieldErrors);
  }

  return successResponse("Encounters retrieved successfully.", {
    encounters: result.encounters,
  });
}

async function post(request: NextRequest): Promise<NextResponse> {
  const authentication = await authenticateClinicalEncounterRequest(request);
  if (!authentication.authorized) return authentication.response;

  const authorizationError = authorizeClinicalEncounterRole(
    authentication.actor.role,
    CLINICAL_ENCOUNTER_CREATE_ROLES
  );
  if (authorizationError) return authorizationError;

  try {
    const body: unknown = await request.json();
    const result = await createClinicalEncounter(body, authentication.actor);
    if (!result.success) {
      return errorResponse(
        result.message,
        FAILURE_STATUS[result.reason],
        result.fieldErrors
      );
    }

    return successResponse(
      "Encounter created successfully.",
      { encounter: result.encounter },
      201
    );
  } catch (error) {
    if (isMalformedJsonError(error)) {
      return errorResponse("Request body must be valid JSON.", 400);
    }
    console.error("[POST /api/clinical-encounters]", error);
    return errorResponse("Unable to create the encounter.", 500);
  }
}

export const POST = withDemoWriterPermit(post);
