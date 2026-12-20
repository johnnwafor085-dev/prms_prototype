import { withDemoWriterPermit } from "@/lib/demoWriterPermit";
import { NextRequest, NextResponse } from "next/server";
import { authenticateBillingRequest, requireBillingRole } from "@/lib/billingAuthorization";
import { UserRole } from "@/types";
import { successResponse, errorResponse } from "@/utils/apiResponse";
import { readSprint8Body, sprint8ServerError } from "@/utils/sprint8ApiResponse";
import { listPayments, recordPayment } from "@/services/billingService";

export async function GET(request: NextRequest): Promise<NextResponse> {
  const auth = await authenticateBillingRequest(request);
  if (!auth.authorized) return auth.response;
  const denied = requireBillingRole(auth.actor, [UserRole.ADMIN, UserRole.RECEPTIONIST]);
  if (denied) return denied;
  try {
    const result = await listPayments(auth.actor);
    return result.success
      ? successResponse("Payments retrieved.", { payments: result.value })
      : errorResponse(result.message, result.reason === "FORBIDDEN" ? 403 : 400);
  } catch (error) {
    return sprint8ServerError("[GET /api/billing/payments]", "Unable to retrieve payments.", error);
  }
}

async function post(request: NextRequest): Promise<NextResponse> {
  const auth = await authenticateBillingRequest(request);
  if (!auth.authorized) return auth.response;
  const denied = requireBillingRole(auth.actor, [UserRole.RECEPTIONIST]);
  if (denied) return denied;
  const body = await readSprint8Body(request);
  if (!body.success) return body.response;
  try {
    const result = await recordPayment(body.body, auth.actor);
    if (!result.success) {
      const status = result.reason === "NOT_FOUND" ? 404 : result.reason === "VALIDATION" ? 400 : result.reason === "CONFLICT" ? 409 : result.reason === "FORBIDDEN" ? 403 : 500;
      return errorResponse(result.message, status);
    }
    return successResponse("Payment recorded.", { payment: result.value }, 201);
  } catch (error) {
    return sprint8ServerError("[POST /api/billing/payments]", "Unable to record payment.", error);
  }
}

export const POST = withDemoWriterPermit(post);
