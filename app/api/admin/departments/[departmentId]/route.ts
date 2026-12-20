import { withDemoWriterPermit } from "@/lib/demoWriterPermit";
import { NextRequest, NextResponse } from "next/server";
import { authenticateSprint8Request, requireSprint8Role } from "@/lib/sprint8Authorization";
import { updateDepartment } from "@/services/administrationService";
import { UserRole } from "@/types";
import { successResponse } from "@/utils/apiResponse";
import { readSprint8Body, sprint8FailureResponse, sprint8ServerError } from "@/utils/sprint8ApiResponse";

interface RouteContext {
  params: Promise<{ departmentId: string }>;
}

async function patch(request: NextRequest, context: RouteContext): Promise<NextResponse> {
  const auth = await authenticateSprint8Request(request);
  if (!auth.authorized) return auth.response;
  const denied = requireSprint8Role(auth.actor, [UserRole.ADMIN]);
  if (denied) return denied;
  const body = await readSprint8Body(request);
  if (!body.success) return body.response;
  try {
    const { departmentId } = await context.params;
    const result = await updateDepartment(departmentId, body.body, auth.actor);
    if (!result.success) return sprint8FailureResponse(result);
    return successResponse("Department updated.", { department: result.value });
  } catch (error) {
    return sprint8ServerError("[PATCH /api/admin/departments/[departmentId]]", "Unable to update department.", error);
  }
}

export const PATCH = withDemoWriterPermit(patch);
