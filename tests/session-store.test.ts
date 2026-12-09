import assert from "node:assert/strict";
import { describe, it, beforeEach } from "node:test";
import { AppError } from "../apps/api/src/errors.js";
import {
  clearFlowSessionsForTests,
  getFlowSession,
  requireOwnedFlowSession,
  saveFlowSession,
  markCallbackReceived,
} from "../apps/api/src/services/digilocker/sessionStore.js";

describe("DigiLocker flow session store", () => {
  beforeEach(() => {
    clearFlowSessionsForTests();
  });

  it("saves session with ownership tokens and retrieves by txn id", () => {
    const row = saveFlowSession({
      initialDecentroTransactionId: "TXN-1",
      initiateReferenceId: "ref-1",
      abstractAccessToken: true,
      authorizationUrl: "https://example.test/auth",
    });

    assert.ok(row.pocSessionId);
    assert.ok(row.ownershipToken.length >= 16);
    assert.equal(row.status, "initiated");

    const loaded = getFlowSession("TXN-1");
    assert.ok(loaded);
    assert.equal(loaded?.pocSessionId, row.pocSessionId);
    assert.equal(loaded?.ownershipToken, row.ownershipToken);
  });

  it("enforces ownership and txn binding", () => {
    const row = saveFlowSession({
      initialDecentroTransactionId: "TXN-2",
      initiateReferenceId: "ref-2",
      abstractAccessToken: true,
    });

    assert.throws(
      () =>
        requireOwnedFlowSession({
          pocSessionId: row.pocSessionId,
          ownershipToken: "wrong-token",
        }),
      (err: unknown) =>
        err instanceof AppError && err.code === "session_ownership_denied",
    );

    assert.throws(
      () =>
        requireOwnedFlowSession({
          pocSessionId: row.pocSessionId,
          ownershipToken: row.ownershipToken,
          initialDecentroTransactionId: "OTHER-TXN",
        }),
      (err: unknown) =>
        err instanceof AppError && err.code === "session_txn_mismatch",
    );

    const ok = requireOwnedFlowSession({
      pocSessionId: row.pocSessionId,
      ownershipToken: row.ownershipToken,
      initialDecentroTransactionId: "TXN-2",
      referenceId: "ref-2",
    });
    assert.equal(ok.pocSessionId, row.pocSessionId);
  });

  it("expires sessions after TTL", () => {
    const createdAt = new Date("2020-01-01T00:00:00.000Z");
    const row = saveFlowSession({
      initialDecentroTransactionId: "TXN-EXP",
      initiateReferenceId: "ref-exp",
      abstractAccessToken: true,
      now: createdAt,
    });

    const later = new Date(createdAt.getTime() + 31 * 60 * 1000);
    assert.throws(
      () =>
        requireOwnedFlowSession({
          pocSessionId: row.pocSessionId,
          ownershipToken: row.ownershipToken,
          now: later,
        }),
      (err: unknown) =>
        err instanceof AppError && err.code === "session_expired",
    );
  });

  it("marks abstract callback as ready without access-token exchange", () => {
    const row = saveFlowSession({
      initialDecentroTransactionId: "TXN-CB",
      initiateReferenceId: "ref-cb",
      abstractAccessToken: true,
    });
    const updated = markCallbackReceived(row.pocSessionId);
    assert.equal(updated.status, "ready");
    assert.equal(updated.accessTokenExchanged, false);
  });

  it("keeps explicit callback at callback_received until access-token", () => {
    const row = saveFlowSession({
      initialDecentroTransactionId: "TXN-CB-EXP",
      initiateReferenceId: "ref-cb-exp",
      abstractAccessToken: false,
    });
    const updated = markCallbackReceived(row.pocSessionId);
    assert.equal(updated.status, "callback_received");
  });
});
