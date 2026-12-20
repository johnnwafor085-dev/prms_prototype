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
import { updatePrescription } from "@/services/clinicalRecordService";
import { errorResponse, successResponse } from "@/utils/apiResponse";

interface RouteContext {
  params: Promise<{ encounterId: string; prescriptionId: string }>;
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
    const { encounterId, prescriptionId } = await params;
    const result = await updatePrescription(
      encounterId,
      prescriptionId,
      body.body,
      authentication.actor
    );
    if (!result.success) return clinicalFailureResponse(result);
    return successResponse("Prescription updated successfully.", {
      record: result.record,
    });
  } catch (error) {
    console.error(
      "[PATCH /api/clinical-encounters/[encounterId]/prescriptions/[prescriptionId]]",
      error
    );
    return errorResponse("Unable to update prescription.", 500);
  }
}

export const PATCH = withDemoWriterPermit(patch);
