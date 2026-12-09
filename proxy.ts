import { NextRequest, NextResponse } from "next/server";
import { extractTokenFromCookie, verifyToken } from "@/lib/jwt";
import { hasTrustedRequestOrigin } from "@/lib/requestOrigin";
import {
  DEFAULT_REDIRECT,
  LOGIN_ROUTE,
  PROTECTED_ROUTES,
} from "@/utils/constants";

const PUBLIC_ROUTES = ["/api/auth/login"];
const AUTH_ONLY_ROUTES = [LOGIN_ROUTE];
const STATE_CHANGING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function isPublicRoute(pathname: string): boolean {
  return PUBLIC_ROUTES.some((route) => pathname.startsWith(route));
}

function isAuthOnlyRoute(pathname: string): boolean {
  return AUTH_ONLY_ROUTES.some((route) => pathname.startsWith(route));
}

function isProtectedRoute(pathname: string): boolean {
  return PROTECTED_ROUTES.some((route) => pathname.startsWith(route));
}

function redirectTo(path: string, request: NextRequest): NextResponse {
  return NextResponse.redirect(new URL(path, request.url));
}

function isStateChangingApiRequest(request: NextRequest): boolean {
  return (
    (request.nextUrl.pathname === "/api" || request.nextUrl.pathname.startsWith("/api/")) &&
    STATE_CHANGING_METHODS.has(request.method)
  );
}

export async function proxy(request: NextRequest): Promise<NextResponse> {
  const { pathname } = request.nextUrl;
  if (
    isStateChangingApiRequest(request) &&
    !hasTrustedRequestOrigin(request, {
      configuredOrigin: process.env.APP_ORIGIN,
      production: process.env.NODE_ENV === "production",
    })
  ) {
    return NextResponse.json(
      { success: false, message: "Request origin is not allowed.", data: null },
      { status: 403 }
    );
  }

  if (isPublicRoute(pathname)) return NextResponse.next();

  const token = extractTokenFromCookie(request.headers.get("cookie"));
  if (isAuthOnlyRoute(pathname)) {
    if (token && (await verifyToken(token)).valid) {
      return redirectTo(DEFAULT_REDIRECT, request);
    }
    return NextResponse.next();
  }

  if (isProtectedRoute(pathname)) {
    if (!token || !(await verifyToken(token)).valid) {
      return redirectTo(LOGIN_ROUTE, request);
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\..*).*)"],
};
