import { NextResponse } from "next/server";
import { AppointmentFailure } from "@/services/appointmentService";
import { errorResponse } from "@/utils/apiResponse";

const FAILURE_STATUS = {
  VALIDATION: 400,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  SERVER_ERROR: 500,
} as const;

export function appointmentFailureResponse(
  failure: AppointmentFailure
): NextResponse {
  return errorResponse(
    failure.message,
    FAILURE_STATUS[failure.reason],
    failure.fieldErrors
  );
}
