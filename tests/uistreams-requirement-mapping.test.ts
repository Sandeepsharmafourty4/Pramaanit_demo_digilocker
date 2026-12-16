import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { AppError } from "../apps/api/src/errors.js";
import { DecentroClient } from "../apps/api/src/services/decentro/client.js";
import { DECENTRO_UISTREAMS_ENDPOINTS } from "../apps/api/src/services/uistreams/endpoints.js";
import {
  resetUistreamsEnabledForTests,
} from "../apps/api/src/services/uistreams/featureFlag.js";
import { UistreamsInitiateService } from "../apps/api/src/services/uistreams/initiate.js";
import {
  DECENTRO_UISTREAMS,
  resolveRequirementUistream,
} from "../apps/api/src/services/uistreams/requirementUistream.js";
import { summarizeUistreamsCallbackData } from "../apps/api/src/services/uistreams/documentSummary.js";
import { UISTREAMS_CALLBACK_RESPONSE_KEYS } from "../apps/api/src/services/uistreams/responseKeys.js";
import {
  applyUistreamsCallback,
  clearUistreamsFlowSessionsForTests,
  getUistreamsFlowSessionByPocId,
} from "../apps/api/src/services/uistreams/sessionStore.js";
import { createMockDecentroFetch } from "./helpers/mockDecentroFetch.js";
import { mockUistreamsInitiateSuccess } from "./fixtures/decentro-uistreams.js";

const testOpts = {
  enforceLiveGate: false as const,
  enforceUistreamsFlag: false as const,
};

const baseUrls = {
  purpose: "for document retrieval poc only",
  callbackUrl: "https://example.invalid/api/digilocker/uistreams/callback",
  redirectUrl: "http://localhost:3001/digilocker/callback",
};

function capturingClient() {
  let posted: Record<string, unknown> | null = null;
  const client = new DecentroClient({
    baseUrl: "https://in.staging.decentro.tech",
    clientId: "test-client-id",
    clientSecret: "test-client-secret",
    fetchImpl: createMockDecentroFetch({
      [DECENTRO_UISTREAMS_ENDPOINTS.initiate]: (body) => {
        posted = body as Record<string, unknown>;
        return { status: 200, json: mockUistreamsInitiateSuccess };
      },
    }),
  });
  return {
    client,
    getPosted: () => posted,
  };
}

describe("requirement → UIStream mapping", () => {
  beforeEach(() => {
    clearUistreamsFlowSessionsForTests();
    resetUistreamsEnabledForTests();
  });

  afterEach(() => {
    resetUistreamsEnabledForTests();
    clearUistreamsFlowSessionsForTests();
  });

  it("maps Aadhaar GOVERNMENT_ID to DIGILOCKER_AADHAAR", () => {
    const resolved = resolveRequirementUistream({
      requirementId: "aadhaar",
      documentTypeCode: "GOVERNMENT_ID",
      requirementName: "Aadhaar",
      // Must not win over requirement mapping.
      uistream: "DIGILOCKER_AADHAAR",
      envDefaultUistream: "DIGILOCKER_AADHAAR",
    });
    assert.equal(resolved.uistream, DECENTRO_UISTREAMS.AADHAAR);
    assert.equal(resolved.source, "requirement_mapping");
  });

  it("maps 10TH_MARKSHEET to DIGILOCKER_CLASS_X_MARKSHEET", () => {
    const resolved = resolveRequirementUistream({
      requirementId: "marksheet-10",
      documentTypeCode: "10TH_MARKSHEET",
      requirementName: "10th Marksheet",
      envDefaultUistream: "DIGILOCKER_AADHAAR",
    });
    assert.equal(resolved.uistream, DECENTRO_UISTREAMS.CLASS_X_MARKSHEET);
    assert.equal(resolved.source, "requirement_mapping");
  });

  it("maps 12TH_MARKSHEET to DIGILOCKER_CLASS_XII_MARKSHEET", () => {
    const resolved = resolveRequirementUistream({
      requirementId: "marksheet-12",
      documentTypeCode: "12TH_MARKSHEET",
      requirementName: "12th Marksheet",
      envDefaultUistream: "DIGILOCKER_AADHAAR",
    });
    assert.equal(resolved.uistream, DECENTRO_UISTREAMS.CLASS_XII_MARKSHEET);
  });

  it("rejects unsupported ACADEMIC_CERTIFICATE instead of defaulting to Aadhaar", () => {
    assert.throws(
      () =>
        resolveRequirementUistream({
          requirementId: "cert",
          documentTypeCode: "ACADEMIC_CERTIFICATE",
          requirementName: "Academic Certificate",
          envDefaultUistream: "DIGILOCKER_AADHAAR",
          uistream: "DIGILOCKER_AADHAAR",
        }),
      (err: unknown) =>
        err instanceof AppError &&
        err.code === "unsupported_document_requirement",
    );
  });

  it("rejects bare GOVERNMENT_ID without identity hint (no silent Aadhaar)", () => {
    assert.throws(
      () =>
        resolveRequirementUistream({
          requirementId: "gov-id-unknown",
          documentTypeCode: "GOVERNMENT_ID",
          requirementName: "Government ID",
          envDefaultUistream: "DIGILOCKER_AADHAAR",
        }),
      (err: unknown) =>
        err instanceof AppError &&
        err.code === "unsupported_document_requirement",
    );
  });

  it("initiates Aadhaar requirement with DIGILOCKER_AADHAAR and stores requirement on session", async () => {
    const { client, getPosted } = capturingClient();
    const svc = new UistreamsInitiateService(client, testOpts);
    const result = await svc.initiate({
      consent: true,
      ...baseUrls,
      requirementId: "aadhaar",
      documentTypeCode: "GOVERNMENT_ID",
      requirementName: "Aadhaar",
    });

    assert.equal(getPosted()?.uistream, DECENTRO_UISTREAMS.AADHAAR);
    assert.equal(result.uistreamResolution.source, "requirement_mapping");
    assert.equal(result.flowSession.requirementId, "aadhaar");
    assert.equal(result.flowSession.documentTypeCode, "GOVERNMENT_ID");
    assert.equal(result.flowSession.uistream, DECENTRO_UISTREAMS.AADHAAR);

    const stored = getUistreamsFlowSessionByPocId(result.pocSessionId);
    assert.equal(stored?.requirementId, "aadhaar");
    assert.equal(stored?.requirementName, "Aadhaar");
  });

  it("initiates 10th Marksheet with DIGILOCKER_CLASS_X_MARKSHEET (not Aadhaar)", async () => {
    const { client, getPosted } = capturingClient();
    const svc = new UistreamsInitiateService(client, testOpts);
    const result = await svc.initiate({
      consent: true,
      ...baseUrls,
      requirementId: "marksheet-10",
      documentTypeCode: "10TH_MARKSHEET",
      requirementName: "10th Marksheet",
      // Would previously have silently won via env — must be ignored.
      uistream: "DIGILOCKER_AADHAAR",
    });

    assert.equal(
      getPosted()?.uistream,
      DECENTRO_UISTREAMS.CLASS_X_MARKSHEET,
    );
    assert.notEqual(getPosted()?.uistream, DECENTRO_UISTREAMS.AADHAAR);
    assert.equal(
      result.flowSession.uistream,
      DECENTRO_UISTREAMS.CLASS_X_MARKSHEET,
    );
    assert.equal(result.flowSession.requirementId, "marksheet-10");
  });

  it("initiates 12th Marksheet with DIGILOCKER_CLASS_XII_MARKSHEET", async () => {
    const { client, getPosted } = capturingClient();
    const svc = new UistreamsInitiateService(client, testOpts);
    await svc.initiate({
      consent: true,
      ...baseUrls,
      requirementId: "marksheet-12",
      documentTypeCode: "12TH_MARKSHEET",
      requirementName: "12th Marksheet",
    });
    assert.equal(
      getPosted()?.uistream,
      DECENTRO_UISTREAMS.CLASS_XII_MARKSHEET,
    );
  });

  it("keeps selected requirement correlated after callback", async () => {
    const { client } = capturingClient();
    const svc = new UistreamsInitiateService(client, testOpts);
    const result = await svc.initiate({
      consent: true,
      ...baseUrls,
      requirementId: "marksheet-10",
      documentTypeCode: "10TH_MARKSHEET",
      requirementName: "10th Marksheet",
    });

    const summarized = summarizeUistreamsCallbackData({
      ISSUED_FILES: {
        items: [
          {
            name: "Class X Marksheet",
            doctype: "SSCER",
            issuer: "CBSE",
            uri: "in.gov.cbse-SSCER-1",
            mime: ["application/pdf"],
          },
          {
            name: "Another Board Marksheet",
            doctype: "SSMR",
            issuer: "State Board",
            uri: "in.gov.state-SSMR-2",
            mime: ["application/pdf"],
          },
        ],
      },
    });

    applyUistreamsCallback({
      decentroTxnId: result.decentroTxnId,
      responseKey: UISTREAMS_CALLBACK_RESPONSE_KEYS.successDocumentsFetch,
      callbackStatus: "SUCCESS",
      outcome: "documents_ready",
      fingerprint: "fp-req-map-1",
      documents: summarized.documents,
      sealedFiles: summarized.sealedFiles,
    });

    const stored = getUistreamsFlowSessionByPocId(result.pocSessionId);
    assert.ok(stored);
    assert.equal(stored?.requirementId, "marksheet-10");
    assert.equal(stored?.documentTypeCode, "10TH_MARKSHEET");
    assert.equal(stored?.uistream, DECENTRO_UISTREAMS.CLASS_X_MARKSHEET);
    assert.equal(stored?.documents.length, 2);
    assert.ok(
      stored?.documents.every(
        (doc) => !/aadhaar/i.test(doc.name) && doc.sourceKey === "ISSUED_FILES",
      ),
    );
  });

  it("does not convert Decentro initiate failure into mock success", async () => {
    const client = new DecentroClient({
      baseUrl: "https://in.staging.decentro.tech",
      clientId: "test-client-id",
      clientSecret: "test-client-secret",
      fetchImpl: createMockDecentroFetch({
        [DECENTRO_UISTREAMS_ENDPOINTS.initiate]: () => ({
          status: 200,
          json: {
            decentroTxnId: "DEC_FAIL",
            status: "FAILURE",
            responseCode: "E00000",
            message: "Invalid UIStream",
            response_key: "error_invalid_uistream",
            data: {},
          },
        }),
      }),
    });
    const svc = new UistreamsInitiateService(client, testOpts);
    await assert.rejects(
      () =>
        svc.initiate({
          consent: true,
          ...baseUrls,
          requirementId: "marksheet-10",
          documentTypeCode: "10TH_MARKSHEET",
          requirementName: "10th Marksheet",
        }),
      (err: unknown) =>
        err instanceof AppError && err.code === "decentro_response_failure",
    );
  });

  it("parses multiple ISSUED_FILES items without Aadhaar-only filtering", () => {
    const summarized = summarizeUistreamsCallbackData({
      ISSUED_FILES: {
        items: [
          {
            name: "Class X Marksheet",
            doctype: "SSCER",
            issuer: "CBSE",
            uri: "urn:1",
            mime: ["application/pdf"],
          },
          {
            name: "PAN Card",
            doctype: "PANCR",
            issuer: "Income Tax",
            uri: "urn:2",
            mime: ["application/pdf"],
          },
        ],
      },
      PAN: {
        documentName: "e-PAN",
        documentType: "PANCR",
        documentIssuer: "NSDL",
        documentBase64: Buffer.from("%PDF-1.4 mock").toString("base64"),
      },
    });

    assert.equal(summarized.documents.length, 3);
    const names = summarized.documents.map((d) => d.name);
    assert.ok(names.includes("Class X Marksheet"));
    assert.ok(names.includes("PAN Card"));
    assert.ok(names.includes("e-PAN"));
    assert.equal(
      summarized.documents.filter((d) => d.hasFilePayload).length,
      1,
    );
  });
});
