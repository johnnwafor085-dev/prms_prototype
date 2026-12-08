import { NextRequest, NextResponse } from "next/server";
import { authenticateBillingRequest, requireBillingRole } from "@/lib/billingAuthorization";
import { UserRole } from "@/types";
import { successResponse, errorResponse } from "@/utils/apiResponse";
import { sprint8ServerError } from "@/utils/sprint8ApiResponse";
import { getManagementReport } from "@/services/reportingService";

export async function GET(request: NextRequest): Promise<NextResponse> {
  const auth = await authenticateBillingRequest(request);
  if (!auth.authorized) return auth.response;
  const denied = requireBillingRole(auth.actor, [UserRole.ADMIN, UserRole.BILLING_CLERK]);
  if (denied) return denied;
  try {
    const search = request.nextUrl.searchParams;
    const result = await getManagementReport({
      ...(search.get("from") ? { from: search.get("from") } : {}),
      ...(search.get("to") ? { to: search.get("to") } : {}),
      ...(search.get("category") ? { category: search.get("category") } : {}),
    }, auth.actor);
    return result.success
      ? successResponse("Management report retrieved.", { report: result.value })
      : errorResponse(result.message, result.reason === "VALIDATION" ? 400 : result.reason === "FORBIDDEN" ? 403 : 400);
  } catch (error) {
    return sprint8ServerError("[GET /api/reports]", "Unable to retrieve management report.", error);
  }
}
