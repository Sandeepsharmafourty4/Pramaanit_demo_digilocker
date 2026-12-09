import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { DecentroClient } from "../apps/api/src/services/decentro/client.js";
import { AccessTokenService } from "../apps/api/src/services/digilocker/access-token.js";
import { AuthCallbackService } from "../apps/api/src/services/digilocker/auth-callback.js";
import { DownloadDocumentService } from "../apps/api/src/services/digilocker/download-document.js";
import { InitiateSessionService } from "../apps/api/src/services/digilocker/initiate-session.js";
import { IssuedDocumentsService } from "../apps/api/src/services/digilocker/issued-documents.js";
import { AppError } from "../apps/api/src/errors.js";
import {
  clearFlowSessionsForTests,
  getFlowSession,
  saveFlowSession,
} from "../apps/api/src/services/digilocker/sessionStore.js";
import { mockFileBase64, mockInitiateSessionSuccess } from "./fixtures/decentro-digilocker.js";
import { createMockDecentroFetch } from "./helpers/mockDecentroFetch.js";

function testClient() {
  return new DecentroClient({
    baseUrl: "https://in.staging.decentro.tech",
    clientId: "test-client-id",
    clientSecret: "test-client-secret",
    fetchImpl: createMockDecentroFetch(),
  });
}

const testOpts = { enforceLiveGate: false as const };

describe("DigiLocker services with mock Decentro responses", () => {
  beforeEach(() => {
    clearFlowSessionsForTests();
  });

  it("requires explicit consent for initiate session", () => {
    const svc = new InitiateSessionService(testClient(), testOpts);
    assert.throws(
      () =>
        svc.buildRequest({
          referenceId: "ref-1",
          consent: false,
        }),
      (err: unknown) =>
        err instanceof AppError && err.code === "consent_required",
    );
  });

  it("initiates session, validates response, and stores initial txn id", async () => {
    const svc = new InitiateSessionService(testClient(), testOpts);
    const result = await svc.initiate({
      referenceId: "ref-init-1",
      consent: true,
      abstractAccessToken: true,
    });

    assert.equal(result.decentroTxnId, mockInitiateSessionSuccess.decentroTxnId);
    assert.equal(
      result.data.authorizationUrl,
      mockInitiateSessionSuccess.data.authorizationUrl,
    );
    const stored = getFlowSession(result.decentroTxnId);
    assert.ok(stored);
    assert.equal(stored?.initiateReferenceId, "ref-init-1");
    assert.equal(stored?.abstractAccessToken, true);
    assert.equal(result.pocSessionId, stored?.pocSessionId);
    assert.equal(result.ownershipToken, stored?.ownershipToken);
    assert.ok(result.flowExpiresAt);
  });

  it("exchanges access token only with explicit digilockerCode + consent", async () => {
    const svc = new AccessTokenService(testClient(), testOpts);
    const result = await svc.exchange({
      referenceId: "ref-token-1",
      initialDecentroTransactionId: "DEC_MOCK_INIT_TXN_001",
      digilockerCode: "MOCK_CODE_NOT_LOGGED",
      consent: true,
    });
    assert.equal(result.status, "SUCCESS");
    assert.equal(result.responseCode, "S00000");
  });

  it("lists issued files and maps uri to fileUrn", async () => {
    const svc = new IssuedDocumentsService(testClient(), testOpts);
    const result = await svc.list({
      initialDecentroTransactionId: "DEC_MOCK_INIT_TXN_001",
      referenceId: "ref-issued-1",
      consent: true,
    });
    assert.equal(result.documents.length, 1);
    assert.equal(result.documents[0]?.uri, "in.gov.uidai-MOCK-URI-0001");
    assert.equal(result.documents[0]?.fileUrn, "in.gov.uidai-MOCK-URI-0001");
  });

  it("downloads file using file URN and decodes Base64 without returning raw string checks", async () => {
    const svc = new DownloadDocumentService(testClient(), testOpts);
    const result = await svc.download({
      initialDecentroTransactionId: "DEC_MOCK_INIT_TXN_001",
      fileUrn: "in.gov.uidai-MOCK-URI-0001",
      referenceId: "ref-dl-1",
      consent: true,
    });
    assert.equal(result.fileUrn, "in.gov.uidai-MOCK-URI-0001");
    assert.equal(
      result.file.byteLength,
      Buffer.from(mockFileBase64, "base64").byteLength,
    );
    assert.equal(result.response.data.file, "");
  });

  it("accepts issued uri as download fileUrn input", async () => {
    const svc = new DownloadDocumentService(testClient(), testOpts);
    const result = await svc.download({
      initialDecentroTransactionId: "DEC_MOCK_INIT_TXN_001",
      fileUrn: "in.gov.uidai-MOCK-URI-0001",
      referenceId: "ref-dl-2",
      consent: true,
    });
    assert.ok(result.file.byteLength > 0);
  });

  it("secure callback intake does not invent digilocker code extraction", () => {
    const session = saveFlowSession({
      initialDecentroTransactionId: "TXN-CB-SVC",
      initiateReferenceId: "ref-cb-svc",
      abstractAccessToken: true,
    });
    const svc = new AuthCallbackService();
    const intake = svc.handle({
      rawQuery: { some_unknown_key: "secret-value-must-not-be-required" },
      pocSessionId: session.pocSessionId,
      ownershipToken: session.ownershipToken,
    });
    assert.equal(intake.digilockerCodeExtracted, false);
    assert.equal(intake.callbackCodeMappingConfigured, false);
    assert.equal(intake.accessTokenExchanged, false);
    assert.deepEqual(intake.queryKeys, ["some_unknown_key"]);
    assert.match(intake.note, /unset/i);
    assert.equal(intake.flow.status, "ready");
    assert.equal(intake.flow.accessPath, "abstract");
    assert.equal(intake.flow.abstractPathStagingClaim, "UNKNOWN");
    assert.equal(
      JSON.stringify(intake).includes("secret-value-must-not-be-required"),
      false,
    );
  });

  it("secure callback rejects empty DigiLocker query while ownership is present", () => {
    const session = saveFlowSession({
      initialDecentroTransactionId: "TXN-CB-EMPTY",
      initiateReferenceId: "ref-cb-empty",
      abstractAccessToken: true,
    });
    const svc = new AuthCallbackService();
    assert.throws(
      () =>
        svc.handle({
          rawQuery: {},
          pocSessionId: session.pocSessionId,
          ownershipToken: session.ownershipToken,
        }),
      (err: unknown) =>
        err instanceof AppError && err.code === "missing_callback_params",
    );
  });

  it("secure callback rejects missing ownership", () => {
    const svc = new AuthCallbackService();
    assert.throws(
      () =>
        svc.handle({
          rawQuery: { some_unknown_key: "x" },
          pocSessionId: "missing",
          ownershipToken: "missing",
        }),
      (err: unknown) =>
        err instanceof AppError && err.code === "session_not_found",
    );
  });
});
