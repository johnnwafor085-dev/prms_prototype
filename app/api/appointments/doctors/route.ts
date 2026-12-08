import { NextRequest, NextResponse } from "next/server";
import {
  authenticateAppointmentRequest,
  authorizeAppointmentRole,
} from "@/lib/appointmentAuthorization";
import { getAssignableDoctors } from "@/services/appointmentService";
import { successResponse } from "@/utils/apiResponse";
import { appointmentFailureResponse } from "@/utils/appointmentApiResponse";

export async function GET(request: NextRequest): Promise<NextResponse> {
  const authentication = await authenticateAppointmentRequest(request, "listDoctors");
  if (!authentication.authorized) return authentication.response;
  const roleError = authorizeAppointmentRole(
    authentication.actor.role,
    "listDoctors"
  );
  if (roleError) return roleError;

  const result = await getAssignableDoctors(authentication.actor);
  if (!result.success) return appointmentFailureResponse(result);
  return successResponse("Doctor options retrieved.", { doctors: result.doctors });
}
