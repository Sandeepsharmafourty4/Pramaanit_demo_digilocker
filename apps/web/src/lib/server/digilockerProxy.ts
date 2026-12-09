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

export function readDigilockerProxyEnv(
  source: NodeJS.ProcessEnv = process.env,
): DigilockerProxyEnv {
  return {
    apiOrigin: (source.DIGILOCKER_API_ORIGIN || "http://127.0.0.1:3010").trim(),
    pocApiAccessToken: (source.POC_API_ACCESS_TOKEN || "").trim(),
  };
}

/** Ensure proxy responses never echo the POC API Bearer token. */
export function assertSafeProxyPayload(serialized: string, token: string): void {
  if (token && serialized.includes(token)) {
    throw new Error("Refusing to return POC API access token to the browser");
  }
}
