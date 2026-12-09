import { AppError } from "../errors.js";
import {
  createMockDownload,
  createMockSession,
  listMockIssuedDocuments,
} from "../services/mock/index.js";
import { sendJson } from "./response.js";
import type { Route } from "./types.js";

/**
 * Independent mock DigiLocker retrieval APIs for the frontend demo.
 * Does not import or call DecentroClient / DigiLocker live services.
 * Never returns client secrets.
 */
export function createMockRoutes(): Route[] {
  return [
    {
      method: "GET",
      path: "/api/mock/health",
      handler: (_req, res) => {
        sendJson(res, 200, {
          success: true,
          data: {
            mode: "mock",
            provider: "local_mock",
            liveDecentroCallsEnabled: false,
            independentFromDigilockerRoutes: true,
          },
        });
      },
    },
    {
      method: "POST",
      path: "/api/mock/session",
      handler: (req, res) => {
        const body = (req.body ?? {}) as Record<string, unknown>;
        const data = createMockSession({ consent: body.consent });
        sendJson(res, 200, { success: true, data });
      },
    },
    {
      method: "POST",
      path: "/api/mock/issued-documents",
      handler: (req, res) => {
        const body = (req.body ?? {}) as Record<string, unknown>;
        const sessionId = String(body.sessionId || "").trim();
        if (!sessionId) {
          throw new AppError("Missing sessionId", {
            statusCode: 400,
            code: "validation_error",
          });
        }

        const forceEmpty = Boolean(body.forceEmpty);
        const documents = listMockIssuedDocuments({
          consent: body.consent,
          forceEmpty,
        });

        sendJson(res, 200, {
          success: true,
          data: {
            mode: "mock",
            sessionId,
            documents,
            liveDecentroCallsEnabled: false,
          },
        });
      },
    },
    {
      method: "POST",
      path: "/api/mock/download",
      handler: (req, res) => {
        const body = (req.body ?? {}) as Record<string, unknown>;
        const data = createMockDownload({
          sessionId: String(body.sessionId || ""),
          documentId: String(body.documentId || ""),
          consent: body.consent,
        });
        sendJson(res, 200, { success: true, data });
      },
    },
  ];
}
