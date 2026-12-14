import { createHash } from "node:crypto";
import { env } from "../../config/env.js";
import { AppError } from "../../errors.js";
import { logger } from "../../logging.js";

/**
 * In-memory buffer for vendor UIStreams callbacks that arrive before/without a
 * local session (typical when Decentro POSTs to an allowlisted public host while
 * initiate ran on a different process). Never log payload bodies.
 */

export type OrphanCallbackRecord = {
  initialDecentroTxnId: string;
  receivedAt: string;
  expiresAt: string;
  /** Raw vendor JSON body — held only in memory. */
  payload: unknown;
  payloadBytes: number;
};

const orphansByTxnId = new Map<string, OrphanCallbackRecord>();
let bufferEnabledOverrideForTests: boolean | undefined;

export function setOrphanCallbackBufferEnabledForTests(enabled: boolean): void {
  bufferEnabledOverrideForTests = enabled;
}

export function resetOrphanCallbackBufferEnabledForTests(): void {
  bufferEnabledOverrideForTests = undefined;
}

function ttlMs(): number {
  return env.DIGILOCKER_UISTREAMS_ORPHAN_CALLBACK_TTL_MS;
}

function maxBytes(): number {
  return env.DIGILOCKER_UISTREAMS_CALLBACK_MAX_BYTES;
}

function maxEntries(): number {
  return env.DIGILOCKER_UISTREAMS_ORPHAN_CALLBACK_MAX_ENTRIES;
}

function txnHashPrefix(txnId: string): string {
  return createHash("sha256").update(txnId).digest("hex").slice(0, 12);
}

function purgeExpired(now: Date = new Date()): void {
  for (const [key, row] of orphansByTxnId) {
    if (now.getTime() >= Date.parse(row.expiresAt)) {
      orphansByTxnId.delete(key);
    }
  }
}

export function isOrphanCallbackBufferEnabled(): boolean {
  return (
    bufferEnabledOverrideForTests ??
    env.DIGILOCKER_UISTREAMS_BUFFER_ORPHAN_CALLBACKS === true
  );
}

export function clearOrphanCallbacksForTests(): void {
  orphansByTxnId.clear();
}

export function orphanCallbackBufferStats(): {
  enabled: boolean;
  entryCount: number;
  ttlMs: number;
  maxEntries: number;
} {
  purgeExpired();
  return {
    enabled: isOrphanCallbackBufferEnabled(),
    entryCount: orphansByTxnId.size,
    ttlMs: ttlMs(),
    maxEntries: maxEntries(),
  };
}

/**
 * Store a vendor callback when no in-process session exists.
 * Replaces any prior buffer for the same txn id.
 */
export function bufferOrphanUistreamsCallback(input: {
  initialDecentroTxnId: string;
  payload: unknown;
  now?: Date;
}): { buffered: true; txnHashPrefix: string; expiresAt: string } {
  if (!isOrphanCallbackBufferEnabled()) {
    throw new AppError("UIStreams orphan callback buffer is disabled", {
      statusCode: 503,
      code: "orphan_callback_buffer_disabled",
    });
  }

  const now = input.now ?? new Date();
  purgeExpired(now);

  const encoded = Buffer.byteLength(JSON.stringify(input.payload), "utf8");
  if (encoded > maxBytes()) {
    throw new AppError("UIStreams orphan callback exceeds size limit", {
      statusCode: 413,
      code: "orphan_callback_too_large",
      details: { maxBytes: maxBytes() },
    });
  }

  while (orphansByTxnId.size >= maxEntries()) {
    const oldestKey = orphansByTxnId.keys().next().value;
    if (oldestKey === undefined) break;
    orphansByTxnId.delete(oldestKey);
  }

  const expiresAt = new Date(now.getTime() + ttlMs()).toISOString();
  orphansByTxnId.set(input.initialDecentroTxnId, {
    initialDecentroTxnId: input.initialDecentroTxnId,
    receivedAt: now.toISOString(),
    expiresAt,
    payload: input.payload,
    payloadBytes: encoded,
  });

  logger.info(
    {
      operation: "uistreams_orphan_callback_buffered",
      decentroTxnIdHash: txnHashPrefix(input.initialDecentroTxnId),
      payloadBytes: encoded,
      expiresAt,
      entryCount: orphansByTxnId.size,
    },
    "uistreams_orphan_callback_buffered",
  );

  return {
    buffered: true,
    txnHashPrefix: txnHashPrefix(input.initialDecentroTxnId),
    expiresAt,
  };
}

/** Peek without consuming (tests / diagnostics — never expose payload over HTTP). */
export function hasOrphanUistreamsCallback(
  initialDecentroTxnId: string,
  now: Date = new Date(),
): boolean {
  purgeExpired(now);
  return orphansByTxnId.has(initialDecentroTxnId);
}

/**
 * Consume a buffered callback (one-shot). Returns null when missing/expired.
 */
export function takeOrphanUistreamsCallback(
  initialDecentroTxnId: string,
  now: Date = new Date(),
): OrphanCallbackRecord | null {
  purgeExpired(now);
  const row = orphansByTxnId.get(initialDecentroTxnId);
  if (!row) {
    return null;
  }
  orphansByTxnId.delete(initialDecentroTxnId);
  logger.info(
    {
      operation: "uistreams_orphan_callback_claimed",
      decentroTxnIdHash: txnHashPrefix(initialDecentroTxnId),
      payloadBytes: row.payloadBytes,
      ageMs: now.getTime() - Date.parse(row.receivedAt),
    },
    "uistreams_orphan_callback_claimed",
  );
  return row;
}
