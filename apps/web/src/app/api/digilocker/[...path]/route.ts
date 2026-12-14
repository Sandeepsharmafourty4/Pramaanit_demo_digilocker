import { NextRequest, NextResponse } from "next/server";
import {
  assertSafeProxyPayload,
  buildDigilockerUpstreamRequest,
  digilockerApiOriginHost,
  readDigilockerProxyEnv,
} from "@/lib/server/digilockerProxy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{ path?: string[] }>;
};

/** Host-only, once per process — never log tokens or full URLs with credentials. */
let loggedUpstreamHost = false;

async function proxy(
  request: NextRequest,
  context: RouteContext,
): Promise<Response> {
  const env = readDigilockerProxyEnv();
  if (!env.pocApiAccessToken) {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: "proxy_misconfigured",
          message: "DigiLocker web proxy is missing POC_API_ACCESS_TOKEN",
        },
      },
      { status: 500 },
    );
  }

  if (!loggedUpstreamHost) {
    loggedUpstreamHost = true;
    console.info(
      `[digilocker-proxy] upstream host=${digilockerApiOriginHost(env.apiOrigin)}`,
    );
  }

  const { path = [] } = await context.params;
  const method = request.method.toUpperCase();
  const bodyText =
    method === "GET" || method === "HEAD"
      ? null
      : await request.text();

  let upstream: ReturnType<typeof buildDigilockerUpstreamRequest>;
  try {
    upstream = buildDigilockerUpstreamRequest({
      method,
      pathSegments: path,
      search: request.nextUrl.search,
      incomingHeaders: request.headers,
      bodyText,
      env,
    });
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: "proxy_misconfigured",
          message:
            error instanceof Error
              ? error.message
              : "DigiLocker web proxy misconfigured",
        },
      },
      { status: 500 },
    );
  }

  let upstreamResponse: Response;
  try {
    upstreamResponse = await fetch(upstream.url, upstream.init);
  } catch {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: "proxy_upstream_unreachable",
          message: `DigiLocker API upstream is unreachable (${digilockerApiOriginHost(env.apiOrigin)})`,
        },
      },
      { status: 502 },
    );
  }

  const responseText = await upstreamResponse.text();
  try {
    assertSafeProxyPayload(responseText, env.pocApiAccessToken);
  } catch {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: "proxy_unsafe_response",
          message: "Upstream response blocked by proxy safety check",
        },
      },
      { status: 502 },
    );
  }

  const headers = new Headers();
  const contentType = upstreamResponse.headers.get("content-type");
  if (contentType) {
    headers.set("content-type", contentType);
  }
  const requestId = upstreamResponse.headers.get("x-request-id");
  if (requestId) {
    headers.set("x-request-id", requestId);
  }

  return new NextResponse(responseText, {
    status: upstreamResponse.status,
    headers,
  });
}

export async function GET(request: NextRequest, context: RouteContext) {
  return proxy(request, context);
}

export async function POST(request: NextRequest, context: RouteContext) {
  return proxy(request, context);
}

export async function PUT(request: NextRequest, context: RouteContext) {
  return proxy(request, context);
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  return proxy(request, context);
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  return proxy(request, context);
}
