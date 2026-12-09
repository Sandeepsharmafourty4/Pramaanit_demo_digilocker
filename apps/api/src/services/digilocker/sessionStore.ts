import { randomBytes, randomUUID } from "node:crypto";
import { env } from "../../config/env.js";
import { AppError } from "../../errors.js";
import {
  abstractPathStagingClaim,
  resolveAccessPath,
  type DigilockerAccessPath,
} from "./accessPath.js";

/**
 * In-memory DigiLocker flow continuity for this POC process.
 * Public session fields store opaque ids only — never DigiLocker codes, access
 * tokens, or file bytes. A separate sealed map may hold a one-time authorization
 * code after a configured callback mapping extracts it (Task 5a/6); that value is
 * never returned by toPublicSession and must never be logged.
 */

export type DigilockerFlowStatus =
  | "initiated"
  | "callback_received"
  | "ready"
  | "expired";

export type DigilockerFlowSession = {
  pocSessionId: string;
  /** High-entropy proof of session ownership — never log or return in callback intake notes. */
  ownershipToken: string;
  initialDecentroTransactionId: string;
  initiateReferenceId: string;
  lastReferenceId: string;
  authorizationUrl?: string;
  abstractAccessToken: boolean;
  accessTokenExchanged: boolean;
  status: DigilockerFlowStatus;
  createdAt: string;
  updatedAt: string;
  expiresAt: string;
};

/** Safe fields returnable to the browser (ownership token only at create time). */
export type DigilockerFlowSessionPublic = {
  pocSessionId: string;
  initialDecentroTransactionId: string;
  abstractAccessToken: boolean;
  accessTokenExchanged: boolean;
  accessPath: DigilockerAccessPath;
  /** Always UNKNOWN for abstract path until Decentro staging confirms EXT-5. */
  abstractPathStagingClaim: "UNKNOWN" | null;
  status: DigilockerFlowStatus;
  expiresAt: string;
};

const sessionsByPocId = new Map<string, DigilockerFlowSession>();
const pocIdByTxnId = new Map<string, string>();
/** Server-only one-time digilocker_code stash — never expose via public session. */
const sealedDigilockerCodeByPocId = new Map<string, string>();

function ttlMs(): number {
  return env.DIGILOCKER_SESSION_TTL_MS;
}

function buildExpiry(now: Date): string {
  return new Date(now.getTime() + ttlMs()).toISOString();
}

function clone(row: DigilockerFlowSession): DigilockerFlowSession {
  return { ...row };
}

function isExpired(row: DigilockerFlowSession, now: Date): boolean {
  return now.getTime() >= Date.parse(row.expiresAt);
}

function markExpiredIfNeeded(
  row: DigilockerFlowSession,
  now: Date,
): DigilockerFlowSession {
  if (!isExpired(row, now) || row.status === "expired") {
    return row;
  }
  const expired: DigilockerFlowSession = {
    ...row,
    status: "expired",
    updatedAt: now.toISOString(),
  };
  sessionsByPocId.set(expired.pocSessionId, expired);
  return expired;
}

export function toPublicSession(
  row: DigilockerFlowSession,
): DigilockerFlowSessionPublic {
  const accessPath = resolveAccessPath(row);
  return {
    pocSessionId: row.pocSessionId,
    initialDecentroTransactionId: row.initialDecentroTransactionId,
    abstractAccessToken: row.abstractAccessToken,
    accessTokenExchanged: row.accessTokenExchanged,
    accessPath,
    abstractPathStagingClaim:
      accessPath === "abstract" ? abstractPathStagingClaim() : null,
    status: row.status,
    expiresAt: row.expiresAt,
  };
}

export function saveFlowSession(input: {
  initialDecentroTransactionId: string;
  initiateReferenceId: string;
  authorizationUrl?: string;
  abstractAccessToken: boolean;
  now?: Date;
}): DigilockerFlowSession {
  const now = input.now ?? new Date();
  const existingPocId = pocIdByTxnId.get(input.initialDecentroTransactionId);
  const existing = existingPocId
    ? sessionsByPocId.get(existingPocId)
    : undefined;

  const pocSessionId = existing?.pocSessionId ?? randomUUID();
  const ownershipToken =
    existing?.ownershipToken ?? randomBytes(32).toString("base64url");

  const row: DigilockerFlowSession = {
    pocSessionId,
    ownershipToken,
    initialDecentroTransactionId: input.initialDecentroTransactionId,
    initiateReferenceId: input.initiateReferenceId,
    lastReferenceId: input.initiateReferenceId,
    authorizationUrl: input.authorizationUrl ?? existing?.authorizationUrl,
    abstractAccessToken: input.abstractAccessToken,
    accessTokenExchanged: existing?.accessTokenExchanged ?? false,
    status: "initiated",
    createdAt: existing?.createdAt ?? now.toISOString(),
    updatedAt: now.toISOString(),
    expiresAt: buildExpiry(now),
  };

  sessionsByPocId.set(row.pocSessionId, row);
  pocIdByTxnId.set(row.initialDecentroTransactionId, row.pocSessionId);
  return clone(row);
}

export function touchFlowSessionReference(
  initialDecentroTransactionId: string,
  referenceId: string,
  now: Date = new Date(),
): DigilockerFlowSession | null {
  const pocId = pocIdByTxnId.get(initialDecentroTransactionId);
  if (!pocId) {
    return null;
  }
  const existing = sessionsByPocId.get(pocId);
  if (!existing) {
    return null;
  }
  const current = markExpiredIfNeeded(existing, now);
  if (current.status === "expired" || isExpired(current, now)) {
    return null;
  }

  const row: DigilockerFlowSession = {
    ...current,
    lastReferenceId: referenceId,
    updatedAt: now.toISOString(),
  };
  sessionsByPocId.set(row.pocSessionId, row);
  return clone(row);
}

export function getFlowSession(
  initialDecentroTransactionId: string,
  now: Date = new Date(),
): DigilockerFlowSession | null {
  const pocId = pocIdByTxnId.get(initialDecentroTransactionId);
  if (!pocId) {
    return null;
  }
  return getFlowSessionByPocId(pocId, now);
}

export function getFlowSessionByPocId(
  pocSessionId: string,
  now: Date = new Date(),
): DigilockerFlowSession | null {
  const existing = sessionsByPocId.get(pocSessionId);
  if (!existing) {
    return null;
  }
  return clone(markExpiredIfNeeded(existing, now));
}

/**
 * Verify POC session ownership and optional Decentro txn / reference binding.
 * Never accepts DigiLocker authorization codes.
 */
export function requireOwnedFlowSession(input: {
  pocSessionId: string;
  ownershipToken: string;
  initialDecentroTransactionId?: string;
  referenceId?: string;
  now?: Date;
}): DigilockerFlowSession {
  const now = input.now ?? new Date();
  const existing = sessionsByPocId.get(input.pocSessionId);
  if (!existing) {
    throw new AppError("DigiLocker flow session not found", {
      statusCode: 404,
      code: "session_not_found",
    });
  }

  const row = markExpiredIfNeeded(existing, now);
  if (row.status === "expired" || isExpired(row, now)) {
    throw new AppError("DigiLocker flow session has expired", {
      statusCode: 410,
      code: "session_expired",
    });
  }

  if (row.ownershipToken !== input.ownershipToken) {
    throw new AppError("DigiLocker flow session ownership check failed", {
      statusCode: 403,
      code: "session_ownership_denied",
    });
  }

  if (
    input.initialDecentroTransactionId !== undefined &&
    input.initialDecentroTransactionId !== row.initialDecentroTransactionId
  ) {
    throw new AppError("Transaction id does not match this flow session", {
      statusCode: 403,
      code: "session_txn_mismatch",
    });
  }

  if (
    input.referenceId !== undefined &&
    input.referenceId !== row.initiateReferenceId &&
    input.referenceId !== row.lastReferenceId
  ) {
    throw new AppError("Reference id does not match this flow session", {
      statusCode: 403,
      code: "session_reference_mismatch",
    });
  }

  return clone(row);
}

export function markCallbackReceived(
  pocSessionId: string,
  now: Date = new Date(),
): DigilockerFlowSession {
  const existing = sessionsByPocId.get(pocSessionId);
  if (!existing) {
    throw new AppError("DigiLocker flow session not found", {
      statusCode: 404,
      code: "session_not_found",
    });
  }
  const current = markExpiredIfNeeded(existing, now);
  if (current.status === "expired" || isExpired(current, now)) {
    throw new AppError("DigiLocker flow session has expired", {
      statusCode: 410,
      code: "session_expired",
    });
  }

  /**
   * Abstract path: move to ready without access-token/code (docs default).
   * Explicit path: stay callback_received until access-token succeeds.
   */
  const nextStatus: DigilockerFlowStatus = current.abstractAccessToken
    ? "ready"
    : "callback_received";

  const row: DigilockerFlowSession = {
    ...current,
    status: nextStatus,
    updatedAt: now.toISOString(),
  };
  sessionsByPocId.set(row.pocSessionId, row);
  return clone(row);
}

/**
 * After a successful envelope-only access-token exchange on the explicit path.
 * Does not store DigiLocker codes or provider token fields.
 */
export function markAccessTokenExchanged(
  pocSessionId: string,
  now: Date = new Date(),
): DigilockerFlowSession {
  const existing = sessionsByPocId.get(pocSessionId);
  if (!existing) {
    throw new AppError("DigiLocker flow session not found", {
      statusCode: 404,
      code: "session_not_found",
    });
  }
  const current = markExpiredIfNeeded(existing, now);
  if (current.status === "expired" || isExpired(current, now)) {
    throw new AppError("DigiLocker flow session has expired", {
      statusCode: 410,
      code: "session_expired",
    });
  }
  if (current.abstractAccessToken) {
    throw new AppError(
      "Access-token exchange is not used when abstract_access_token is true",
      {
        statusCode: 409,
        code: "access_token_not_required",
      },
    );
  }

  clearSealedDigilockerCode(pocSessionId);

  const row: DigilockerFlowSession = {
    ...current,
    accessTokenExchanged: true,
    status: "ready",
    updatedAt: now.toISOString(),
  };
  sessionsByPocId.set(row.pocSessionId, row);
  return clone(row);
}

/**
 * One-time server-side stash of digilocker_code after configured callback mapping.
 * Never include this in API responses or logs.
 */
export function stashSealedDigilockerCode(
  pocSessionId: string,
  digilockerCode: string,
): void {
  const trimmed = digilockerCode.trim();
  if (!trimmed) {
    return;
  }
  sealedDigilockerCodeByPocId.set(pocSessionId, trimmed);
}

/** Peek without consuming — used to report digilockerCodeExtracted safely. */
export function hasSealedDigilockerCode(pocSessionId: string): boolean {
  return sealedDigilockerCodeByPocId.has(pocSessionId);
}

/** Consume sealed code once for access-token exchange. */
export function takeSealedDigilockerCode(pocSessionId: string): string | null {
  const value = sealedDigilockerCodeByPocId.get(pocSessionId) ?? null;
  sealedDigilockerCodeByPocId.delete(pocSessionId);
  return value;
}

export function clearSealedDigilockerCode(pocSessionId: string): void {
  sealedDigilockerCodeByPocId.delete(pocSessionId);
}

/** Test helper — clears in-memory maps. */
export function clearFlowSessionsForTests(): void {
  sessionsByPocId.clear();
  pocIdByTxnId.clear();
  sealedDigilockerCodeByPocId.clear();
}
