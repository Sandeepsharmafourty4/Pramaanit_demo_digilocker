import { AppError } from "../errors.js";
import { STUDENT_DOCUMENT_MAX_BYTES } from "../services/pramaanit/documentRules.js";
import {
  createHandoff,
  getHandoff,
  publicHandoff,
  putHandoffBytes,
} from "../services/pramaanit/handoffStore.js";
import {
  integrationStatus,
  submitHandoff,
} from "../services/pramaanit/submitDocument.js";
import { sendBinaryFile, sendJson } from "./response.js";
import type { Route } from "./types.js";

function queryId(req: { query: Record<string, unknown> }, key: string): string {
  const value = req.query[key];
  return typeof value === "string" ? value.trim() : "";
}

function idempotencyKey(req: { headers: { [key: string]: string | string[] | undefined } }): string {
  const raw = req.headers["idempotency-key"];
  return (Array.isArray(raw) ? raw[0] : raw || "").trim();
}

export function createPramaanitRoutes(): Route[] {
  return [
    {
      method: "GET",
      path: "/api/pramaanit/integration",
      handler: (_req, res) => {
        sendJson(res, 200, { success: true, data: integrationStatus() });
      },
    },
    {
      method: "POST",
      path: "/api/pramaanit/handoff",
      handler: (req, res) => {
        const body = (req.body ?? {}) as Record<string, unknown>;
        const record = createHandoff(body);
        sendJson(res, 201, { success: true, data: publicHandoff(record) });
      },
    },
    {
      method: "PUT",
      path: "/api/pramaanit/handoff/bytes",
      handler: (req, res) => {
        const handoffId = queryId(req, "handoffId");
        if (!handoffId) {
          throw new AppError("Missing handoffId", {
            statusCode: 400,
            code: "validation_error",
          });
        }
        const bytes = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
        if (bytes.byteLength > STUDENT_DOCUMENT_MAX_BYTES) {
          throw new AppError("File is too large. Max 10 MB.", {
            statusCode: 400,
            code: "document_too_large",
          });
        }
        const headerType = req.headers["content-type"];
        const mimeType = Array.isArray(headerType) ? headerType[0] : headerType || "";
        const record = putHandoffBytes(handoffId, bytes, mimeType);
        sendJson(res, 200, { success: true, data: publicHandoff(record) });
      },
    },
    {
      method: "GET",
      path: "/api/pramaanit/handoff",
      handler: (req, res) => {
        const record = getHandoff(queryId(req, "handoffId"));
        sendJson(res, 200, { success: true, data: publicHandoff(record) });
      },
    },
    {
      method: "GET",
      path: "/api/pramaanit/handoff/file",
      handler: (req, res) => {
        const record = getHandoff(queryId(req, "handoffId"));
        if (!record.ready || !record.bytes) {
          throw new AppError("Document bytes have not been stored yet.", {
            statusCode: 409,
            code: "document_bytes_missing",
          });
        }
        sendBinaryFile(res, 200, {
          buffer: record.bytes,
          mimeType: record.mimeType,
          fileName: record.fileName,
          disposition: "inline",
        });
      },
    },
    {
      method: "POST",
      path: "/api/pramaanit/submissions",
      handler: async (req, res) => {
        const body = (req.body ?? {}) as Record<string, unknown>;
        const record = await submitHandoff({
          handoffId: String(body.handoffId ?? ""),
          slotIndex: body.slotIndex,
          requestedMode: body.mode,
          idempotencyKey: idempotencyKey(req),
        });
        sendJson(res, 200, {
          success: true,
          data: {
            submissionId: record.submissionId,
            uploadSessionId: record.uploadSessionId,
            requestId: record.requestId,
            requirementId: record.requirementId,
            slotIndex: record.slotIndex,
            status: record.status,
            integration: record.integration,
            pramaanitLiveSubmission: record.pramaanitLiveSubmission,
            productionIntegrationAvailable: record.productionIntegrationAvailable,
            label: record.label,
            fileName: record.fileName,
            mimeType: record.mimeType,
            sizeBytes: record.sizeBytes,
            documentTypeCode: record.documentTypeCode,
            requirementName: record.requirementName,
            issuedName: record.issuedName,
            source: record.source,
            steps: record.steps,
          },
        });
      },
    },
  ];
}
