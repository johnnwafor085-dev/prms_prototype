import { withDemoWriterPermit } from "@/lib/demoWriterPermit";
/**
 * app/api/patients/route.ts
 *
 * POST /api/patients
 *
 * HTTP boundary layer for patient registration.
 */

import { NextRequest, NextResponse } from "next/server";
import { registerPatient }           from "@/services/patientService";
import { successResponse, errorResponse, toApiFieldErrors, isMalformedJsonError } from "@/utils/apiResponse";
import { IPatient } from "@/types/patient";
import {
  authenticatePatientRequest,
  PATIENT_CREATE_ROLES,
  verifyPatientRequestToken,
} from "@/lib/patientAuthorization";
import { PatientRegistrationSchema } from "@/types/patient";

interface PatientRegistrationResponseData {
  patient: Omit<IPatient, "_id">;
}

async function post(request: NextRequest): Promise<NextResponse> {
  const tokenAuth = await verifyPatientRequestToken(request);
  if (!tokenAuth.authenticated) return tokenAuth.response;

  try {
    const body: unknown = await request.json();
    const authentication = await authenticatePatientRequest(request, PATIENT_CREATE_ROLES);
    if (!authentication.authorized) return authentication.response;
    const parsedBody = PatientRegistrationSchema.safeParse(body);
    if (!parsedBody.success) {
      const fieldErrors = Object.fromEntries(
        parsedBody.error.issues
          .filter((issue) => typeof issue.path[0] === "string")
          .map((issue) => [issue.path[0], [issue.message]])
      );
      return errorResponse("Please correct the highlighted fields.", 400, fieldErrors);
    }

    const result = await registerPatient(parsedBody.data);

    if (!result.success) {
      const fieldErrors = toApiFieldErrors(result.fieldErrors);
      return errorResponse(result.message, 400, fieldErrors);
    }

    return successResponse<PatientRegistrationResponseData>(
      "Patient registered successfully.",
      { patient: result.patient },
      201
    );

  } catch (error) {
    if (isMalformedJsonError(error)) {
      return errorResponse("Request body must be valid JSON.", 400);
    }
    console.error("[POST /api/patients]", error);
    return errorResponse("An unexpected error occurred. Please try again.", 500);
  }
}

export const POST = withDemoWriterPermit(post);
