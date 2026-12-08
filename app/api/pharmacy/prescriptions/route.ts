import { NextRequest, NextResponse } from "next/server";
import { authenticateSprint8Request, requireSprint8Role } from "@/lib/sprint8Authorization";
import { listPrescriptionsForDispensing } from "@/services/pharmacyService";
import { UserRole } from "@/types";
import { successResponse } from "@/utils/apiResponse";
import { sprint8FailureResponse, sprint8ServerError } from "@/utils/sprint8ApiResponse";

export async function GET(request: NextRequest): Promise<NextResponse> {
  const auth = await authenticateSprint8Request(request);
  if (!auth.authorized) return auth.response;
  const denied = requireSprint8Role(auth.actor, [UserRole.ADMIN, UserRole.PHARMACIST]);
  if (denied) return denied;
  try {
    const result = await listPrescriptionsForDispensing(auth.actor);
    if (!result.success) return sprint8FailureResponse(result);
    return successResponse("Completed prescriptions retrieved.", { prescriptions: result.value });
  } catch (error) {
    return sprint8ServerError("[GET /api/pharmacy/prescriptions]", "Unable to retrieve prescriptions.", error);
  }
}
