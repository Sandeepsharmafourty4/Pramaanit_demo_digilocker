import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  isUistreamsCallbackReturn,
  readCallbackResponseKey,
} from "../apps/web/src/lib/uistreamsCallbackMode.ts";

describe("UIStreams callback mode detection", () => {
  it("detects UIStreams from MODE_STORAGE_KEY", () => {
    assert.equal(
      isUistreamsCallbackReturn({
        modeStorage: "uistreams",
        restoredApiMode: "digilocker",
        search: "",
      }),
      true,
    );
  });

  it("detects UIStreams from restored FlowState apiMode when MODE_STORAGE_KEY is missing", () => {
    assert.equal(
      isUistreamsCallbackReturn({
        modeStorage: null,
        restoredApiMode: "uistreams",
        search: "?status=SUCCESS",
      }),
      true,
    );
  });

  it("detects UIStreams from response_key when mode storage and FlowState are missing", () => {
    const search =
      "?status=SUCCESS&initiation_decentro_transaction_id=DEC_X&response_key=success_uistream_documents_fetch&reference_id=ref-1";
    assert.equal(
      readCallbackResponseKey(search),
      "success_uistream_documents_fetch",
    );
    assert.equal(
      isUistreamsCallbackReturn({
        modeStorage: null,
        restoredApiMode: null,
        search,
      }),
      true,
    );
  });

  it("detects other success_uistream_* response keys", () => {
    assert.equal(
      isUistreamsCallbackReturn({
        modeStorage: "mock",
        restoredApiMode: "mock",
        search: "?response_key=success_uistream_partial_documents_fetch",
      }),
      true,
    );
  });

  it("does not treat Classic DigiLocker returns as UIStreams", () => {
    assert.equal(
      isUistreamsCallbackReturn({
        modeStorage: "digilocker",
        restoredApiMode: "digilocker",
        search: "?status=SUCCESS&code=opaque",
      }),
      false,
    );
    assert.equal(
      isUistreamsCallbackReturn({
        modeStorage: null,
        restoredApiMode: "digilocker",
        search: "?response_key=success_initiate_session",
      }),
      false,
    );
  });

  it("UIStreams detection implies Classic callback intake must not run", () => {
    // Contract for DigiLockerApp.handleCallbackBoot: when this is true, FE must
    // call loadUistreamsStatus only — never fetchDigilockerCallbackIntake.
    const cases = [
      { modeStorage: "uistreams" as string | null, restoredApiMode: null, search: "" },
      {
        modeStorage: null,
        restoredApiMode: "uistreams" as const,
        search: "",
      },
      {
        modeStorage: null,
        restoredApiMode: null,
        search: "?response_key=success_uistream_documents_fetch",
      },
    ];
    for (const input of cases) {
      assert.equal(isUistreamsCallbackReturn(input), true);
    }
  });
});
