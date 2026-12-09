import { createHash, timingSafeEqual } from "node:crypto";
import { env } from "../../config/env.js";
import { AppError } from "../../errors.js";
import { logger } from "../../logging.js";
import {
  callbackIdempotencyFingerprint,
  summarizeUistreamsCallbackData,
} from "./documentSummary.js";
import {
  classifyUistreamsCallbackResponseKey,
  isKnownUistreamsCallbackResponseKey,
} from "./responseKeys.js";
import {
  applyUistreamsCallback,
  toPublicUistreamsSession,
  type UistreamsFlowSession,
} from "./sessionStore.js";
import { parseUistreamsVendorCallback } from "./schemas.js";

/**
 * Vendor callback authentication is NOT documented in the Atomic/DigiLocker
 * UIStreams guides inspected for this POC.
 * Optional shared secret via DIGILOCKER_UISTREAMS_CALLBACK_SHARED_SECRET:
 * require header x-uistreams-callback-secret when configured.
 * Correlation requires a known initialDecentroTxnId session.
 */

export type VendorCallbackHandleResult = {
  duplicate: boolean;
  acknowledged: true;
  session: UistreamsFlowSession;
  publicFlow: ReturnType<typeof toPublicUistreamsSession>;
  outcome: ReturnType<typeof classifyUistreamsCallbackResponseKey>;
  knownResponseKey: boolean;
  dataKeys: string[];
};

function secretsMatch(presented: string, expected: string): boolean {
  const a = Buffer.from(presented, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.byteLength !== b.byteLength) {
    return false;
  }
  return timingSafeEqual(a, b);
}

export function assertUistreamsVendorCallbackAuth(
  headers: Record<string, string | string[] | undefined>,
): void {
  const expected = env.DIGILOCKER_UISTREAMS_CALLBACK_SHARED_SECRET;
  if (!expected) {
    return;
  }
  const raw = headers["x-uistreams-callback-secret"];
  const presented = Array.isArray(raw) ? raw[0] : raw;
  if (!presented || !secretsMatch(presented, expected)) {
    throw new AppError("UIStreams callback authentication failed", {
      statusCode: 401,
      code: "unauthorized",
    });
  }
}

export function handleUistreamsVendorCallback(
  rawBody: unknown,
): VendorCallbackHandleResult {
  const payload = parseUistreamsVendorCallback(rawBody, "uistreams_callback");
  const responseKey = payload.responseKey;
  const outcome = classifyUistreamsCallbackResponseKey(responseKey);
  const summary = summarizeUistreamsCallbackData(payload.data);
  const sealedEncodedChars = summary.sealedFiles.reduce(
    (sum, file) => sum + file.base64.length,
    0,
  );
  const fingerprint = callbackIdempotencyFingerprint({
    initialDecentroTxnId: payload.initialDecentroTxnId,
    responseKey,
    status: payload.status,
    dataKeys: summary.dataKeys,
    documentCount: summary.documents.length,
    sealedEncodedChars,
  });

  const { session, duplicate } = applyUistreamsCallback({
    decentroTxnId: payload.initialDecentroTxnId,
    responseKey,
    callbackStatus: payload.status,
    message: payload.message,
    outcome,
    fingerprint,
    documents: summary.documents,
    sealedFiles: summary.sealedFiles,
  });

  logger.info(
    {
      operation: "uistreams_callback",
      pocSessionId: session.pocSessionId,
      decentroTxnIdHash: createHash("sha256")
        .update(payload.initialDecentroTxnId)
        .digest("hex")
        .slice(0, 12),
      responseKey,
      outcome,
      duplicate,
      documentCount: session.documents.length,
      dataKeys: summary.dataKeys,
      knownResponseKey: isKnownUistreamsCallbackResponseKey(responseKey),
    },
    "uistreams_callback_processed",
  );

  return {
    duplicate,
    acknowledged: true,
    session,
    publicFlow: toPublicUistreamsSession(session),
    outcome,
    knownResponseKey: isKnownUistreamsCallbackResponseKey(responseKey),
    dataKeys: summary.dataKeys,
  };
}
