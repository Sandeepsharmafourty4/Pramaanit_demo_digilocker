import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AppError } from "../apps/api/src/errors.js";
import { DecentroClient } from "../apps/api/src/services/decentro/client.js";
import { DownloadDocumentService } from "../apps/api/src/services/digilocker/download-document.js";
import { decodeDigilockerFileBase64 } from "../apps/api/src/services/digilocker/filePayload.js";
import { createMockDownload } from "../apps/api/src/services/mock/download.js";
import { listMockIssuedDocuments } from "../apps/api/src/services/mock/issuedDocuments.js";
import { createMockSession } from "../apps/api/src/services/mock/session.js";
import {
  mockDownloadFileSuccess,
  mockFileBase64,
} from "./fixtures/decentro-digilocker.js";
import { createMockDecentroFetch } from "./helpers/mockDecentroFetch.js";

describe("Mock consent hardening", () => {
  it("rejects mock session without consent", () => {
    assert.throws(
      () => createMockSession({ consent: false }),
      (err: unknown) =>
        err instanceof AppError && err.code === "consent_required",
    );
  });

  it("rejects mock issued-documents without consent", () => {
    assert.throws(
      () => listMockIssuedDocuments({ consent: undefined }),
      (err: unknown) =>
        err instanceof AppError && err.code === "consent_required",
    );
  });

  it("lists mock issued-documents with explicit consent", () => {
    const docs = listMockIssuedDocuments({ consent: true });
    assert.ok(docs.length > 0);
  });

  it("rejects mock download without consent", () => {
    assert.throws(
      () =>
        createMockDownload({
          sessionId: "mock-session-1",
          documentId: "mock-doc-aadhaar",
          consent: false,
        }),
      (err: unknown) =>
        err instanceof AppError && err.code === "consent_required",
    );
  });

  it("creates mock download with explicit consent", () => {
    const result = createMockDownload({
      sessionId: "mock-session-1",
      documentId: "mock-doc-aadhaar",
      consent: true,
    });
    assert.equal(result.mode, "mock");
    assert.equal(result.documentId, "mock-doc-aadhaar");
  });
});

describe("Size limit hardening", () => {
  it("rejects decoded file over maxDecodedBytes", () => {
    assert.throws(
      () => decodeDigilockerFileBase64(mockFileBase64, { maxDecodedBytes: 4 }),
      (err: unknown) =>
        err instanceof AppError && err.code === "decentro_file_too_large",
    );
  });

  it("accepts decoded file within maxDecodedBytes", () => {
    const decoded = decodeDigilockerFileBase64(mockFileBase64, {
      maxDecodedBytes: 1024,
    });
    assert.equal(
      decoded.byteLength,
      Buffer.from(mockFileBase64, "base64").byteLength,
    );
  });

  it("rejects Decentro response body over maxResponseBytes", async () => {
    const largeJson = JSON.stringify({
      ...mockDownloadFileSuccess,
      pad: "x".repeat(200),
    });
    const fetchImpl: typeof fetch = async () =>
      new Response(largeJson, {
        status: 200,
        headers: { "content-type": "application/json" },
      });

    const client = new DecentroClient({
      baseUrl: "https://in.staging.decentro.tech",
      clientId: "test-client-id",
      clientSecret: "test-client-secret",
      fetchImpl,
      maxResponseBytes: 64,
    });

    await assert.rejects(
      () =>
        client.request({
          path: "/v2/kyc/digilocker/file",
          body: {},
          operation: "download_file",
        }),
      (err: unknown) =>
        err instanceof AppError && err.code === "decentro_response_too_large",
    );
  });
});

describe("Base64 clearing after decode", () => {
  it("clears data.file on held download response after decode", async () => {
    const client = new DecentroClient({
      baseUrl: "https://in.staging.decentro.tech",
      clientId: "test-client-id",
      clientSecret: "test-client-secret",
      fetchImpl: createMockDecentroFetch(),
    });
    const svc = new DownloadDocumentService(client, {
      enforceLiveGate: false,
    });
    const result = await svc.download({
      initialDecentroTransactionId: "DEC_MOCK_INIT_TXN_001",
      fileUrn: "in.gov.uidai-MOCK-URI-0001",
      referenceId: "ref-clear-1",
      consent: true,
    });

    assert.equal(result.response.data.file, "");
    assert.ok(result.file.byteLength > 0);
  });
});
