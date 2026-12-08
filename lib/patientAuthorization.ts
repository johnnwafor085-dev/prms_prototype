import { NextRequest, NextResponse } from "next/server";
import { extractTokenFromCookie, verifyToken } from "@/lib/jwt";
import { UserRole } from "@/types";
import { errorResponse } from "@/utils/apiResponse";
import { getCurrentUser } from "@/lib/currentUser";

export const PATIENT_READ_ROLES = [
  UserRole.ADMIN,
  UserRole.DOCTOR,
  UserRole.RECEPTIONIST,
] as const;

export const PATIENT_CREATE_ROLES = [
  UserRole.ADMIN,
  UserRole.RECEPTIONIST,
] as const;

export const PATIENT_DEMOGRAPHIC_UPDATE_ROLES = [
  UserRole.ADMIN,
  UserRole.RECEPTIONIST,
] as const;

export const PATIENT_STATUS_UPDATE_ROLES = [UserRole.ADMIN] as const;
export const PATIENT_DELETE_ROLES = [UserRole.ADMIN] as const;
export const PATIENT_OPERATION_ROLES = {
  read: PATIENT_READ_ROLES,
  create: PATIENT_CREATE_ROLES,
  demographicUpdate: PATIENT_DEMOGRAPHIC_UPDATE_ROLES,
  statusUpdate: PATIENT_STATUS_UPDATE_ROLES,
  delete: PATIENT_DELETE_ROLES,
} as const;

export type PatientRequestAuth =
  | { authorized: true; role: UserRole }
  | { authorized: false; response: NextResponse };

export type PatientTokenAuth =
  | { authenticated: true; userId: string; role: UserRole }
  | { authenticated: false; response: NextResponse };

export async function verifyPatientRequestToken(
  request: NextRequest
): Promise<PatientTokenAuth> {
  const token = extractTokenFromCookie(request.headers.get("cookie"));
  if (!token) {
    return {
      authenticated: false,
      response: errorResponse("Authentication is required.", 401),
    };
  }
  const verification = await verifyToken(token);
  if (!verification.valid) {
    return {
      authenticated: false,
      response: errorResponse("Authentication is required.", 401),
    };
  }
  return {
    authenticated: true,
    userId: verification.payload.userId,
    role: verification.payload.role,
  };
}

export async function authenticatePatientRequest(
  request: NextRequest,
  allowedRoles?: readonly UserRole[],
  submittedBody?: unknown
): Promise<PatientRequestAuth> {
  const tokenAuth = await verifyPatientRequestToken(request);
  if (!tokenAuth.authenticated) {
    return {
      authorized: false,
      response: tokenAuth.response,
    };
  }
  const claimDenial = patientRoleDenial(tokenAuth.role, allowedRoles, submittedBody);
  if (claimDenial) return { authorized: false, response: claimDenial };

  const user = await getCurrentUser(tokenAuth.userId);
  if (!user) {
    return {
      authorized: false,
      response: errorResponse("Authentication is required.", 401),
    };
  }
  const currentRoleDenial = patientRoleDenial(user.role, allowedRoles, submittedBody);
  if (currentRoleDenial) return { authorized: false, response: currentRoleDenial };

  return { authorized: true, role: user.role };
}

function patientRoleDenial(
  role: UserRole,
  allowedRoles?: readonly UserRole[],
  submittedBody?: unknown
): NextResponse | null {
  if (allowedRoles && !allowedRoles.includes(role)) {
    return errorResponse("You are not authorized to perform this operation.", 403);
  }
  if (
    submittedBody !== undefined &&
    !isPatientUpdateAuthorized(role, submittedBody)
  ) {
    return errorResponse("You are not authorized to update one or more submitted fields.", 403);
  }
  return null;
}

export async function authorizePatientRequest(
  request: NextRequest,
  allowedRoles: readonly UserRole[]
): Promise<NextResponse | null> {
  const authentication = await authenticatePatientRequest(request, allowedRoles);
  if (!authentication.authorized) return authentication.response;
  return null;
}

const DEMOGRAPHIC_UPDATE_FIELDS = new Set([
  "firstName",
  "lastName",
  "dateOfBirth",
  "gender",
  "phoneNumber",
  "address",
  "email",
  "emergencyContactName",
  "emergencyContactPhone",
  "emergencyContactRelationship",
]);

export function isPatientUpdateAuthorized(
  role: UserRole,
  input: unknown
): boolean {
  if (
    typeof input !== "object" ||
    input === null ||
    Array.isArray(input)
  ) {
    return false;
  }

  const fields = Object.keys(input);
  if (role === UserRole.DOCTOR) return fields.length === 0;
  if (role === UserRole.RECEPTIONIST) {
    return fields.every((field) => DEMOGRAPHIC_UPDATE_FIELDS.has(field));
  }
  if (role === UserRole.ADMIN) {
    return fields.every((field) => DEMOGRAPHIC_UPDATE_FIELDS.has(field) || field === "status");
  }
  return false;
}

export function isPatientRoleAllowed(
  role: UserRole,
  allowedRoles: readonly UserRole[]
): boolean {
  return allowedRoles.includes(role);
}
