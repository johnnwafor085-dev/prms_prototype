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
import { appendClinicalAmendment } from "@/services/clinicalRecordService";
import { errorResponse, successResponse } from "@/utils/apiResponse";

interface RouteContext {
  params: Promise<{ encounterId: string }>;
}

async function post(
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
    const { encounterId } = await params;
    const result = await appendClinicalAmendment(
      encounterId,
      body.body,
      authentication.actor
    );
    if (!result.success) return clinicalFailureResponse(result);
    return successResponse("Clinical amendment appended successfully.", {
      record: result.record,
    }, 201);
  } catch (error) {
    console.error("[POST /api/clinical-encounters/[encounterId]/amendments]", error);
    return errorResponse("Unable to append clinical amendment.", 500);
  }
}

export const POST = withDemoWriterPermit(post);
