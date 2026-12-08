import { NextRequest, NextResponse } from "next/server";
import { extractTokenFromCookie, verifyToken } from "@/lib/jwt";
import { UserRole } from "@/types";
import { errorResponse } from "@/utils/apiResponse";

export type AppointmentOperation =
  | "list"
  | "create"
  | "reschedule"
  | "cancel"
  | "updateStatus"
  | "listDoctors";

export interface AppointmentActor {
  userId: string;
  role: UserRole;
}

export type AppointmentAuthentication =
  | { authorized: true; actor: AppointmentActor }
  | { authorized: false; response: NextResponse };

const OPERATION_ROLES: Record<AppointmentOperation, readonly UserRole[]> = {
  list: [UserRole.ADMIN, UserRole.DOCTOR, UserRole.RECEPTIONIST],
  create: [UserRole.RECEPTIONIST],
  reschedule: [UserRole.RECEPTIONIST],
  cancel: [UserRole.RECEPTIONIST],
  updateStatus: [UserRole.DOCTOR],
  listDoctors: [UserRole.RECEPTIONIST],
};

export async function authenticateAppointmentRequest(
  request: NextRequest
): Promise<AppointmentAuthentication> {
  const token = extractTokenFromCookie(request.headers.get("cookie"));
  if (!token) {
    return {
      authorized: false,
      response: errorResponse("Authentication is required.", 401),
    };
  }

  const verification = await verifyToken(token);
  if (!verification.valid) {
    return {
      authorized: false,
      response: errorResponse("Authentication is required.", 401),
    };
  }

  return {
    authorized: true,
    actor: {
      userId: verification.payload.userId,
      role: verification.payload.role,
    },
  };
}

export function isAppointmentRoleAllowed(
  role: UserRole,
  operation: AppointmentOperation
): boolean {
  return OPERATION_ROLES[operation].includes(role);
}

export function authorizeAppointmentRole(
  role: UserRole,
  operation: AppointmentOperation
): NextResponse | null {
  if (isAppointmentRoleAllowed(role, operation)) return null;
  return errorResponse("You are not authorized to perform this operation.", 403);
}
