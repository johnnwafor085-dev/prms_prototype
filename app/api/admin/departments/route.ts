import { withDemoWriterPermit } from "@/lib/demoWriterPermit";
import { NextRequest, NextResponse } from "next/server";
import { authenticateSprint8Request, requireSprint8Role } from "@/lib/sprint8Authorization";
import { createDepartment, listDepartments } from "@/services/administrationService";
import { UserRole } from "@/types";
import { successResponse } from "@/utils/apiResponse";
import { readSprint8Body, sprint8FailureResponse, sprint8ServerError } from "@/utils/sprint8ApiResponse";

export async function GET(request: NextRequest): Promise<NextResponse> {
  const auth = await authenticateSprint8Request(request);
  if (!auth.authorized) return auth.response;
  const denied = requireSprint8Role(auth.actor, [UserRole.ADMIN]);
  if (denied) return denied;
  try {
    const result = await listDepartments(auth.actor);
    if (!result.success) return sprint8FailureResponse(result);
    return successResponse("Departments retrieved.", { departments: result.value });
  } catch (error) {
    return sprint8ServerError("[GET /api/admin/departments]", "Unable to retrieve departments.", error);
  }
}

async function post(request: NextRequest): Promise<NextResponse> {
  const auth = await authenticateSprint8Request(request);
  if (!auth.authorized) return auth.response;
  const denied = requireSprint8Role(auth.actor, [UserRole.ADMIN]);
  if (denied) return denied;
  const body = await readSprint8Body(request);
  if (!body.success) return body.response;
  try {
    const result = await createDepartment(body.body, auth.actor);
    if (!result.success) return sprint8FailureResponse(result);
    return successResponse("Department created.", { department: result.value }, 201);
  } catch (error) {
    return sprint8ServerError("[POST /api/admin/departments]", "Unable to create department.", error);
  }
}

export const POST = withDemoWriterPermit(post);
