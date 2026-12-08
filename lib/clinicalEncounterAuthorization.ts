import { NextRequest, NextResponse } from "next/server";
import { extractTokenFromCookie, verifyToken } from "@/lib/jwt";
import { UserRole } from "@/types";
import { errorResponse } from "@/utils/apiResponse";

export const CLINICAL_ENCOUNTER_READ_ROLES = [
  UserRole.ADMIN,
  UserRole.DOCTOR,
] as const;

export const CLINICAL_ENCOUNTER_CREATE_ROLES = [UserRole.DOCTOR] as const;
export const CLINICAL_ENCOUNTER_UPDATE_ROLES = [UserRole.DOCTOR] as const;
export const CLINICAL_RECORD_READ_ROLES = [
  UserRole.ADMIN,
  UserRole.DOCTOR,
] as const;
export const CLINICAL_RECORD_WRITE_ROLES = [UserRole.DOCTOR] as const;

export interface ClinicalEncounterActor {
  userId: string;
  role: UserRole;
}

export type ClinicalEncounterAuthentication =
  | { authorized: true; actor: ClinicalEncounterActor }
  | { authorized: false; response: NextResponse };

export async function authenticateClinicalEncounterRequest(
  request: NextRequest
): Promise<ClinicalEncounterAuthentication> {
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

export function authorizeClinicalEncounterRole(
  role: UserRole,
  allowedRoles: readonly UserRole[]
): NextResponse | null {
  if (allowedRoles.includes(role)) return null;
  return errorResponse("You are not authorized to perform this operation.", 403);
}
