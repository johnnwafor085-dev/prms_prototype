import { withDemoWriterPermit } from "@/lib/demoWriterPermit";
import { NextRequest, NextResponse } from "next/server";
import {
  authenticateClinicalEncounterRequest,
  authorizeClinicalEncounterRole,
  CLINICAL_RECORD_WRITE_ROLES,
} from "@/lib/clinicalEncounterAuthorization";
import {
  clinicalFailureResponse,
  readClinicalRequestBody,
} from "@/lib/clinicalEncounterHttp";
import { updateDiagnosis } from "@/services/clinicalRecordService";
import { errorResponse, successResponse } from "@/utils/apiResponse";

interface RouteContext {
  params: Promise<{ encounterId: string; diagnosisId: string }>;
}

async function patch(
  request: NextRequest,
  { params }: RouteContext
): Promise<NextResponse> {
  const authentication = await authenticateClinicalEncounterRequest(request);
  if (!authentication.authorized) return authentication.response;
  const authorizationError = authorizeClinicalEncounterRole(
    authentication.actor.role,
    CLINICAL_RECORD_WRITE_ROLES
  );
  if (authorizationError) return authorizationError;

  try {
    const body = await readClinicalRequestBody(request);
    if (!body.success) return body.response;
    const { encounterId, diagnosisId } = await params;
    const result = await updateDiagnosis(
      encounterId,
      diagnosisId,
      body.body,
      authentication.actor
    );
    if (!result.success) return clinicalFailureResponse(result);
    return successResponse("Diagnosis updated successfully.", {
      record: result.record,
    });
  } catch (error) {
    console.error("[PATCH /api/clinical-encounters/[encounterId]/diagnoses/[diagnosisId]]", error);
    return errorResponse("Unable to update diagnosis.", 500);
  }
}

export const PATCH = withDemoWriterPermit(patch);
