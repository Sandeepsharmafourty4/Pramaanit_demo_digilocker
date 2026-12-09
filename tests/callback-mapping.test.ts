import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { AuthCallbackService } from "../apps/api/src/services/digilocker/auth-callback.js";
import {
  extractDigilockerCodeFromCallbackQuery,
  resetCallbackCodeQueryParamForTests,
  setCallbackCodeQueryParamForTests,
} from "../apps/api/src/services/digilocker/callbackMapping.js";
import {
  clearFlowSessionsForTests,
  hasSealedDigilockerCode,
  saveFlowSession,
  takeSealedDigilockerCode,
} from "../apps/api/src/services/digilocker/sessionStore.js";

describe("Task 5a configurable callback → digilocker_code mapping", () => {
  beforeEach(() => {
    clearFlowSessionsForTests();
    resetCallbackCodeQueryParamForTests();
  });

  afterEach(() => {
    resetCallbackCodeQueryParamForTests();
    clearFlowSessionsForTests();
  });

  it("leaves extraction disabled when mapping is unset", () => {
    const result = extractDigilockerCodeFromCallbackQuery({
      test_code_param: "SECRET_MUST_NOT_LEAK",
      other: "x",
    });
    assert.equal(result.extracted, false);
    assert.equal(result.digilockerCode, null);
    assert.equal(result.configuredParam, null);
  });

  it("extracts only the configured fixture param name without inventing Decentro names", () => {
    setCallbackCodeQueryParamForTests("test_code_param");
    const result = extractDigilockerCodeFromCallbackQuery({
      test_code_param: "SECRET_MUST_NOT_LEAK",
      other: "x",
    });
    assert.equal(result.extracted, true);
    assert.equal(result.configuredParam, "test_code_param");
    assert.equal(result.digilockerCode, "SECRET_MUST_NOT_LEAK");
  });

  it("callback intake stays keys-only and digilockerCodeExtracted=false when unset", () => {
    const session = saveFlowSession({
      initialDecentroTransactionId: "TXN-MAP-UNSET",
      initiateReferenceId: "ref-map-unset",
      abstractAccessToken: false,
    });
    const intake = new AuthCallbackService().handle({
      rawQuery: { test_code_param: "SECRET_MUST_NOT_LEAK", sample: "1" },
      pocSessionId: session.pocSessionId,
      ownershipToken: session.ownershipToken,
    });
    assert.equal(intake.digilockerCodeExtracted, false);
    assert.equal(intake.callbackCodeMappingConfigured, false);
    assert.equal(hasSealedDigilockerCode(session.pocSessionId), false);
    assert.equal(JSON.stringify(intake).includes("SECRET_MUST_NOT_LEAK"), false);
    assert.deepEqual(intake.queryKeys, ["sample", "test_code_param"]);
  });

  it("configured mapping seals code server-side and never returns the value", () => {
    setCallbackCodeQueryParamForTests("test_code_param");
    const session = saveFlowSession({
      initialDecentroTransactionId: "TXN-MAP-SET",
      initiateReferenceId: "ref-map-set",
      abstractAccessToken: false,
    });
    const intake = new AuthCallbackService().handle({
      rawQuery: { test_code_param: "SECRET_MUST_NOT_LEAK", sample: "1" },
      pocSessionId: session.pocSessionId,
      ownershipToken: session.ownershipToken,
    });
    assert.equal(intake.digilockerCodeExtracted, true);
    assert.equal(intake.callbackCodeMappingConfigured, true);
    assert.equal(JSON.stringify(intake).includes("SECRET_MUST_NOT_LEAK"), false);
    assert.equal(hasSealedDigilockerCode(session.pocSessionId), true);
    const taken = takeSealedDigilockerCode(session.pocSessionId);
    assert.equal(taken, "SECRET_MUST_NOT_LEAK");
    assert.equal(hasSealedDigilockerCode(session.pocSessionId), false);
  });

  it("configured mapping with missing key leaves digilockerCodeExtracted false", () => {
    setCallbackCodeQueryParamForTests("test_code_param");
    const session = saveFlowSession({
      initialDecentroTransactionId: "TXN-MAP-MISS",
      initiateReferenceId: "ref-map-miss",
      abstractAccessToken: false,
    });
    const intake = new AuthCallbackService().handle({
      rawQuery: { other_key: "SECRET_MUST_NOT_LEAK" },
      pocSessionId: session.pocSessionId,
      ownershipToken: session.ownershipToken,
    });
    assert.equal(intake.digilockerCodeExtracted, false);
    assert.equal(intake.callbackCodeMappingConfigured, true);
    assert.equal(hasSealedDigilockerCode(session.pocSessionId), false);
    assert.equal(JSON.stringify(intake).includes("SECRET_MUST_NOT_LEAK"), false);
  });
});
