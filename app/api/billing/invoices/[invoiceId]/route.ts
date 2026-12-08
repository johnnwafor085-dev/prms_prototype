import { NextRequest, NextResponse } from "next/server";
import { authenticateBillingRequest, requireBillingRole } from "@/lib/billingAuthorization";
import { UserRole } from "@/types";
import { successResponse, errorResponse } from "@/utils/apiResponse";
import { sprint8ServerError } from "@/utils/sprint8ApiResponse";
import { getInvoice } from "@/services/billingService";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ invoiceId: string }> }
): Promise<NextResponse> {
  const auth = await authenticateBillingRequest(request);
  if (!auth.authorized) return auth.response;
  const denied = requireBillingRole(auth.actor, [UserRole.ADMIN, UserRole.BILLING_CLERK]);
  if (denied) return denied;
  const { invoiceId } = await params;
  try {
    const result = await getInvoice(invoiceId, auth.actor);
    return result.success
      ? successResponse("Invoice retrieved.", { invoice: result.value })
      : errorResponse(result.message, result.reason === "NOT_FOUND" ? 404 : result.reason === "FORBIDDEN" ? 403 : 400);
  } catch (error) {
    return sprint8ServerError("[GET /api/billing/invoices]", "Unable to retrieve invoice.", error);
  }
}
