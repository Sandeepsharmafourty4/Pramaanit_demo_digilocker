import { env } from "../config/env.js";
import { AppError } from "../errors.js";
import { decentroClient, type DecentroClient } from "../services/decentro/client.js";
import { requireExplicitConsent } from "../services/digilocker/consent.js";
import { decodeDigilockerFileBase64 } from "../services/digilocker/filePayload.js";
import {
  describeUistreamsCallbackForgeProtection,
  getUistreamsVendorCallbackPath,
} from "../services/uistreams/callbackPath.js";
import { DECENTRO_UISTREAMS_ENDPOINTS } from "../services/uistreams/endpoints.js";
import {
  assertUistreamsEnabled,
  isUistreamsEnabled,
  uistreamsIntegrationStatus,
} from "../services/uistreams/featureFlag.js";
import { UistreamsInitiateService } from "../services/uistreams/initiate.js";
import type { UistreamsServiceOptions } from "../services/uistreams/serviceOptions.js";
import {
  requireOwnedUistreamsFlowSession,
  takeSealedUistreamsFile,
  toPublicUistreamsSession,
} from "../services/uistreams/sessionStore.js";
import {
  assertUistreamsVendorCallbackAuth,
  handleUistreamsVendorCallback,
} from "../services/uistreams/vendorCallback.js";
import { requirePocApiAuth } from "./auth.js";
import { readFlowOwnership } from "./ownership.js";
import { sendJson } from "./response.js";
import type { Route } from "./types.js";
import {
  optionalBoolean,
  optionalString,
  requireString,
  safeUrlHost,
} from "./validation.js";

export type UistreamsRouteDeps = {
  decentroClient?: DecentroClient;
  serviceOptions?: UistreamsServiceOptions;
};

/**
 * Atomic UIStreams routes — parallel to Classic DigiLocker.
 * Vendor callback is public (optional shared-secret header when configured).
 */
export function createUistreamsRoutes(deps: UistreamsRouteDeps = {}): Route[] {
  const client = deps.decentroClient ?? decentroClient;
  const serviceOptions = deps.serviceOptions ?? {};
  const initiate = new UistreamsInitiateService(client, serviceOptions);

  return [
    {
      method: "GET",
      path: "/api/digilocker/uistreams/health",
      handler: (_req, res) => {
        sendJson(res, 200, {
          success: true,
          data: {
            service: "digilocker-document-poc",
            status: "ok",
            mode: "decentro_uistreams",
            ...uistreamsIntegrationStatus(),
            recordedEndpoints: DECENTRO_UISTREAMS_ENDPOINTS,
            callbackUrlHostOnly: env.DIGILOCKER_UISTREAMS_CALLBACK_URL
              ? safeUrlHost(env.DIGILOCKER_UISTREAMS_CALLBACK_URL)
              : null,
            redirectUrlHostOnly: safeUrlHost(
              env.DIGILOCKER_UISTREAMS_REDIRECT_URL ||
                env.DIGILOCKER_REDIRECT_URL,
            ),
            // Never echo the ingress token on the public health endpoint.
            vendorCallbackPathTemplate: env.DIGILOCKER_UISTREAMS_CALLBACK_INGRESS_TOKEN
              ? "/api/digilocker/uistreams/callback/<ingress-token>"
              : "/api/digilocker/uistreams/callback",
            vendorCallbackPathConfigured: Boolean(
              getUistreamsVendorCallbackPath(),
            ),
            callbackForgeProtection: describeUistreamsCallbackForgeProtection(),
            auth: {
              uistreamsRoutesRequireBearer: true,
              healthIsPublic: true,
              vendorCallbackIsPublic: true,
              vendorCallbackSharedSecretConfigured: Boolean(
                env.DIGILOCKER_UISTREAMS_CALLBACK_SHARED_SECRET,
              ),
              vendorCallbackIngressTokenConfigured: Boolean(
                env.DIGILOCKER_UISTREAMS_CALLBACK_INGRESS_TOKEN,
              ),
            },
            pendingVendorConfirmation: [
              "callback_url_allowlist_registration",
              "callback_authentication_method",
              "callback_acknowledgement_body",
              "callback_retry_policy",
            ],
            stagingNotes: [
              "Decentro returns responseKey error_callback_url (E00009) until support@decentro.tech allowlists the staging callback_url host/path.",
              "Ingress-token path is required for forge protection; register the full callback_url Decentro will POST to (aligned path includes ingress token).",
            ],
          },
        });
      },
    },
    {
      method: "POST",
      path: "/api/digilocker/uistreams/session",
      handler: async (req, res) => {
        requirePocApiAuth(req);
        const body = (req.body ?? {}) as Record<string, unknown>;
        requireExplicitConsent(body.consent);

        const result = await initiate.initiate({
          consent: true,
          referenceId: optionalString(body.referenceId),
          purpose: optionalString(body.purpose),
          callbackUrl: optionalString(body.callbackUrl),
          redirectUrl: optionalString(body.redirectUrl),
          uistream: optionalString(body.uistream),
          additionalData: body.additionalData,
          skipSurvey: optionalBoolean(body.skipSurvey),
          disableMultipleTabs: optionalBoolean(body.disableMultipleTabs),
          language: optionalString(body.language),
          forceAadhaar: optionalBoolean(body.forceAadhaar),
          forceMobile: optionalBoolean(body.forceMobile),
          clearCookies: optionalBoolean(body.clearCookies),
          enableNameMatch: optionalBoolean(body.enableNameMatch),
          nameMatchCutoff:
            typeof body.nameMatchCutoff === "number"
              ? body.nameMatchCutoff
              : undefined,
        });

        sendJson(res, 200, {
          success: true,
          data: {
            mode: "uistreams",
            uistreamsEnabled: isUistreamsEnabled(),
            decentroTxnId: result.decentroTxnId,
            initialDecentroTransactionId: result.decentroTxnId,
            referenceId: result.flowSession.referenceId,
            url: result.data.url,
            status: result.status,
            responseCode: result.responseCode,
            response_key: result.response_key,
            responseKey: result.responseKeyNormalized,
            message: result.message,
            pocSessionId: result.pocSessionId,
            ownershipToken: result.ownershipToken,
            flowExpiresAt: result.flowExpiresAt,
            flow: toPublicUistreamsSession(result.flowSession),
          },
        });
      },
    },
    {
      method: "POST",
      path: getUistreamsVendorCallbackPath(),
      handler: (req, res) => {
        // Reject callbacks while the feature is disabled (stale sessions cannot be poisoned).
        assertUistreamsEnabled("uistreams_callback");
        assertUistreamsVendorCallbackAuth(req.headers);
        if (!req.body || typeof req.body !== "object") {
          throw new AppError("UIStreams callback body required", {
            statusCode: 400,
            code: "validation_error",
          });
        }
        const result = handleUistreamsVendorCallback(req.body);
        // Minimal ack only — do not return session/ownership metadata to the public webhook.
        sendJson(res, 200, {
          success: true,
          data: {
            acknowledged: true,
            duplicate: result.duplicate,
          },
        });
      },
    },
    {
      method: "GET",
      path: "/api/digilocker/uistreams/status",
      handler: (req, res) => {
        requirePocApiAuth(req);
        // Headers only — never accept ownershipToken from query (access-log leakage).
        const ownership = readFlowOwnership({
          headers: req.headers,
        });
        const session = requireOwnedUistreamsFlowSession({
          pocSessionId: ownership.pocSessionId,
          ownershipToken: ownership.ownershipToken,
        });
        sendJson(res, 200, {
          success: true,
          data: {
            mode: "uistreams",
            flow: toPublicUistreamsSession(session),
            documents: session.documents.map((doc) => ({
              id: doc.id,
              sourceKey: doc.sourceKey,
              name: doc.name,
              doctype: doc.doctype,
              issuer: doc.issuer,
              uri: doc.uri,
              mime: doc.mime,
              hasFilePayload: doc.hasFilePayload,
              payloadKinds: doc.payloadKinds,
              estimatedEncodedChars: doc.estimatedEncodedChars,
              itemStatus: doc.itemStatus,
              itemMessage: doc.itemMessage,
            })),
          },
        });
      },
    },
    {
      method: "POST",
      path: "/api/digilocker/uistreams/download",
      handler: (req, res) => {
        requirePocApiAuth(req);
        const body = (req.body ?? {}) as Record<string, unknown>;
        requireExplicitConsent(body.consent);
        const ownership = readFlowOwnership({
          headers: req.headers,
          body,
        });
        const session = requireOwnedUistreamsFlowSession({
          pocSessionId: ownership.pocSessionId,
          ownershipToken: ownership.ownershipToken,
        });
        const documentId = requireString(body.documentId, "documentId");
        const kind = optionalString(body.kind);
        const sealed = takeSealedUistreamsFile(
          session.pocSessionId,
          documentId,
          kind,
        );
        if (!sealed) {
          throw new AppError("UIStreams sealed document payload not available", {
            statusCode: 404,
            code: "document_not_found",
          });
        }
        const decoded = decodeDigilockerFileBase64(sealed.base64);
        sendJson(res, 200, {
          success: true,
          data: {
            documentId: sealed.documentId,
            sourceKey: sealed.sourceKey,
            kind: sealed.kind,
            fileName: sealed.fileName,
            mimeType: sealed.mimeType,
            byteLength: decoded.byteLength,
            note: "Base64 decoded server-side; raw bytes are not returned to the browser.",
          },
        });
      },
    },
  ];
}
