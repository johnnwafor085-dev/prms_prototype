import { withDemoWriterPermit } from "@/lib/demoWriterPermit";
import { NextRequest, NextResponse } from "next/server";
import { authenticateSprint8Request, requireSprint8Role } from "@/lib/sprint8Authorization";
import { appendLaboratoryAmendment } from "@/services/laboratoryService";
import { UserRole } from "@/types";
import { successResponse } from "@/utils/apiResponse";
import { readSprint8Body, sprint8FailureResponse, sprint8ServerError } from "@/utils/sprint8ApiResponse";

interface RouteContext {
  params: Promise<{ requestId: string }>;
}

async function post(request: NextRequest, context: RouteContext): Promise<NextResponse> {
  const auth = await authenticateSprint8Request(request);
  if (!auth.authorized) return auth.response;
  const denied = requireSprint8Role(auth.actor, [UserRole.LABORATORY_TECHNICIAN]);
  if (denied) return denied;
  const body = await readSprint8Body(request);
  if (!body.success) return body.response;
  try {
    const { requestId } = await context.params;
    const result = await appendLaboratoryAmendment(requestId, body.body, auth.actor);
    if (!result.success) return sprint8FailureResponse(result);
    return successResponse("Laboratory result amendment appended.", { request: result.value });
  } catch (error) {
    return sprint8ServerError("[POST /api/laboratory/requests/[requestId]/amendments]", "Unable to append laboratory result amendment.", error);
  }
}

export const POST = withDemoWriterPermit(post);
