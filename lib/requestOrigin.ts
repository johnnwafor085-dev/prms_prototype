export interface OriginPolicyOptions {
  configuredOrigin?: string;
  production: boolean;
}

function isHttpOrigin(value: string): string | null {
  try {
    const parsed = new URL(value);
    if (
      (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
      parsed.username ||
      parsed.password ||
      parsed.pathname !== "/" ||
      parsed.search ||
      parsed.hash ||
      parsed.origin === "null"
    ) {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

function normalizeConfiguredOrigin(value: string): string | null {
  const origin = isHttpOrigin(value);
  if (!origin) return null;
  const parsed = new URL(value);
  if (parsed.pathname !== "/" || parsed.search || parsed.hash) return null;
  return origin;
}

function requestOriginFromHeaders(request: Request): string | null {
  const origin = request.headers.get("origin");
  if (origin !== null) return isHttpOrigin(origin);

  const referer = request.headers.get("referer");
  if (!referer) return null;
  try {
    return isHttpOrigin(new URL(referer).origin);
  } catch {
    return null;
  }
}

export function hasTrustedRequestOrigin(
  request: Request,
  options: OriginPolicyOptions
): boolean {
  const expectedOrigin = options.configuredOrigin !== undefined
    ? normalizeConfiguredOrigin(options.configuredOrigin)
    : options.production
      ? null
      : isHttpOrigin(new URL(request.url).origin);
  if (!expectedOrigin) return false;
  return requestOriginFromHeaders(request) === expectedOrigin;
}
