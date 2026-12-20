import { withDemoWriterPermit } from "@/lib/demoWriterPermit";
import { NextRequest, NextResponse } from "next/server";
import { authenticateBillingRequest, requireBillingRole } from "@/lib/billingAuthorization";
import { UserRole } from "@/types";
import { successResponse, errorResponse } from "@/utils/apiResponse";
import { sprint8ServerError } from "@/utils/sprint8ApiResponse";
import { issueInvoice } from "@/services/billingService";

async function post(
  request: NextRequest,
  { params }: { params: Promise<{ invoiceId: string }> }
): Promise<NextResponse> {
  const auth = await authenticateBillingRequest(request);
  if (!auth.authorized) return auth.response;
  const denied = requireBillingRole(auth.actor, [UserRole.RECEPTIONIST]);
  if (denied) return denied;
  const { invoiceId } = await params;
  try {
    const result = await issueInvoice(invoiceId, auth.actor);
    if (!result.success) {
      const status = result.reason === "NOT_FOUND" ? 404 : result.reason === "CONFLICT" ? 409 : result.reason === "FORBIDDEN" ? 403 : 400;
      return errorResponse(result.message, status);
    }
    return successResponse("Invoice issued.", { invoice: result.value });
  } catch (error) {
    return sprint8ServerError("[POST /api/billing/invoices/issue]", "Unable to issue invoice.", error);
  }
}

export const POST = withDemoWriterPermit(post);
