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
import { updateConsultationNote } from "@/services/clinicalRecordService";
import { errorResponse, successResponse } from "@/utils/apiResponse";

interface RouteContext {
  params: Promise<{ encounterId: string; noteId: string }>;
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
    const { encounterId, noteId } = await params;
    const result = await updateConsultationNote(
      encounterId,
      noteId,
      body.body,
      authentication.actor
    );
    if (!result.success) return clinicalFailureResponse(result);
    return successResponse("Consultation note updated successfully.", {
      record: result.record,
    });
  } catch (error) {
    console.error("[PATCH /api/clinical-encounters/[encounterId]/consultation-notes/[noteId]]", error);
    return errorResponse("Unable to update consultation note.", 500);
  }
}

export const PATCH = withDemoWriterPermit(patch);
