import { withDemoWriterPermit } from "@/lib/demoWriterPermit";
import { NextRequest, NextResponse } from "next/server";
import {
  authenticateAppointmentRequest,
  authorizeAppointmentRole,
} from "@/lib/appointmentAuthorization";
import {
  createAppointment,
  getAppointments,
} from "@/services/appointmentService";
import { AppointmentListQuerySchema } from "@/types/appointment";
import {
  errorResponse,
  isMalformedJsonError,
  successResponse,
} from "@/utils/apiResponse";
import { appointmentFailureResponse } from "@/utils/appointmentApiResponse";

function getUniqueQuery(request: NextRequest): Record<string, string> | null {
  const query: Record<string, string> = {};
  for (const [key, value] of request.nextUrl.searchParams.entries()) {
    if (key in query) return null;
    query[key] = value;
  }
  return query;
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  const authentication = await authenticateAppointmentRequest(request, "list");
  if (!authentication.authorized) return authentication.response;
  const roleError = authorizeAppointmentRole(authentication.actor.role, "list");
  if (roleError) return roleError;

  const rawQuery = getUniqueQuery(request);
  if (!rawQuery) return errorResponse("Duplicate search parameters are not allowed.", 400);
  const parsedQuery = AppointmentListQuerySchema.safeParse(rawQuery);
  if (!parsedQuery.success) {
    return errorResponse("Invalid appointment search parameters.", 400);
  }

  const result = await getAppointments(authentication.actor, parsedQuery.data);
  if (!result.success) return appointmentFailureResponse(result);
  return successResponse("Appointments retrieved.", {
    appointments: result.appointments,
  });
}

async function post(request: NextRequest): Promise<NextResponse> {
  const authentication = await authenticateAppointmentRequest(request, "create");
  if (!authentication.authorized) return authentication.response;
  const roleError = authorizeAppointmentRole(authentication.actor.role, "create");
  if (roleError) return roleError;

  try {
    const body: unknown = await request.json();
    const result = await createAppointment(body, authentication.actor);
    if (!result.success) return appointmentFailureResponse(result);
    return successResponse(
      "Appointment created.",
      { appointment: result.appointment },
      201
    );
  } catch (error) {
    if (isMalformedJsonError(error)) {
      return errorResponse("Request body must be valid JSON.", 400);
    }
    console.error("[POST /api/appointments]", error);
    return errorResponse("Unable to create the appointment.", 500);
  }
}

export const POST = withDemoWriterPermit(post);
