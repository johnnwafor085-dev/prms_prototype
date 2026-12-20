import { withDemoWriterPermit } from "@/lib/demoWriterPermit";
import { NextRequest, NextResponse } from "next/server";
import {
  authenticateAppointmentRequest,
  authorizeAppointmentRole,
} from "@/lib/appointmentAuthorization";
import { cancelAppointment } from "@/services/appointmentService";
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
  const authentication = await authenticateAppointmentRequest(request, "cancel");
  if (!authentication.authorized) return authentication.response;
  const roleError = authorizeAppointmentRole(authentication.actor.role, "cancel");
  if (roleError) return roleError;

  try {
    const body: unknown = await request.json();
    const { appointmentId } = await context.params;
    const result = await cancelAppointment(
      appointmentId,
      body,
      authentication.actor
    );
    if (!result.success) return appointmentFailureResponse(result);
    return successResponse("Appointment cancelled.", {
      appointment: result.appointment,
    });
  } catch (error) {
    if (isMalformedJsonError(error)) {
      return errorResponse("Request body must be valid JSON.", 400);
    }
    console.error("[PATCH /api/appointments/[appointmentId]/cancel]", error);
    return errorResponse("Unable to cancel the appointment.", 500);
  }
}

export const PATCH = withDemoWriterPermit(patch);
