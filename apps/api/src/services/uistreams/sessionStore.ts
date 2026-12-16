import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { env } from "../../config/env.js";
import { AppError } from "../../errors.js";
import type { UistreamsDocumentSummary, UistreamsSealedFile } from "./documentSummary.js";
import type { UistreamsCallbackOutcome } from "./responseKeys.js";

function ownershipTokensMatch(presented: string, expected: string): boolean {
  const a = Buffer.from(presented, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.byteLength !== b.byteLength) {
    return false;
  }
  return timingSafeEqual(a, b);
}

/**
 * In-memory Atomic UIStreams flow continuity — separate from Classic DigiLocker
 * sessionStore. Never log sealed Base64, ownership tokens, or identity fields.
 */

export type UistreamsFlowStatus =
  | "initiated"
  | "callback_received"
  | "documents_ready"
  | "documents_partial"
  | "polling"
  | "failed"
  | "timed_out"
  | "terminated"
  | "expired";

export type UistreamsFlowSession = {
  provider: "uistreams";
  pocSessionId: string;
  ownershipToken: string;
  decentroTxnId: string;
  referenceId: string;
  uistream: string;
  /** How uistream was chosen (requirement map / explicit / env). */
  uistreamSource?:
    | "requirement_mapping"
    | "explicit_uistream"
    | "env_default";
  /** Student journey requirement correlated to this Decentro session. */
  requirementId?: string;
  documentTypeCode?: string;
  requirementName?: string;
  /** Confirmed initiate response field data.url */
  url: string;
  status: UistreamsFlowStatus;
  lastResponseKey?: string;
  lastCallbackStatus?: string;
  lastCallbackMessage?: string;
  lastOutcome?: UistreamsCallbackOutcome;
  lastCallbackAt?: string;
  lastIdempotencyFingerprint?: string;
  documents: UistreamsDocumentSummary[];
  createdAt: string;
  updatedAt: string;
  expiresAt: string;
};

export type UistreamsFlowSessionPublic = {
  provider: "uistreams";
  pocSessionId: string;
  decentroTxnId: string;
  referenceId: string;
  uistream: string;
  uistreamSource?: UistreamsFlowSession["uistreamSource"];
  requirementId?: string;
  documentTypeCode?: string;
  requirementName?: string;
  status: UistreamsFlowStatus;
  lastResponseKey?: string;
  lastCallbackStatus?: string;
  lastCallbackMessage?: string;
  lastOutcome?: UistreamsCallbackOutcome;
  documentCount: number;
  expiresAt: string;
};

const sessionsByPocId = new Map<string, UistreamsFlowSession>();
const pocIdByTxnId = new Map<string, string>();
const pocIdByReferenceId = new Map<string, string>();
const sealedFilesByPocId = new Map<string, UistreamsSealedFile[]>();

function ttlMs(): number {
  return env.DIGILOCKER_SESSION_TTL_MS;
}

function buildExpiry(now: Date): string {
  return new Date(now.getTime() + ttlMs()).toISOString();
}

function clone(row: UistreamsFlowSession): UistreamsFlowSession {
  return {
    ...row,
    documents: row.documents.map((doc) => ({ ...doc })),
  };
}

function isExpired(row: UistreamsFlowSession, now: Date): boolean {
  return now.getTime() >= Date.parse(row.expiresAt);
}

function outcomeToStatus(outcome: UistreamsCallbackOutcome): UistreamsFlowStatus {
  switch (outcome) {
    case "documents_ready":
      return "documents_ready";
    case "documents_partial":
      return "documents_partial";
    case "polling":
      return "polling";
    case "timed_out":
      return "timed_out";
    case "terminated":
      return "terminated";
    case "failed":
      return "failed";
    case "session_event":
      return "callback_received";
    default:
      return "callback_received";
  }
}

export function toPublicUistreamsSession(
  row: UistreamsFlowSession,
): UistreamsFlowSessionPublic {
  return {
    provider: "uistreams",
    pocSessionId: row.pocSessionId,
    decentroTxnId: row.decentroTxnId,
    referenceId: row.referenceId,
    uistream: row.uistream,
    uistreamSource: row.uistreamSource,
    requirementId: row.requirementId,
    documentTypeCode: row.documentTypeCode,
    requirementName: row.requirementName,
    status: row.status,
    lastResponseKey: row.lastResponseKey,
    lastCallbackStatus: row.lastCallbackStatus,
    lastCallbackMessage: row.lastCallbackMessage,
    lastOutcome: row.lastOutcome,
    documentCount: row.documents.length,
    expiresAt: row.expiresAt,
  };
}

export function saveUistreamsFlowSession(input: {
  decentroTxnId: string;
  referenceId: string;
  uistream: string;
  url: string;
  requirementId?: string;
  documentTypeCode?: string;
  requirementName?: string;
  uistreamSource?: UistreamsFlowSession["uistreamSource"];
  now?: Date;
}): UistreamsFlowSession {
  const now = input.now ?? new Date();
  const existingPocId = pocIdByTxnId.get(input.decentroTxnId);
  const existing = existingPocId
    ? sessionsByPocId.get(existingPocId)
    : undefined;

  const pocSessionId = existing?.pocSessionId ?? randomUUID();
  const ownershipToken =
    existing?.ownershipToken ?? randomBytes(32).toString("base64url");

  const row: UistreamsFlowSession = {
    provider: "uistreams",
    pocSessionId,
    ownershipToken,
    decentroTxnId: input.decentroTxnId,
    referenceId: input.referenceId,
    uistream: input.uistream,
    uistreamSource: input.uistreamSource ?? existing?.uistreamSource,
    requirementId: input.requirementId ?? existing?.requirementId,
    documentTypeCode: input.documentTypeCode ?? existing?.documentTypeCode,
    requirementName: input.requirementName ?? existing?.requirementName,
    url: input.url,
    status: "initiated",
    documents: existing?.documents ?? [],
    lastResponseKey: existing?.lastResponseKey,
    lastCallbackStatus: existing?.lastCallbackStatus,
    lastCallbackMessage: existing?.lastCallbackMessage,
    lastOutcome: existing?.lastOutcome,
    lastCallbackAt: existing?.lastCallbackAt,
    lastIdempotencyFingerprint: existing?.lastIdempotencyFingerprint,
    createdAt: existing?.createdAt ?? now.toISOString(),
    updatedAt: now.toISOString(),
    expiresAt: buildExpiry(now),
  };

  sessionsByPocId.set(row.pocSessionId, row);
  pocIdByTxnId.set(row.decentroTxnId, row.pocSessionId);
  pocIdByReferenceId.set(row.referenceId, row.pocSessionId);
  return clone(row);
}

export function getUistreamsFlowSessionByPocId(
  pocSessionId: string,
  now: Date = new Date(),
): UistreamsFlowSession | null {
  const existing = sessionsByPocId.get(pocSessionId);
  if (!existing) {
    return null;
  }
  if (isExpired(existing, now) && existing.status !== "expired") {
    const expired: UistreamsFlowSession = {
      ...existing,
      status: "expired",
      updatedAt: now.toISOString(),
    };
    sessionsByPocId.set(pocSessionId, expired);
    sealedFilesByPocId.delete(pocSessionId);
    return clone(expired);
  }
  return clone(existing);
}

export function getUistreamsFlowSessionByTxnId(
  decentroTxnId: string,
  now: Date = new Date(),
): UistreamsFlowSession | null {
  const pocId = pocIdByTxnId.get(decentroTxnId);
  if (!pocId) {
    return null;
  }
  return getUistreamsFlowSessionByPocId(pocId, now);
}

export function requireOwnedUistreamsFlowSession(input: {
  pocSessionId: string;
  ownershipToken: string;
  now?: Date;
}): UistreamsFlowSession {
  const row = getUistreamsFlowSessionByPocId(
    input.pocSessionId,
    input.now ?? new Date(),
  );
  if (!row) {
    throw new AppError("UIStreams flow session not found", {
      statusCode: 404,
      code: "session_not_found",
    });
  }
  if (row.status === "expired") {
    throw new AppError("UIStreams flow session expired", {
      statusCode: 410,
      code: "session_expired",
    });
  }
  if (!ownershipTokensMatch(input.ownershipToken, row.ownershipToken)) {
    throw new AppError("UIStreams flow ownership mismatch", {
      statusCode: 403,
      code: "forbidden",
    });
  }
  return row;
}

export function applyUistreamsCallback(input: {
  decentroTxnId: string;
  responseKey: string;
  callbackStatus: string;
  message?: string;
  outcome: UistreamsCallbackOutcome;
  fingerprint: string;
  documents: UistreamsDocumentSummary[];
  sealedFiles: UistreamsSealedFile[];
  now?: Date;
}): { session: UistreamsFlowSession; duplicate: boolean } {
  const now = input.now ?? new Date();
  const existing = getUistreamsFlowSessionByTxnId(input.decentroTxnId, now);
  if (!existing) {
    throw new AppError("UIStreams flow session not found for callback", {
      statusCode: 404,
      code: "session_not_found",
    });
  }
  if (existing.status === "expired") {
    throw new AppError("UIStreams flow session expired", {
      statusCode: 410,
      code: "session_expired",
    });
  }

  if (existing.lastIdempotencyFingerprint === input.fingerprint) {
    return { session: existing, duplicate: true };
  }

  const status = outcomeToStatus(input.outcome);
  const replaceDocuments =
    input.documents.length > 0 ||
    input.outcome === "documents_ready" ||
    input.outcome === "documents_partial" ||
    input.outcome === "polling";

  const row: UistreamsFlowSession = {
    ...existing,
    status,
    lastResponseKey: input.responseKey,
    lastCallbackStatus: input.callbackStatus,
    lastCallbackMessage: input.message,
    lastOutcome: input.outcome,
    lastCallbackAt: now.toISOString(),
    lastIdempotencyFingerprint: input.fingerprint,
    documents: replaceDocuments ? input.documents : existing.documents,
    updatedAt: now.toISOString(),
  };

  sessionsByPocId.set(row.pocSessionId, row);
  if (replaceDocuments) {
    sealedFilesByPocId.set(row.pocSessionId, input.sealedFiles);
  }
  return { session: clone(row), duplicate: false };
}

export function listSealedUistreamsFiles(
  pocSessionId: string,
): UistreamsSealedFile[] {
  return (sealedFilesByPocId.get(pocSessionId) ?? []).map((file) => ({
    ...file,
  }));
}

export function takeSealedUistreamsFile(
  pocSessionId: string,
  documentId: string,
  kind?: string,
): UistreamsSealedFile | null {
  const files = sealedFilesByPocId.get(pocSessionId) ?? [];
  const match = files.find(
    (file) =>
      file.documentId === documentId &&
      (kind === undefined || file.kind === kind),
  );
  return match ? { ...match } : null;
}

export function clearUistreamsFlowSessionsForTests(): void {
  sessionsByPocId.clear();
  pocIdByTxnId.clear();
  pocIdByReferenceId.clear();
  sealedFilesByPocId.clear();
}
