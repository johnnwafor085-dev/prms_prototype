import { NextRequest, NextResponse } from "next/server";
import {
  extractTokenFromCookie,
  verifyToken,
} from "@/lib/jwt";
import type { TokenVerificationResult } from "@/lib/jwt";
import {
  checkRateLimit,
  getClientIp,
  getRateLimitHeaders,
  isDemoResetLocked,
  RateLimitCheck,
  RateLimitPolicy,
  RateLimitResult,
} from "@/lib/rateLimit";
import { RateLimitStorageUnavailableError } from "@/lib/mongoRateLimitStore";
import { isDemoMode } from "@/lib/demoMode";
import { hasTrustedRequestOrigin } from "@/lib/requestOrigin";
import {
  DEFAULT_REDIRECT,
  LOGIN_ROUTE,
  PROTECTED_ROUTES,
} from "@/utils/constants";

const PUBLIC_ROUTES = ["/api/auth/login", "/api/auth/demo-login"];
const AUTH_ONLY_ROUTES = [LOGIN_ROUTE];
const LOGIN_API_ROUTE = "/api/auth/login";
const DEMO_LOGIN_API_ROUTE = "/api/auth/demo-login";
const STATE_CHANGING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export interface ProxyDependencies {
  rateLimit: RateLimitCheck;
  getClientIp: (request: NextRequest) => string | null;
  extractTokenFromCookie: typeof extractTokenFromCookie;
  verifyToken: typeof verifyToken;
  hasTrustedRequestOrigin: typeof hasTrustedRequestOrigin;
  demoResetLocked: typeof isDemoResetLocked;
}

function isPublicRoute(pathname: string): boolean {
  return PUBLIC_ROUTES.some((route) => pathname.startsWith(route));
}

function isAuthOnlyRoute(pathname: string): boolean {
  return AUTH_ONLY_ROUTES.some((route) => pathname.startsWith(route));
}

function isProtectedRoute(pathname: string): boolean {
  return PROTECTED_ROUTES.some((route) => pathname.startsWith(route));
}

function isApiRequest(pathname: string): boolean {
  return pathname === "/api" || pathname.startsWith("/api/");
}

function redirectTo(path: string, request: NextRequest): NextResponse {
  return NextResponse.redirect(new URL(path, request.url));
}

function isStateChangingApiRequest(request: NextRequest): boolean {
  return (
    isApiRequest(request.nextUrl.pathname) &&
    STATE_CHANGING_METHODS.has(request.method)
  );
}

function isDemoStateChangingRequest(request: NextRequest): boolean {
  return isDemoMode() && STATE_CHANGING_METHODS.has(request.method);
}

function serviceUnavailableResponse(): NextResponse {
  return NextResponse.json(
    { success: false, message: "Rate-limit enforcement is unavailable.", data: null },
    { status: 503 }
  );
}

function rateLimitedResponse(result: RateLimitResult): NextResponse {
  return NextResponse.json(
    { success: false, message: "Too many requests. Please try again later.", data: null },
    { status: 429, headers: getRateLimitHeaders(result) }
  );
}

function handleRateLimitError(
  policy: RateLimitPolicy,
  error: unknown
): NextResponse {
  const unavailable = error instanceof RateLimitStorageUnavailableError;
  console.error(
    unavailable
      ? "[rate-limit] storage unavailable"
      : "[rate-limit] internal enforcement error",
    {
      policy,
      errorName: error instanceof Error ? error.name : "UnknownError",
      causeName: unavailable ? error.causeName : undefined,
      runtime: process.env.PRMS_NETLIFY_RUNTIME === "true" || process.env.NETLIFY === "true"
        ? "netlify"
        : "other",
    }
  );
  if (unavailable) return serviceUnavailableResponse();
  return NextResponse.json(
    { success: false, message: "Rate-limit enforcement failed.", data: null },
    { status: 500 }
  );
}

export function createProxy(
  overrides: Partial<ProxyDependencies> = {}
): (request: NextRequest) => Promise<NextResponse> {
  const dependencies: ProxyDependencies = {
    rateLimit: checkRateLimit,
    getClientIp: (request) => getClientIp(request, {
      production: process.env.NODE_ENV === "production",
      netlify:
        process.env.PRMS_NETLIFY_RUNTIME === "true" ||
        process.env.NETLIFY === "true" ||
        request.headers.has("x-nf-client-connection-ip"),
    }),
    extractTokenFromCookie,
    verifyToken,
    hasTrustedRequestOrigin,
    demoResetLocked: isDemoResetLocked,
    ...overrides,
  };

  async function enforceLimit(
    policy: RateLimitPolicy,
    identifier: string
  ): Promise<NextResponse | null> {
    let result: RateLimitResult;
    try {
      result = await dependencies.rateLimit(policy, identifier);
    } catch (error) {
      return handleRateLimitError(policy, error);
    }
    return result.success ? null : rateLimitedResponse(result);
  }

  return async function proxy(request: NextRequest): Promise<NextResponse> {
    const { pathname } = request.nextUrl;
    if (
      isStateChangingApiRequest(request) &&
      !dependencies.hasTrustedRequestOrigin(request, {
        configuredOrigin: process.env.APP_ORIGIN,
        production: process.env.NODE_ENV === "production",
      })
    ) {
      return NextResponse.json(
        { success: false, message: "Request origin is not allowed.", data: null },
        { status: 403 }
      );
    }

    if (isDemoStateChangingRequest(request)) {
      const clientIp = dependencies.getClientIp(request);
      if (!clientIp) {
        console.error("[rate-limit] trusted client IP unavailable");
        return serviceUnavailableResponse();
      }

      try {
        if (await dependencies.demoResetLocked()) {
          return NextResponse.json(
            { success: false, message: "Demo reset is in progress. Try again shortly.", data: null },
            { status: 503 }
          );
        }
      } catch (error) {
        return handleRateLimitError("demoMutation", error);
      }

      const token = dependencies.extractTokenFromCookie(request.headers.get("cookie"));
      let verification: TokenVerificationResult | null = null;
      if (token) verification = await dependencies.verifyToken(token);
      const actorId = verification?.valid ? verification.payload.userId : "anonymous";
      const demoMutationLimited = await enforceLimit(
        "demoMutation",
        `${actorId}:${clientIp}`
      );
      if (demoMutationLimited) return demoMutationLimited;
    }

    if (isApiRequest(pathname)) {
      const clientIp = dependencies.getClientIp(request);
      if (!clientIp) {
        console.error("[rate-limit] trusted client IP unavailable");
        return serviceUnavailableResponse();
      }

      if (pathname === LOGIN_API_ROUTE || pathname === DEMO_LOGIN_API_ROUTE) {
        const loginLimited = await enforceLimit(
          pathname === DEMO_LOGIN_API_ROUTE ? "demoLogin" : "login",
          clientIp
        );
        if (loginLimited) return loginLimited;
        const generalLimited = await enforceLimit("generalApi", clientIp);
        if (generalLimited) return generalLimited;
        return NextResponse.next();
      }

      if (isProtectedRoute(pathname)) {
        const token = dependencies.extractTokenFromCookie(request.headers.get("cookie"));
        let verification: TokenVerificationResult | null = null;
        if (token) verification = await dependencies.verifyToken(token);

        if (verification?.valid) {
          const userLimited = await enforceLimit(
            "authenticatedApi",
            verification.payload.userId
          );
          if (userLimited) return userLimited;
          const generalLimited = await enforceLimit("generalApi", clientIp);
          if (generalLimited) return generalLimited;
          return NextResponse.next();
        }

        const generalLimited = await enforceLimit("generalApi", clientIp);
        if (generalLimited) return generalLimited;
        return redirectTo(LOGIN_ROUTE, request);
      }

      const generalLimited = await enforceLimit("generalApi", clientIp);
      if (generalLimited) return generalLimited;
      if (isPublicRoute(pathname)) return NextResponse.next();
      return NextResponse.next();
    }

    if (isPublicRoute(pathname)) return NextResponse.next();

    const token = dependencies.extractTokenFromCookie(request.headers.get("cookie"));
    if (isAuthOnlyRoute(pathname)) {
      if (token && (await dependencies.verifyToken(token)).valid) {
        return redirectTo(DEFAULT_REDIRECT, request);
      }
      return NextResponse.next();
    }

    if (isProtectedRoute(pathname)) {
      if (!token || !(await dependencies.verifyToken(token)).valid) {
        return redirectTo(LOGIN_ROUTE, request);
      }
    }

    return NextResponse.next();
  };
}

export const proxy = createProxy();

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\..*).*)"],
};
