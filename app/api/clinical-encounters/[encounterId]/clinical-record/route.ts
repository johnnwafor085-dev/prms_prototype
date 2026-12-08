import { NextRequest, NextResponse } from "next/server";
import {
  authenticateClinicalEncounterRequest,
  authorizeClinicalEncounterRole,
  CLINICAL_RECORD_READ_ROLES,
} from "@/lib/clinicalEncounterAuthorization";
import { clinicalFailureResponse } from "@/lib/clinicalEncounterHttp";
import { getClinicalRecord } from "@/services/clinicalRecordService";
import { successResponse } from "@/utils/apiResponse";

interface RouteContext {
  params: Promise<{ encounterId: string }>;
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

  const { encounterId } = await params;
  const result = await getClinicalRecord(encounterId, authentication.actor);
  if (!result.success) return clinicalFailureResponse(result);
  return successResponse("Clinical record retrieved successfully.", {
    record: result.record,
  });
}
