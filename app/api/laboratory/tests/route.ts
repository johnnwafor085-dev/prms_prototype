import { withDemoWriterPermit } from "@/lib/demoWriterPermit";
import { NextRequest, NextResponse } from "next/server";
import { authenticateSprint8Request, requireSprint8Role } from "@/lib/sprint8Authorization";
import { createLaboratoryTest, listLaboratoryTests } from "@/services/laboratoryService";
import { UserRole } from "@/types";
import { successResponse } from "@/utils/apiResponse";
import { readSprint8Body, sprint8FailureResponse, sprint8ServerError } from "@/utils/sprint8ApiResponse";

const READ_ROLES = [UserRole.ADMIN, UserRole.DOCTOR, UserRole.LABORATORY_TECHNICIAN] as const;

export async function GET(request: NextRequest): Promise<NextResponse> {
  const auth = await authenticateSprint8Request(request);
  if (!auth.authorized) return auth.response;
  const denied = requireSprint8Role(auth.actor, READ_ROLES);
  if (denied) return denied;
  try {
    const result = await listLaboratoryTests(auth.actor);
    if (!result.success) return sprint8FailureResponse(result);
    return successResponse("Laboratory tests retrieved.", { tests: result.value });
  } catch (error) {
    return sprint8ServerError("[GET /api/laboratory/tests]", "Unable to retrieve laboratory tests.", error);
  }
}

async function post(request: NextRequest): Promise<NextResponse> {
  const auth = await authenticateSprint8Request(request);
  if (!auth.authorized) return auth.response;
  const denied = requireSprint8Role(auth.actor, [UserRole.LABORATORY_TECHNICIAN]);
  if (denied) return denied;
  const body = await readSprint8Body(request);
  if (!body.success) return body.response;
  try {
    const result = await createLaboratoryTest(body.body, auth.actor);
    if (!result.success) return sprint8FailureResponse(result);
    return successResponse("Laboratory test created.", { test: result.value }, 201);
  } catch (error) {
    return sprint8ServerError("[POST /api/laboratory/tests]", "Unable to create laboratory test.", error);
  }
}

export const POST = withDemoWriterPermit(post);
