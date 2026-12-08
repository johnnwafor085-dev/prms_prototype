import { NextRequest, NextResponse } from "next/server";
import { extractTokenFromCookie, verifyToken } from "@/lib/jwt";
import { UserRole } from "@/types";
import { errorResponse } from "@/utils/apiResponse";
import { getCurrentUser } from "@/lib/currentUser";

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
  request: NextRequest,
  operation?: AppointmentOperation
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

  if (
    operation &&
    !OPERATION_ROLES[operation].includes(verification.payload.role)
  ) {
    return {
      authorized: false,
      response: errorResponse("You are not authorized to perform this operation.", 403),
    };
  }

  const user = await getCurrentUser(verification.payload.userId);
  if (!user) {
    return {
      authorized: false,
      response: errorResponse("Authentication is required.", 401),
    };
  }
  if (operation && !OPERATION_ROLES[operation].includes(user.role)) {
    return {
      authorized: false,
      response: errorResponse("You are not authorized to perform this operation.", 403),
    };
  }

  return {
    authorized: true,
    actor: {
      userId: user.userId,
      role: user.role,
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
