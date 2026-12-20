import { withDemoWriterPermit } from "@/lib/demoWriterPermit";
import { NextRequest, NextResponse } from "next/server";
import { authenticateSprint8Request, requireSprint8Role } from "@/lib/sprint8Authorization";
import { adjustInventory } from "@/services/pharmacyService";
import { UserRole } from "@/types";
import { successResponse } from "@/utils/apiResponse";
import { readSprint8Body, sprint8FailureResponse, sprint8ServerError } from "@/utils/sprint8ApiResponse";

interface RouteContext {
  params: Promise<{ medicineId: string }>;
}

async function post(request: NextRequest, context: RouteContext): Promise<NextResponse> {
  const auth = await authenticateSprint8Request(request);
  if (!auth.authorized) return auth.response;
  const denied = requireSprint8Role(auth.actor, [UserRole.PHARMACIST]);
  if (denied) return denied;
  const body = await readSprint8Body(request);
  if (!body.success) return body.response;
  try {
    const { medicineId } = await context.params;
    const result = await adjustInventory(medicineId, body.body, auth.actor);
    if (!result.success) return sprint8FailureResponse(result);
    return successResponse("Inventory adjusted.", { medicine: result.value });
  } catch (error) {
    return sprint8ServerError("[POST /api/pharmacy/medicines/[medicineId]/inventory]", "Unable to adjust inventory.", error);
  }
}

export const POST = withDemoWriterPermit(post);
