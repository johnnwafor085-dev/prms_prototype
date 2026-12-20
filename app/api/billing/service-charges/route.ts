import { withDemoWriterPermit } from "@/lib/demoWriterPermit";
import { NextRequest, NextResponse } from "next/server";
import { authenticateBillingRequest, requireBillingRole } from "@/lib/billingAuthorization";
import { UserRole } from "@/types";
import { successResponse, errorResponse } from "@/utils/apiResponse";
import { readSprint8Body, sprint8ServerError } from "@/utils/sprint8ApiResponse";
import { createServiceCharge, listServiceCharges } from "@/services/billingService";

export async function GET(request: NextRequest): Promise<NextResponse> {
  const auth = await authenticateBillingRequest(request);
  if (!auth.authorized) return auth.response;
  const denied = requireBillingRole(auth.actor, [UserRole.ADMIN, UserRole.RECEPTIONIST]);
  if (denied) return denied;
  try {
    const result = await listServiceCharges(auth.actor);
    return result.success
      ? successResponse("Service charges retrieved.", { serviceCharges: result.value })
      : errorResponse(result.message, result.reason === "FORBIDDEN" ? 403 : 400);
  } catch (error) {
    return sprint8ServerError("[GET /api/billing/service-charges]", "Unable to retrieve service charges.", error);
  }
}

async function post(request: NextRequest): Promise<NextResponse> {
  const auth = await authenticateBillingRequest(request);
  if (!auth.authorized) return auth.response;
  const denied = requireBillingRole(auth.actor, [UserRole.ADMIN]);
  if (denied) return denied;
  const body = await readSprint8Body(request);
  if (!body.success) return body.response;
  try {
    const result = await createServiceCharge(body.body, auth.actor);
    return result.success
      ? successResponse("Service charge created.", { serviceCharge: result.value }, 201)
      : errorResponse(result.message, result.reason === "VALIDATION" ? 400 : result.reason === "CONFLICT" ? 409 : 403);
  } catch (error) {
    return sprint8ServerError("[POST /api/billing/service-charges]", "Unable to create service charge.", error);
  }
}

export const POST = withDemoWriterPermit(post);
