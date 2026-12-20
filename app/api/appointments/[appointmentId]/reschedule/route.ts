import { withDemoWriterPermit } from "@/lib/demoWriterPermit";
import { NextRequest, NextResponse } from "next/server";
import {
  authenticateAppointmentRequest,
  authorizeAppointmentRole,
} from "@/lib/appointmentAuthorization";
import { rescheduleAppointment } from "@/services/appointmentService";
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
  const authentication = await authenticateAppointmentRequest(request, "reschedule");
  if (!authentication.authorized) return authentication.response;
  const roleError = authorizeAppointmentRole(
    authentication.actor.role,
    "reschedule"
  );
  if (roleError) return roleError;

  try {
    const body: unknown = await request.json();
    const { appointmentId } = await context.params;
    const result = await rescheduleAppointment(
      appointmentId,
      body,
      authentication.actor
    );
    if (!result.success) return appointmentFailureResponse(result);
    return successResponse("Appointment rescheduled.", {
      appointment: result.appointment,
    });
  } catch (error) {
    if (isMalformedJsonError(error)) {
      return errorResponse("Request body must be valid JSON.", 400);
    }
    console.error("[PATCH /api/appointments/[appointmentId]/reschedule]", error);
    return errorResponse("Unable to reschedule the appointment.", 500);
  }
}

export const PATCH = withDemoWriterPermit(patch);
