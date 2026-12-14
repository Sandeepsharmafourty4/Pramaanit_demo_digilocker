/**
 * Server-only DigiLocker API proxy helpers.
 * Injects POC_API_ACCESS_TOKEN — never import this module from client components.
 */

export type DigilockerProxyEnv = {
  apiOrigin: string;
  pocApiAccessToken: string;
};

export type BuildUpstreamInput = {
  method: string;
  pathSegments: string[];
  search: string;
  incomingHeaders: Headers;
  bodyText: string | null;
  env: DigilockerProxyEnv;
};

export type BuiltUpstreamRequest = {
  url: string;
  init: RequestInit;
};

const FORWARDED_REQUEST_HEADERS = [
  "accept",
  "content-type",
  "x-poc-session-id",
  "x-poc-ownership-token",
  "x-request-id",
] as const;

/**
 * Build the upstream DigiLocker API request.
 * Always sets Authorization from server env; ignores any browser Authorization.
 */
export function buildDigilockerUpstreamRequest(
  input: BuildUpstreamInput,
): BuiltUpstreamRequest {
  const token = input.env.pocApiAccessToken.trim();
  if (!token) {
    throw new Error("POC_API_ACCESS_TOKEN is not configured on the web server");
  }

  const origin = input.env.apiOrigin.replace(/\/+$/, "");
  const suffix = input.pathSegments.map(encodeURIComponent).join("/");
  const path = suffix ? `/api/digilocker/${suffix}` : "/api/digilocker";
  const url = `${origin}${path}${input.search || ""}`;

  const headers = new Headers();
  for (const name of FORWARDED_REQUEST_HEADERS) {
    const value = input.incomingHeaders.get(name);
    if (value) {
      headers.set(name, value);
    }
  }
  if (!headers.has("accept")) {
    headers.set("accept", "application/json");
  }
  headers.set("authorization", `Bearer ${token}`);

  const method = input.method.toUpperCase();
  const init: RequestInit = {
    method,
    headers,
    cache: "no-store",
  };

  if (
    input.bodyText !== null &&
    method !== "GET" &&
    method !== "HEAD" &&
    method !== "OPTIONS"
  ) {
    init.body = input.bodyText;
    if (!headers.has("content-type")) {
      headers.set("content-type", "application/json");
    }
  }

  return { url, init };
}

/**
 * Host-only helper for safe logs/diagnostics — never include credentials.
 */
export function digilockerApiOriginHost(apiOrigin: string): string {
  try {
    return new URL(apiOrigin).host;
  } catch {
    return "(invalid-origin)";
  }
}

function isLocalhostApiOrigin(origin: string): boolean {
  try {
    const host = new URL(origin).hostname;
    return host === "localhost" || host === "127.0.0.1";
  } catch {
    return /localhost|127\.0\.0\.1/i.test(origin);
  }
}

export function readDigilockerProxyEnv(
  source: NodeJS.ProcessEnv = process.env,
): DigilockerProxyEnv {
  const configured = source.DIGILOCKER_API_ORIGIN?.trim();
  const nodeEnv = source.NODE_ENV || "development";
  const isProd = nodeEnv === "production";

  let apiOrigin: string;
  if (configured && configured.length > 0) {
    apiOrigin = configured;
  } else if (isProd) {
    throw new Error(
      "DIGILOCKER_API_ORIGIN is required in production (Render API origin)",
    );
  } else {
    apiOrigin = "http://127.0.0.1:3010";
  }

  if (isProd && isLocalhostApiOrigin(apiOrigin)) {
    throw new Error(
      "DIGILOCKER_API_ORIGIN must not point at localhost in production",
    );
  }

  return {
    apiOrigin,
    pocApiAccessToken: (source.POC_API_ACCESS_TOKEN || "").trim(),
  };
}

/** Ensure proxy responses never echo the POC API Bearer token. */
export function assertSafeProxyPayload(serialized: string, token: string): void {
  if (token && serialized.includes(token)) {
    throw new Error("Refusing to return POC API access token to the browser");
  }
}
