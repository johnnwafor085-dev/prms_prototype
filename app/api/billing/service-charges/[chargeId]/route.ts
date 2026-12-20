import { withDemoWriterPermit } from "@/lib/demoWriterPermit";
import { NextRequest, NextResponse } from "next/server";
import { authenticateBillingRequest, requireBillingRole } from "@/lib/billingAuthorization";
import { UserRole } from "@/types";
import { successResponse, errorResponse } from "@/utils/apiResponse";
import { readSprint8Body, sprint8ServerError } from "@/utils/sprint8ApiResponse";
import { updateServiceCharge } from "@/services/billingService";

async function patch(
  request: NextRequest,
  { params }: { params: Promise<{ chargeId: string }> }
): Promise<NextResponse> {
  const auth = await authenticateBillingRequest(request);
  if (!auth.authorized) return auth.response;
  const denied = requireBillingRole(auth.actor, [UserRole.ADMIN]);
  if (denied) return denied;
  const body = await readSprint8Body(request);
  if (!body.success) return body.response;
  const { chargeId } = await params;
  try {
    const result = await updateServiceCharge(chargeId, body.body, auth.actor);
    if (!result.success) {
      const status = result.reason === "NOT_FOUND" ? 404 : result.reason === "VALIDATION" ? 400 : result.reason === "FORBIDDEN" ? 403 : 409;
      return errorResponse(result.message, status);
    }
    return successResponse("Service charge updated.", { serviceCharge: result.value });
  } catch (error) {
    return sprint8ServerError("[PATCH /api/billing/service-charges]", "Unable to update service charge.", error);
  }
}

export const PATCH = withDemoWriterPermit(patch);
