import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { AppError } from "../apps/api/src/errors.js";
import { authorizeDigilockerFlow } from "../apps/api/src/services/digilocker/authorizeFlow.js";
import {
  clearFlowSessionsForTests,
  markAccessTokenExchanged,
  markCallbackReceived,
  saveFlowSession,
} from "../apps/api/src/services/digilocker/sessionStore.js";

describe("DigiLocker authorizeFlow + access paths", () => {
  beforeEach(() => {
    clearFlowSessionsForTests();
  });

  it("abstract callback moves session to ready without access-token exchange", () => {
    const session = saveFlowSession({
      initialDecentroTransactionId: "TXN-ABS",
      initiateReferenceId: "ref-abs",
      abstractAccessToken: true,
    });

    authorizeDigilockerFlow({
      operation: "callback",
      pocSessionId: session.pocSessionId,
      ownershipToken: session.ownershipToken,
    });

    const after = markCallbackReceived(session.pocSessionId);
    assert.equal(after.status, "ready");
    assert.equal(after.accessTokenExchanged, false);

    const allowed = authorizeDigilockerFlow({
      operation: "issued_documents",
      pocSessionId: session.pocSessionId,
      ownershipToken: session.ownershipToken,
      initialDecentroTransactionId: "TXN-ABS",
      referenceId: "ref-abs",
    });
    assert.equal(allowed.status, "ready");
  });

  it("rejects unnecessary access-token on abstract path", () => {
    const session = saveFlowSession({
      initialDecentroTransactionId: "TXN-ABS-2",
      initiateReferenceId: "ref-abs-2",
      abstractAccessToken: true,
    });
    markCallbackReceived(session.pocSessionId);

    assert.throws(
      () =>
        authorizeDigilockerFlow({
          operation: "access_token",
          pocSessionId: session.pocSessionId,
          ownershipToken: session.ownershipToken,
          initialDecentroTransactionId: "TXN-ABS-2",
          referenceId: "ref-abs-2",
        }),
      (err: unknown) =>
        err instanceof AppError && err.code === "access_token_not_required",
    );
  });

  it("explicit path requires access-token before documents", () => {
    const session = saveFlowSession({
      initialDecentroTransactionId: "TXN-EXP",
      initiateReferenceId: "ref-exp",
      abstractAccessToken: false,
    });
    const afterCb = markCallbackReceived(session.pocSessionId);
    assert.equal(afterCb.status, "callback_received");

    assert.throws(
      () =>
        authorizeDigilockerFlow({
          operation: "download",
          pocSessionId: session.pocSessionId,
          ownershipToken: session.ownershipToken,
          initialDecentroTransactionId: "TXN-EXP",
          referenceId: "ref-exp",
        }),
      (err: unknown) =>
        err instanceof AppError && err.code === "access_token_required",
    );

    authorizeDigilockerFlow({
      operation: "access_token",
      pocSessionId: session.pocSessionId,
      ownershipToken: session.ownershipToken,
      initialDecentroTransactionId: "TXN-EXP",
      referenceId: "ref-exp",
    });

    const ready = markAccessTokenExchanged(session.pocSessionId);
    assert.equal(ready.status, "ready");
    assert.equal(ready.accessTokenExchanged, true);

    const allowed = authorizeDigilockerFlow({
      operation: "issued_documents",
      pocSessionId: session.pocSessionId,
      ownershipToken: session.ownershipToken,
      initialDecentroTransactionId: "TXN-EXP",
      referenceId: "ref-exp",
    });
    assert.equal(allowed.accessTokenExchanged, true);
  });

  it("rejects ownership mismatch", () => {
    const session = saveFlowSession({
      initialDecentroTransactionId: "TXN-OWN",
      initiateReferenceId: "ref-own",
      abstractAccessToken: true,
    });

    assert.throws(
      () =>
        authorizeDigilockerFlow({
          operation: "callback",
          pocSessionId: session.pocSessionId,
          ownershipToken: "not-the-token",
        }),
      (err: unknown) =>
        err instanceof AppError && err.code === "session_ownership_denied",
    );
  });

  it("rejects expired sessions", () => {
    const createdAt = new Date("2020-01-01T00:00:00.000Z");
    const session = saveFlowSession({
      initialDecentroTransactionId: "TXN-OLD",
      initiateReferenceId: "ref-old",
      abstractAccessToken: true,
      now: createdAt,
    });

    assert.throws(
      () =>
        authorizeDigilockerFlow({
          operation: "callback",
          pocSessionId: session.pocSessionId,
          ownershipToken: session.ownershipToken,
          now: new Date(createdAt.getTime() + 31 * 60 * 1000),
        }),
      (err: unknown) =>
        err instanceof AppError && err.code === "session_expired",
    );
  });

  it("rejects txn mismatch on document operations", () => {
    const session = saveFlowSession({
      initialDecentroTransactionId: "TXN-MATCH",
      initiateReferenceId: "ref-match",
      abstractAccessToken: true,
    });
    markCallbackReceived(session.pocSessionId);

    assert.throws(
      () =>
        authorizeDigilockerFlow({
          operation: "issued_documents",
          pocSessionId: session.pocSessionId,
          ownershipToken: session.ownershipToken,
          initialDecentroTransactionId: "TXN-OTHER",
          referenceId: "ref-match",
        }),
      (err: unknown) =>
        err instanceof AppError && err.code === "session_txn_mismatch",
    );
  });
});
