import { createHash } from "node:crypto";
import { env } from "../../config/env.js";
import { logger } from "../../logging.js";
import { handleUistreamsVendorCallback } from "./vendorCallback.js";
import type { UistreamsFlowSession } from "./sessionStore.js";
import {
  getUistreamsFlowSessionByPocId,
} from "./sessionStore.js";

export type RelayPullResult =
  | { attempted: false; reason: string }
  | {
      attempted: true;
      claimed: false;
      reason: string;
      relayHost?: string;
    }
  | {
      attempted: true;
      claimed: true;
      session: UistreamsFlowSession;
      relayHost: string;
    };

function txnHashPrefix(txnId: string): string {
  return createHash("sha256").update(txnId).digest("hex").slice(0, 12);
}

export function readCallbackRelayOrigin(
  source: NodeJS.ProcessEnv | Record<string, string | undefined> = process.env,
): string | undefined {
  const raw = source.DIGILOCKER_UISTREAMS_CALLBACK_RELAY_ORIGIN?.trim();
  return raw && raw.length > 0 ? raw.replace(/\/$/, "") : undefined;
}

/**
 * When local initiate used an allowlisted remote callback_url (e.g. Render),
 * Decentro POSTs there. Local status can claim a buffered orphan callback from
 * that host and apply it to the local in-memory session.
 *
 * Never logs Authorization headers or callback bodies.
 */
export async function tryPullAndApplyRelayCallback(input: {
  pocSessionId: string;
  ownershipToken: string;
  fetchImpl?: typeof fetch;
}): Promise<RelayPullResult> {
  const relayOrigin = readCallbackRelayOrigin();
  if (!relayOrigin) {
    return { attempted: false, reason: "relay_origin_unset" };
  }

  const session = getUistreamsFlowSessionByPocId(input.pocSessionId);
  if (!session) {
    return { attempted: false, reason: "session_not_found" };
  }

  // Only pull while waiting for vendor results — avoid re-fetch after success.
  if (
    session.status !== "initiated" &&
    session.status !== "callback_received" &&
    session.status !== "polling"
  ) {
    return { attempted: false, reason: `status_${session.status}` };
  }

  if (session.documents.length > 0) {
    return { attempted: false, reason: "documents_already_present" };
  }

  let relayHost = "unknown";
  try {
    relayHost = new URL(relayOrigin).host;
  } catch {
    return { attempted: false, reason: "relay_origin_invalid" };
  }

  const token = env.POC_API_ACCESS_TOKEN;
  const url = new URL(
    "/api/digilocker/uistreams/relay/claim",
    `${relayOrigin}/`,
  );
  url.searchParams.set("initialDecentroTxnId", session.decentroTxnId);

  const fetchImpl = input.fetchImpl ?? fetch;

  logger.info(
    {
      operation: "uistreams_relay_claim_start",
      relayHost,
      decentroTxnIdHash: txnHashPrefix(session.decentroTxnId),
      pocSessionId: session.pocSessionId,
      localStatus: session.status,
    },
    "uistreams_relay_claim_start",
  );

  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: "POST",
      headers: {
        accept: "application/json",
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        initialDecentroTxnId: session.decentroTxnId,
      }),
    });
  } catch (error) {
    logger.warn(
      {
        operation: "uistreams_relay_claim_network_error",
        relayHost,
        decentroTxnIdHash: txnHashPrefix(session.decentroTxnId),
        errorName: error instanceof Error ? error.name : "unknown",
      },
      "uistreams_relay_claim_network_error",
    );
    return {
      attempted: true,
      claimed: false,
      reason: "relay_network_error",
      relayHost,
    };
  }

  if (response.status === 404) {
    return {
      attempted: true,
      claimed: false,
      reason: "relay_empty",
      relayHost,
    };
  }

  if (!response.ok) {
    logger.warn(
      {
        operation: "uistreams_relay_claim_failed",
        relayHost,
        statusCode: response.status,
        decentroTxnIdHash: txnHashPrefix(session.decentroTxnId),
      },
      "uistreams_relay_claim_failed",
    );
    return {
      attempted: true,
      claimed: false,
      reason: `relay_http_${response.status}`,
      relayHost,
    };
  }

  const json = (await response.json()) as {
    success?: boolean;
    data?: { payload?: unknown; claimed?: boolean };
  };

  const payload = json.data?.payload;
  if (!payload || typeof payload !== "object") {
    return {
      attempted: true,
      claimed: false,
      reason: "relay_payload_missing",
      relayHost,
    };
  }

  const applied = handleUistreamsVendorCallback(payload);
  logger.info(
    {
      operation: "uistreams_relay_claim_applied",
      relayHost,
      decentroTxnIdHash: txnHashPrefix(session.decentroTxnId),
      pocSessionId: applied.session.pocSessionId,
      outcome: applied.outcome,
      documentCount: applied.session.documents.length,
      duplicate: applied.duplicate,
    },
    "uistreams_relay_claim_applied",
  );

  return {
    attempted: true,
    claimed: true,
    session: applied.session,
    relayHost,
  };
}
