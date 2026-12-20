import { withDemoWriterPermit } from "@/lib/demoWriterPermit";
import { NextRequest, NextResponse } from "next/server";
import { authenticateSprint8Request, requireSprint8Role } from "@/lib/sprint8Authorization";
import { dispensePrescription } from "@/services/pharmacyService";
import { UserRole } from "@/types";
import { successResponse } from "@/utils/apiResponse";
import { readSprint8Body, sprint8FailureResponse, sprint8ServerError } from "@/utils/sprint8ApiResponse";

async function post(request: NextRequest): Promise<NextResponse> {
  const auth = await authenticateSprint8Request(request);
  if (!auth.authorized) return auth.response;
  const denied = requireSprint8Role(auth.actor, [UserRole.PHARMACIST]);
  if (denied) return denied;
  const body = await readSprint8Body(request);
  if (!body.success) return body.response;
  try {
    const result = await dispensePrescription(body.body, auth.actor);
    if (!result.success) return sprint8FailureResponse(result);
    return successResponse("Prescription dispensed.", { dispense: result.value }, 201);
  } catch (error) {
    return sprint8ServerError("[POST /api/pharmacy/dispenses]", "Unable to dispense prescription.", error);
  }
}

export const POST = withDemoWriterPermit(post);
