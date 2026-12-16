import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { URL } from "node:url";
import { env } from "../config/env.js";
import { logger } from "../logging.js";
import {
  isUistreamsVendorCallbackPath,
  redactUistreamsCallbackPathForLogs,
} from "../services/uistreams/callbackPath.js";
import { requirePocApiAuth, requiresDigilockerAuth } from "./auth.js";
import {
  createDigilockerRoutes,
  type DigilockerRouteDeps,
} from "./digilockerRoutes.js";
import { createMockRoutes } from "./mockRoutes.js";
import { createPramaanitRoutes } from "./pramaanitRoutes.js";
import { createUistreamsRoutes } from "./uistreamsRoutes.js";
import { readJsonBody, readRawBody } from "./readBody.js";
import { STUDENT_DOCUMENT_MAX_BYTES } from "../services/pramaanit/documentRules.js";
import { sendError, sendJson } from "./response.js";
import type { HttpRequest, Route } from "./types.js";

function createRootRoutes(): Route[] {
  return [
    {
      method: "GET",
      path: "/api",
      handler: (_req, res) => {
        sendJson(res, 200, {
          success: true,
          data: {
            name: "digilocker-document-poc",
            description: "Standalone Decentro DigiLocker Document Retrieval POC",
            liveApiCallsEnabled: env.DECENTRO_LIVE_CALLS_ENABLED,
            uistreamsEnabled: env.DECENTRO_UISTREAMS_ENABLED,
            integrationClaim: "not_integrated",
            ui: "http://localhost:3001",
            stacks: {
              mock: "/api/mock/* (independent demo; labelled MOCK data)",
              decentroDigilocker:
                "/api/digilocker/* (Bearer POC auth required except health; live HTTP gated by DECENTRO_LIVE_CALLS_ENABLED)",
              decentroUistreams:
                "/api/digilocker/uistreams/* (separate flag DECENTRO_UISTREAMS_ENABLED; live HTTP also gated by DECENTRO_LIVE_CALLS_ENABLED)",
            },
            auth: {
              digilockerBearerRequired: true,
              mockUnauthenticated: true,
            },
            routes: {
              mockHealth: "GET /api/mock/health",
              mockSession: "POST /api/mock/session",
              mockIssuedDocuments: "POST /api/mock/issued-documents",
              mockDownload: "POST /api/mock/download",
              health: "GET /api/digilocker/health",
              initiateSession: "POST /api/digilocker/session",
              authCallback: "GET /api/digilocker/callback",
              spaCallback: "GET http://localhost:3001/digilocker/callback",
              accessToken: "POST /api/digilocker/access-token",
              issuedDocuments: "POST /api/digilocker/issued-documents",
              download: "POST /api/digilocker/download",
              uistreamsHealth: "GET /api/digilocker/uistreams/health",
              uistreamsSession: "POST /api/digilocker/uistreams/session",
              uistreamsCallback: "POST /api/digilocker/uistreams/callback",
              uistreamsStatus: "GET /api/digilocker/uistreams/status",
              uistreamsDownload: "POST /api/digilocker/uistreams/download",
              pramaanitIntegration: "GET /api/pramaanit/integration",
              pramaanitHandoff: "POST /api/pramaanit/handoff",
              pramaanitHandoffBytes: "PUT /api/pramaanit/handoff/bytes",
              pramaanitSubmit: "POST /api/pramaanit/submissions",
            },
          },
        });
      },
    },
    {
      method: "GET",
      path: "/health",
      handler: (_req, res) => {
        sendJson(res, 200, {
          success: true,
          data: {
            service: "digilocker-document-poc-api",
            status: "ok",
          },
        });
      },
    },
  ];
}

function parseQuery(searchParams: URLSearchParams): Record<string, unknown> {
  const query: Record<string, unknown> = {};
  for (const key of new Set(searchParams.keys())) {
    const all = searchParams.getAll(key);
    query[key] = all.length <= 1 ? (all[0] ?? "") : all;
  }
  return query;
}

function matchRoute(
  routes: Route[],
  method: string,
  urlPath: string,
): Route | undefined {
  return routes.find(
    (route) => route.method === method && route.path === urlPath,
  );
}

export function createRequestHandler(
  digilockerDeps: DigilockerRouteDeps = {},
): (req: IncomingMessage, res: ServerResponse) => Promise<void> {
  const routes: Route[] = [
    ...createRootRoutes(),
    ...createMockRoutes(),
    ...createPramaanitRoutes(),
    ...createDigilockerRoutes(digilockerDeps),
    ...createUistreamsRoutes({
      decentroClient: digilockerDeps.decentroClient,
      serviceOptions: digilockerDeps.uistreamsServiceOptions,
    }),
  ];

  return async (incoming, res) => {
    const requestId = randomUUID();
    const started = Date.now();
    const method = (incoming.method || "GET").toUpperCase();
    const host = incoming.headers.host || "localhost";
    const rawUrl = incoming.url || "/";
    const parsed = new URL(rawUrl, `http://${host}`);
    const urlPath = parsed.pathname.replace(/\/+$/, "") || "/";

    const req = incoming as HttpRequest;
    req.requestId = requestId;
    req.urlPath = urlPath;
    req.query = parseQuery(parsed.searchParams);
    req.body = null;

    res.setHeader("x-request-id", requestId);
    res.setHeader("x-content-type-options", "nosniff");

    const pathForLogs = redactUistreamsCallbackPathForLogs(urlPath);

    logger.info(
      {
        requestId,
        method,
        path: pathForLogs,
      },
      "http_request",
    );

    try {
      if (method === "OPTIONS") {
        res.statusCode = 204;
        res.end();
        return;
      }

      const route = matchRoute(routes, method, urlPath);
      if (!route) {
        sendJson(res, 404, {
          success: false,
          error: {
            code: "not_found",
            message: `No route for ${method} ${pathForLogs}`,
          },
        });
        return;
      }

      if (method === "PUT" && urlPath === "/api/pramaanit/handoff/bytes") {
        req.body = await readRawBody(incoming, STUDENT_DOCUMENT_MAX_BYTES);
      } else if (method === "POST" || method === "PUT" || method === "PATCH") {
        const maxBytes = isUistreamsVendorCallbackPath(urlPath)
          ? env.DIGILOCKER_UISTREAMS_CALLBACK_MAX_BYTES
          : undefined;
        req.body = await readJsonBody(incoming, maxBytes);
      }

      // Defense in depth: DigiLocker routes also call requirePocApiAuth in handlers.
      if (requiresDigilockerAuth(urlPath)) {
        requirePocApiAuth(req);
      }

      await route.handler(req, res);
    } catch (error) {
      sendError(res, error);
    } finally {
      logger.info(
        {
          requestId,
          method,
          path: pathForLogs,
          statusCode: res.statusCode,
          durationMs: Date.now() - started,
        },
        "http_response",
      );
    }
  };
}
