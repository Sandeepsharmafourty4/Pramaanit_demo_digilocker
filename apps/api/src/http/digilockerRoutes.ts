import { env } from "../config/env.js";
import { AppError } from "../errors.js";
import { decentroClient, type DecentroClient } from "../services/decentro/client.js";
import { AccessTokenService } from "../services/digilocker/access-token.js";
import { isCallbackCodeMappingConfigured } from "../services/digilocker/callbackMapping.js";
import { requireExplicitConsent } from "../services/digilocker/consent.js";
import { DECENTRO_DIGILOCKER_ENDPOINTS } from "../services/digilocker/endpoints.js";
import {
  AuthCallbackService,
  DownloadDocumentService,
  InitiateSessionService,
  IssuedDocumentsService,
} from "../services/digilocker/index.js";
import { authorizeDigilockerFlow } from "../services/digilocker/authorizeFlow.js";
import { decentroIntegrationStatus } from "../services/digilocker/liveGate.js";
import type { DigilockerServiceOptions } from "../services/digilocker/serviceOptions.js";
import {
  clearSealedDigilockerCode,
  markAccessTokenExchanged,
  takeSealedDigilockerCode,
  toPublicSession,
} from "../services/digilocker/sessionStore.js";
import type { UistreamsServiceOptions } from "../services/uistreams/serviceOptions.js";
import { requirePocApiAuth } from "./auth.js";
import { readFlowOwnership } from "./ownership.js";
import { sendJson } from "./response.js";
import type { Route } from "./types.js";
import {
  normalizeQuery,
  optionalBoolean,
  optionalString,
  requireString,
  safeUrlHost,
} from "./validation.js";

export type DigilockerRouteDeps = {
  /** Injectable Decentro client (mock transport in tests). */
  decentroClient?: DecentroClient;
  /** When enforceLiveGate is false, access-token/issued/download use mock client without live gate. */
  serviceOptions?: DigilockerServiceOptions;
  /** Atomic UIStreams service options (separate from Classic). */
  uistreamsServiceOptions?: UistreamsServiceOptions;
};

/**
 * DigiLocker / Decentro routes — independent from /api/mock.
 * Live HTTP remains gated by DECENTRO_LIVE_CALLS_ENABLED (must stay false until sandbox success).
 * Sensitive routes require POC Bearer auth + centralized flow authorization.
 */
export function createDigilockerRoutes(deps: DigilockerRouteDeps = {}): Route[] {
  const client = deps.decentroClient ?? decentroClient;
  const serviceOptions = deps.serviceOptions ?? {};
  const initiateSession = new InitiateSessionService(client, serviceOptions);
  const authCallback = new AuthCallbackService();
  const accessToken = new AccessTokenService(client, serviceOptions);
  const issuedDocuments = new IssuedDocumentsService(client, serviceOptions);
  const downloadDocument = new DownloadDocumentService(client, serviceOptions);

  return [
    {
      method: "GET",
      path: "/api/digilocker/health",
      handler: (_req, res) => {
        sendJson(res, 200, {
          success: true,
          data: {
            service: "digilocker-document-poc",
            status: "ok",
            mode: "decentro_digilocker",
            ...decentroIntegrationStatus(),
            recordedEndpoints: DECENTRO_DIGILOCKER_ENDPOINTS,
            redirectUrlHostOnly: safeUrlHost(env.DIGILOCKER_REDIRECT_URL),
            defaults: {
              abstractAccessToken: true,
            },
            auth: {
              digilockerRoutesRequireBearer: true,
              healthIsPublic: true,
            },
            accessPaths: {
              abstract: "default; staging behavior UNKNOWN until Decentro confirms",
              explicit_token: "requires access-token exchange before documents",
            },
            callbackCodeMappingConfigured: isCallbackCodeMappingConfigured(),
          },
        });
      },
    },
    {
      method: "POST",
      path: "/api/digilocker/session",
      handler: async (req, res) => {
        requirePocApiAuth(req);
        const body = (req.body ?? {}) as Record<string, unknown>;
        requireExplicitConsent(body.consent);
        const referenceId = requireString(body.referenceId, "referenceId");
        const result = await initiateSession.initiate({
          referenceId,
          consent: true,
          redirectUrl: optionalString(body.redirectUrl),
          consentPurpose: optionalString(body.consentPurpose),
          redirectToSignup: optionalBoolean(body.redirectToSignup),
          abstractAccessToken:
            optionalBoolean(body.abstractAccessToken) ?? true,
        });

        sendJson(res, 200, {
          success: true,
          data: {
            mode: "decentro",
            decentroTxnId: result.decentroTxnId,
            initialDecentroTransactionId: result.decentroTxnId,
            authorizationUrl: result.data.authorizationUrl,
            status: result.status,
            responseCode: result.responseCode,
            responseKey: result.responseKey,
            message: result.message,
            pocSessionId: result.pocSessionId,
            ownershipToken: result.ownershipToken,
            flowExpiresAt: result.flowExpiresAt,
            flow: toPublicSession(result.flowSession),
          },
        });
      },
    },
    {
      method: "GET",
      path: "/api/digilocker/callback",
      handler: (req, res) => {
        requirePocApiAuth(req);
        const ownership = readFlowOwnership({
          headers: req.headers,
          query: req.query,
        });
        const intake = authCallback.handle({
          rawQuery: normalizeQuery(req.query),
          pocSessionId: ownership.pocSessionId,
          ownershipToken: ownership.ownershipToken,
        });
        sendJson(res, 200, {
          success: true,
          data: intake,
        });
      },
    },
    {
      method: "POST",
      path: "/api/digilocker/access-token",
      handler: async (req, res) => {
        requirePocApiAuth(req);
        const body = (req.body ?? {}) as Record<string, unknown>;
        requireExplicitConsent(body.consent);
        const ownership = readFlowOwnership({
          headers: req.headers,
          body,
        });
        const referenceId = requireString(body.referenceId, "referenceId");
        const initialDecentroTransactionId = requireString(
          body.initialDecentroTransactionId,
          "initialDecentroTransactionId",
        );
        const flow = authorizeDigilockerFlow({
          operation: "access_token",
          pocSessionId: ownership.pocSessionId,
          ownershipToken: ownership.ownershipToken,
          initialDecentroTransactionId,
          referenceId,
        });

        const sealedCode = takeSealedDigilockerCode(flow.pocSessionId);
        const bodyCode = optionalString(body.digilockerCode);
        const digilockerCode = sealedCode ?? bodyCode ?? null;
        if (!digilockerCode) {
          throw new AppError(
            "DigiLocker authorization code is not available. Configure a verified callback mapping or supply digilockerCode explicitly after EXT-3/EXT-4.",
            {
              statusCode: 400,
              code: "digilocker_code_unavailable",
            },
          );
        }

        try {
          const result = await accessToken.exchange({
            referenceId,
            initialDecentroTransactionId,
            digilockerCode,
            consent: true,
            consentPurpose: optionalString(body.consentPurpose),
          });

          const updated = markAccessTokenExchanged(flow.pocSessionId);

          sendJson(res, 200, {
            success: true,
            data: {
              mode: "decentro",
              decentroTxnId: result.decentroTxnId,
              status: result.status,
              responseCode: result.responseCode,
              responseKey: result.responseKey,
              message: result.message,
              note: "Access-token data payload fields are UNKNOWN; envelope only returned.",
              flow: toPublicSession(updated),
            },
          });
        } catch (error) {
          clearSealedDigilockerCode(flow.pocSessionId);
          throw error;
        }
      },
    },
    {
      method: "POST",
      path: "/api/digilocker/issued-documents",
      handler: async (req, res) => {
        requirePocApiAuth(req);
        const body = (req.body ?? {}) as Record<string, unknown>;
        requireExplicitConsent(body.consent);
        const ownership = readFlowOwnership({
          headers: req.headers,
          body,
        });
        const referenceId = requireString(body.referenceId, "referenceId");
        const initialDecentroTransactionId = requireString(
          body.initialDecentroTransactionId,
          "initialDecentroTransactionId",
        );
        authorizeDigilockerFlow({
          operation: "issued_documents",
          pocSessionId: ownership.pocSessionId,
          ownershipToken: ownership.ownershipToken,
          initialDecentroTransactionId,
          referenceId,
        });

        const result = await issuedDocuments.list({
          initialDecentroTransactionId,
          referenceId,
          consent: true,
          consentPurpose: optionalString(body.consentPurpose),
        });

        sendJson(res, 200, {
          success: true,
          data: {
            mode: "decentro",
            decentroTxnId: result.response.decentroTxnId,
            status: result.response.status,
            responseCode: result.response.responseCode,
            responseKey: result.response.responseKey,
            documents: result.documents,
          },
        });
      },
    },
    {
      method: "POST",
      path: "/api/digilocker/download",
      handler: async (req, res) => {
        requirePocApiAuth(req);
        const body = (req.body ?? {}) as Record<string, unknown>;
        requireExplicitConsent(body.consent);
        const ownership = readFlowOwnership({
          headers: req.headers,
          body,
        });
        const referenceId = requireString(body.referenceId, "referenceId");
        const initialDecentroTransactionId = requireString(
          body.initialDecentroTransactionId,
          "initialDecentroTransactionId",
        );
        authorizeDigilockerFlow({
          operation: "download",
          pocSessionId: ownership.pocSessionId,
          ownershipToken: ownership.ownershipToken,
          initialDecentroTransactionId,
          referenceId,
        });

        const fileUrn = requireString(body.fileUrn ?? body.uri, "fileUrn");
        const result = await downloadDocument.download({
          initialDecentroTransactionId,
          fileUrn,
          referenceId,
          consent: true,
          consentPurpose: optionalString(body.consentPurpose),
        });

        sendJson(res, 200, {
          success: true,
          data: {
            mode: "decentro",
            decentroTxnId: result.response.decentroTxnId,
            status: result.response.status,
            responseCode: result.response.responseCode,
            responseKey: result.response.responseKey,
            fileUrn: result.fileUrn,
            byteLength: result.file.byteLength,
            note: "File bytes decoded server-side; Base64 is not returned in this JSON response.",
          },
        });
      },
    },
  ];
}
