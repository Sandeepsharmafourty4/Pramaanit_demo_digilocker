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

function isJsonContentType(contentType: string | null): boolean {
  if (!contentType) return false;
  return /application\/json|text\/json/i.test(contentType);
}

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

  const contentType = upstreamResponse.headers.get("content-type");
  const headers = new Headers();
  if (contentType) {
    headers.set("content-type", contentType);
  }
  const requestId = upstreamResponse.headers.get("x-request-id");
  if (requestId) {
    headers.set("x-request-id", requestId);
  }
  const contentDisposition = upstreamResponse.headers.get(
    "content-disposition",
  );
  if (contentDisposition) {
    headers.set("content-disposition", contentDisposition);
  }
  const cacheControl = upstreamResponse.headers.get("cache-control");
  if (cacheControl) {
    headers.set("cache-control", cacheControl);
  }

  // Binary downloads (PDF): forward bytes; do not UTF-8-decode as text.
  if (!isJsonContentType(contentType)) {
    const body = await upstreamResponse.arrayBuffer();
    return new NextResponse(body, {
      status: upstreamResponse.status,
      headers,
    });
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
