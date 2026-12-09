import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AppError } from "../apps/api/src/errors.js";
import {
  DIGILOCKER_RESPONSE_KEYS,
  isKnownDigilockerResponseKey,
} from "../apps/api/src/services/digilocker/responseKeys.js";
import { fileUrnFromIssuedUri } from "../apps/api/src/services/digilocker/filePayload.js";
import { IssuedDocumentsService } from "../apps/api/src/services/digilocker/issued-documents.js";
import {
  assertDecentroSuccessEnvelope,
  parseDecentroResponse,
  initiateSessionResponseSchema,
  issuedFilesResponseSchema,
} from "../apps/api/src/services/digilocker/schemas.js";
import { DecentroClient } from "../apps/api/src/services/decentro/client.js";
import { createMockDecentroFetch } from "./helpers/mockDecentroFetch.js";

describe("DigiLocker responseKey catalog", () => {
  it("recognizes documented Classic DigiLocker response keys", () => {
    assert.equal(
      isKnownDigilockerResponseKey(
        DIGILOCKER_RESPONSE_KEYS.successInitiateSession,
      ),
      true,
    );
    assert.equal(
      isKnownDigilockerResponseKey(
        DIGILOCKER_RESPONSE_KEYS.errorInvalidFileUrn,
      ),
      true,
    );
    assert.equal(isKnownDigilockerResponseKey("invented_key_xyz"), false);
  });
});

describe("Decentro SUCCESS envelope validation", () => {
  it("accepts SUCCESS envelopes", () => {
    assert.doesNotThrow(() =>
      assertDecentroSuccessEnvelope(
        {
          decentroTxnId: "DEC1",
          status: "SUCCESS",
          responseCode: "S00000",
          message: "ok",
          responseKey: DIGILOCKER_RESPONSE_KEYS.successInitiateSession,
        },
        "initiate_session",
      ),
    );
  });

  it("rejects non-SUCCESS with safe typed details", () => {
    assert.throws(
      () =>
        assertDecentroSuccessEnvelope(
          {
            decentroTxnId: "DEC1",
            status: "FAILURE",
            responseCode: "E00009",
            message: "Cannot proceed further without user consent.",
            responseKey: DIGILOCKER_RESPONSE_KEYS.errorConsentFalse,
          },
          "initiate_session",
        ),
      (err: unknown) => {
        if (!(err instanceof AppError)) return false;
        if (err.code !== "decentro_response_failure") return false;
        const details = err.details as {
          status: string;
          responseCode: string;
          responseKey?: string;
          knownResponseKey: boolean;
          message?: string;
        };
        assert.equal(details.status, "FAILURE");
        assert.equal(details.responseCode, "E00009");
        assert.equal(
          details.responseKey,
          DIGILOCKER_RESPONSE_KEYS.errorConsentFalse,
        );
        assert.equal(details.knownResponseKey, true);
        assert.match(String(details.message), /consent/i);
        assert.equal(
          JSON.stringify(details).includes("data"),
          false,
        );
        return true;
      },
    );
  });

  it("parseDecentroResponse rejects FAILURE after schema parse", () => {
    assert.throws(
      () =>
        parseDecentroResponse(
          initiateSessionResponseSchema,
          {
            decentroTxnId: "DEC1",
            status: "FAILURE",
            responseCode: "E00009",
            message: "Cannot proceed further without user consent.",
            responseKey: DIGILOCKER_RESPONSE_KEYS.errorConsentFalse,
            data: { authorizationUrl: "https://example.test/should-not-matter" },
          },
          "initiate_session",
        ),
      (err: unknown) =>
        err instanceof AppError && err.code === "decentro_response_failure",
    );
  });
});

describe("Issued files URI optionality", () => {
  it("lists items without uri and omits fileUrn", () => {
    const parsed = parseDecentroResponse(
      issuedFilesResponseSchema,
      {
        decentroTxnId: "DEC_ISSUED",
        status: "SUCCESS",
        responseCode: "S00000",
        message: "ok",
        responseKey: DIGILOCKER_RESPONSE_KEYS.successIssuedFiles,
        data: [
          {
            name: "Folder-like entry",
            type: "folder",
            doctype: "NA",
          },
          {
            name: "Aadhaar Card",
            type: "file",
            uri: "in.gov.uidai-MOCK-URI-0001",
            doctype: "ADHAR",
          },
        ],
      },
      "issued_files",
    );

    const client = new DecentroClient({
      baseUrl: "https://in.staging.decentro.tech",
      clientId: "test-client-id",
      clientSecret: "test-client-secret",
      fetchImpl: createMockDecentroFetch(),
    });
    const mapped = new IssuedDocumentsService(client, {
      enforceLiveGate: false,
    }).mapDocuments(parsed.data);

    assert.equal(mapped.length, 2);
    assert.equal(mapped[0]?.fileUrn, undefined);
    assert.equal(mapped[1]?.fileUrn, "in.gov.uidai-MOCK-URI-0001");
  });

  it("requires URI before download file_urn mapping", () => {
    assert.throws(
      () => fileUrnFromIssuedUri(""),
      (err: unknown) =>
        err instanceof AppError && err.code === "validation_error",
    );
  });
});
