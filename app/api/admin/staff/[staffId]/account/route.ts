import { withDemoWriterPermit } from "@/lib/demoWriterPermit";
import { NextRequest, NextResponse } from "next/server";
import { authenticateSprint8Request, requireSprint8Role } from "@/lib/sprint8Authorization";
import { createStaffAccount, updateStaffAccount } from "@/services/administrationService";
import { UserRole } from "@/types";
import { successResponse } from "@/utils/apiResponse";
import { readSprint8Body, sprint8FailureResponse, sprint8ServerError } from "@/utils/sprint8ApiResponse";

interface RouteContext {
  params: Promise<{ staffId: string }>;
}

async function patch(request: NextRequest, context: RouteContext): Promise<NextResponse> {
  const auth = await authenticateSprint8Request(request);
  if (!auth.authorized) return auth.response;
  const denied = requireSprint8Role(auth.actor, [UserRole.ADMIN]);
  if (denied) return denied;
  const body = await readSprint8Body(request);
  if (!body.success) return body.response;
  try {
    const { staffId } = await context.params;
    const result = await updateStaffAccount(staffId, body.body, auth.actor);
    if (!result.success) return sprint8FailureResponse(result);
    return successResponse("Staff account updated.", { staff: result.value });
  } catch (error) {
    return sprint8ServerError("[PATCH /api/admin/staff/[staffId]/account]", "Unable to update staff account.", error);
  }
}

async function post(request: NextRequest, context: RouteContext): Promise<NextResponse> {
  const auth = await authenticateSprint8Request(request);
  if (!auth.authorized) return auth.response;
  const denied = requireSprint8Role(auth.actor, [UserRole.ADMIN]);
  if (denied) return denied;
  const body = await readSprint8Body(request);
  if (!body.success) return body.response;
  try {
    const { staffId } = await context.params;
    const result = await createStaffAccount(staffId, body.body, auth.actor);
    if (!result.success) return sprint8FailureResponse(result);
    return successResponse("Staff login account created.", { staff: result.value }, 201);
  } catch (error) {
    return sprint8ServerError("[POST /api/admin/staff/[staffId]/account]", "Unable to create staff account.", error);
  }
}

export const POST = withDemoWriterPermit(post);
export const PATCH = withDemoWriterPermit(patch);
