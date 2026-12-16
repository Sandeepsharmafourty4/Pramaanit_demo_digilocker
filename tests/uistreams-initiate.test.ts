import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { DecentroClient } from "../apps/api/src/services/decentro/client.js";
import { AppError } from "../apps/api/src/errors.js";
import { env } from "../apps/api/src/config/env.js";
import { getUistreamsVendorCallbackPath } from "../apps/api/src/services/uistreams/callbackPath.js";
import { DECENTRO_UISTREAMS_ENDPOINTS } from "../apps/api/src/services/uistreams/endpoints.js";
import {
  resetUistreamsEnabledForTests,
  setUistreamsEnabledForTests,
} from "../apps/api/src/services/uistreams/featureFlag.js";
import { UistreamsInitiateService } from "../apps/api/src/services/uistreams/initiate.js";
import {
  clearUistreamsFlowSessionsForTests,
  getUistreamsFlowSessionByPocId,
} from "../apps/api/src/services/uistreams/sessionStore.js";
import {
  mockUistreamsInitiateFailure,
  mockUistreamsInitiateSuccess,
} from "./fixtures/decentro-uistreams.js";
import { createMockDecentroFetch } from "./helpers/mockDecentroFetch.js";

const testOpts = {
  enforceLiveGate: false as const,
  enforceUistreamsFlag: false as const,
};

function testClient(
  overrides?: Parameters<typeof createMockDecentroFetch>[0],
) {
  return new DecentroClient({
    baseUrl: "https://in.staging.decentro.tech",
    clientId: "test-client-id",
    clientSecret: "test-client-secret",
    fetchImpl: createMockDecentroFetch({
      [DECENTRO_UISTREAMS_ENDPOINTS.initiate]: (body) => {
        const consent = (body as { consent?: unknown })?.consent;
        if (consent !== true) {
          return { status: 400, json: mockUistreamsInitiateFailure };
        }
        return { status: 200, json: mockUistreamsInitiateSuccess };
      },
      ...overrides,
    }),
  });
}

const requiredInput = {
  consent: true as const,
  purpose: "for document retrieval poc only",
  callbackUrl: "https://example.invalid/api/digilocker/uistreams/callback",
  redirectUrl: "http://localhost:3001/digilocker/callback",
  uistream: "MOCK_ATOMIC_UISTREAM",
};

describe("Atomic UIStreams initiate service (mock transport)", () => {
  beforeEach(() => {
    clearUistreamsFlowSessionsForTests();
    resetUistreamsEnabledForTests();
  });

  afterEach(() => {
    resetUistreamsEnabledForTests();
    clearUistreamsFlowSessionsForTests();
  });

  it("requires explicit consent", () => {
    const svc = new UistreamsInitiateService(testClient(), testOpts);
    assert.throws(
      () =>
        svc.buildRequest({
          ...requiredInput,
          consent: false,
        }),
      (err: unknown) =>
        err instanceof AppError && err.code === "consent_required",
    );
  });

  it("builds Decentro body with confirmed required fields and no Classic-only keys", () => {
    const svc = new UistreamsInitiateService(testClient(), testOpts);
    const { body } = svc.buildRequest({
      ...requiredInput,
      referenceId: "ref-uis-1",
      skipSurvey: true,
    });

    assert.equal(body.reference_id, "ref-uis-1");
    assert.equal(body.consent, true);
    assert.equal(body.purpose, requiredInput.purpose);
    // Ingress token (when configured) is aligned into callback pathname.
    const callback = new URL(body.callback_url);
    assert.equal(callback.origin, "https://example.invalid");
    assert.equal(callback.pathname, getUistreamsVendorCallbackPath());
    assert.equal(body.redirect_url, requiredInput.redirectUrl);
    assert.equal(body.uistream, requiredInput.uistream);
    assert.equal(body.skip_survey, true);
    const defaults = svc.buildRequest(requiredInput);
    assert.equal(defaults.body.skip_survey, true);
    assert.equal(
      Object.prototype.hasOwnProperty.call(body, "consent_purpose"),
      false,
    );
    assert.equal(
      Object.prototype.hasOwnProperty.call(body, "abstract_access_token"),
      false,
    );
  });

  it("includes aligned callback_url when only a public origin is provided", () => {
    const svc = new UistreamsInitiateService(testClient(), testOpts);
    const { body } = svc.buildRequest({
      ...requiredInput,
      callbackUrl: "https://produce-tannery-legume.ngrok-free.dev",
      referenceId: "ref-uis-origin-only",
    });
    assert.ok(body.callback_url, "callback_url must be present on Decentro body");
    const callback = new URL(body.callback_url);
    assert.equal(callback.protocol, "https:");
    assert.equal(callback.host, "produce-tannery-legume.ngrok-free.dev");
    assert.equal(callback.pathname, getUistreamsVendorCallbackPath());
    assert.match(callback.pathname, /^\/api\/digilocker\/uistreams\/callback/);
  });

  it("posts callback_url on the outbound Decentro initiate body", async () => {
    let posted: Record<string, unknown> | null = null;
    const svc = new UistreamsInitiateService(
      new DecentroClient({
        baseUrl: "https://in.staging.decentro.tech",
        clientId: "test-client-id",
        clientSecret: "test-client-secret",
        fetchImpl: async (_input, init) => {
          posted = JSON.parse(String(init?.body ?? "{}")) as Record<
            string,
            unknown
          >;
          return new Response(JSON.stringify(mockUistreamsInitiateSuccess), {
            status: 200,
            headers: { "content-type": "application/json" },
          });
        },
      }),
      testOpts,
    );

    await svc.initiate({
      ...requiredInput,
      callbackUrl: "https://produce-tannery-legume.ngrok-free.dev",
      referenceId: "ref-uis-outbound-cb",
    });

    assert.ok(posted);
    assert.equal(typeof posted.callback_url, "string");
    const callback = new URL(String(posted.callback_url));
    assert.equal(callback.host, "produce-tannery-legume.ngrok-free.dev");
    assert.equal(callback.pathname, getUistreamsVendorCallbackPath());
  });

  it("generates a unique reference_id when omitted", () => {
    const svc = new UistreamsInitiateService(testClient(), testOpts);
    const a = svc.buildRequest(requiredInput);
    const b = svc.buildRequest(requiredInput);
    assert.ok(a.body.reference_id.length > 0);
    assert.ok(b.body.reference_id.length > 0);
    assert.notEqual(a.body.reference_id, b.body.reference_id);
  });

  it("resolves callback_url from env when the client omits it (FE path)", () => {
    if (env.DIGILOCKER_UISTREAMS_CALLBACK_URL) {
      // Matches production FE: no callbackUrl in POST body — server env + align.
      const svc = new UistreamsInitiateService(testClient(), testOpts);
      const { body } = svc.buildRequest({
        consent: true,
        purpose: requiredInput.purpose,
        redirectUrl: requiredInput.redirectUrl,
        uistream: requiredInput.uistream,
      });
      assert.ok(body.callback_url);
      const callback = new URL(body.callback_url);
      assert.equal(
        callback.host,
        new URL(env.DIGILOCKER_UISTREAMS_CALLBACK_URL).host,
      );
      assert.equal(callback.pathname, getUistreamsVendorCallbackPath());
      return;
    }
    const svc = new UistreamsInitiateService(testClient(), testOpts);
    assert.throws(
      () =>
        svc.buildRequest({
          consent: true,
          purpose: requiredInput.purpose,
          redirectUrl: requiredInput.redirectUrl,
          uistream: requiredInput.uistream,
        }),
      (err: unknown) =>
        err instanceof AppError &&
        err.code === "validation_error" &&
        /callback_url/.test(err.message),
    );
  });

  it("initiates, parses data.url, and persists session correlation", async () => {
    const svc = new UistreamsInitiateService(testClient(), testOpts);
    const result = await svc.initiate({
      ...requiredInput,
      referenceId: "ref-uis-persist",
    });

    assert.equal(
      result.decentroTxnId,
      mockUistreamsInitiateSuccess.decentroTxnId,
    );
    assert.equal(result.data.url, mockUistreamsInitiateSuccess.data.url);
    assert.equal(
      result.response_key,
      mockUistreamsInitiateSuccess.response_key,
    );
    assert.equal(result.flowSession.provider, "uistreams");
    assert.equal(result.flowSession.referenceId, "ref-uis-persist");
    assert.equal(result.flowSession.url, mockUistreamsInitiateSuccess.data.url);

    const stored = getUistreamsFlowSessionByPocId(result.pocSessionId);
    assert.ok(stored);
    assert.equal(stored?.ownershipToken, result.ownershipToken);
    assert.equal(stored?.decentroTxnId, result.decentroTxnId);
  });

  it("rejects non-SUCCESS initiate envelopes", async () => {
    const svc = new UistreamsInitiateService(
      testClient({
        [DECENTRO_UISTREAMS_ENDPOINTS.initiate]: () => ({
          status: 200,
          json: mockUistreamsInitiateFailure,
        }),
      }),
      testOpts,
    );

    await assert.rejects(
      () => svc.initiate(requiredInput),
      (err: unknown) =>
        err instanceof AppError && err.code === "decentro_response_failure",
    );
  });

  it("blocks when UIStreams feature flag is enforced and disabled", async () => {
    setUistreamsEnabledForTests(false);
    const svc = new UistreamsInitiateService(testClient(), {
      enforceLiveGate: false,
      enforceUistreamsFlag: true,
    });

    await assert.rejects(
      () => svc.initiate(requiredInput),
      (err: unknown) =>
        err instanceof AppError && err.code === "uistreams_disabled",
    );
  });

  it("posts to /v2/kyc/workflows/uistream only", async () => {
    let hitPath = "";
    const svc = new UistreamsInitiateService(
      new DecentroClient({
        baseUrl: "https://in.staging.decentro.tech",
        clientId: "test-client-id",
        clientSecret: "test-client-secret",
        fetchImpl: async (input) => {
          hitPath = new URL(String(input)).pathname;
          return new Response(JSON.stringify(mockUistreamsInitiateSuccess), {
            status: 200,
            headers: { "content-type": "application/json" },
          });
        },
      }),
      testOpts,
    );

    await svc.initiate(requiredInput);
    assert.equal(hitPath, DECENTRO_UISTREAMS_ENDPOINTS.initiate);
  });
});
