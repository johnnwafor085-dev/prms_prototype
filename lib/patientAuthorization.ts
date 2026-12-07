import { NextRequest, NextResponse } from "next/server";
import { extractTokenFromCookie, verifyToken } from "@/lib/jwt";
import { UserRole } from "@/types";
import { errorResponse } from "@/utils/apiResponse";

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

export async function authenticatePatientRequest(
  request: NextRequest
): Promise<PatientRequestAuth> {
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

  return { authorized: true, role: verification.payload.role };
}

export async function authorizePatientRequest(
  request: NextRequest,
  allowedRoles: readonly UserRole[]
): Promise<NextResponse | null> {
  const authentication = await authenticatePatientRequest(request);
  if (!authentication.authorized) return authentication.response;
  if (!allowedRoles.includes(authentication.role)) {
    return errorResponse("You are not authorized to perform this operation.", 403);
  }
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
