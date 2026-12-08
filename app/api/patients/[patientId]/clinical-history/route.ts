import { NextRequest, NextResponse } from "next/server";
import {
  authenticateClinicalEncounterRequest,
  authorizeClinicalEncounterRole,
  CLINICAL_RECORD_READ_ROLES,
} from "@/lib/clinicalEncounterAuthorization";
import { clinicalFailureResponse } from "@/lib/clinicalEncounterHttp";
import { getPatientClinicalHistory } from "@/services/clinicalRecordService";
import { successResponse } from "@/utils/apiResponse";

interface RouteContext {
  params: Promise<{ patientId: string }>;
}

export async function GET(
  request: NextRequest,
  { params }: RouteContext
): Promise<NextResponse> {
  const authentication = await authenticateClinicalEncounterRequest(request);
  if (!authentication.authorized) return authentication.response;
  const authorizationError = authorizeClinicalEncounterRole(
    authentication.actor.role,
    CLINICAL_RECORD_READ_ROLES
  );
  if (authorizationError) return authorizationError;

  const { patientId } = await params;
  const result = await getPatientClinicalHistory(
    patientId,
    authentication.actor
  );
  if (!result.success) return clinicalFailureResponse(result);
  return successResponse("Clinical history retrieved successfully.", {
    history: result.history,
  });
}
