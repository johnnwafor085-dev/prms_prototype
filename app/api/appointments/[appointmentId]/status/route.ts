import { withDemoWriterPermit } from "@/lib/demoWriterPermit";
import { NextRequest, NextResponse } from "next/server";
import {
  authenticateAppointmentRequest,
  authorizeAppointmentRole,
} from "@/lib/appointmentAuthorization";
import { updateAppointmentStatus } from "@/services/appointmentService";
import {
  errorResponse,
  isMalformedJsonError,
  successResponse,
} from "@/utils/apiResponse";
import { appointmentFailureResponse } from "@/utils/appointmentApiResponse";

interface RouteContext {
  params: Promise<{ appointmentId: string }>;
}

async function patch(
  request: NextRequest,
  context: RouteContext
): Promise<NextResponse> {
  const authentication = await authenticateAppointmentRequest(request, "updateStatus");
  if (!authentication.authorized) return authentication.response;
  const roleError = authorizeAppointmentRole(
    authentication.actor.role,
    "updateStatus"
  );
  if (roleError) return roleError;

  try {
    const body: unknown = await request.json();
    const { appointmentId } = await context.params;
    const result = await updateAppointmentStatus(
      appointmentId,
      body,
      authentication.actor
    );
    if (!result.success) return appointmentFailureResponse(result);
    return successResponse("Appointment status updated.", {
      appointment: result.appointment,
    });
  } catch (error) {
    if (isMalformedJsonError(error)) {
      return errorResponse("Request body must be valid JSON.", 400);
    }
    console.error("[PATCH /api/appointments/[appointmentId]/status]", error);
    return errorResponse("Unable to update appointment status.", 500);
  }
}

export const PATCH = withDemoWriterPermit(patch);
