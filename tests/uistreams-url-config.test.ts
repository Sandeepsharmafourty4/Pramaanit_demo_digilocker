import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import type { Server } from "node:http";
import { env } from "../apps/api/src/config/env.js";
import { createApp } from "../apps/api/src/app.js";
import { DecentroClient } from "../apps/api/src/services/decentro/client.js";
import { getUistreamsVendorCallbackPath } from "../apps/api/src/services/uistreams/callbackPath.js";
import { DECENTRO_UISTREAMS_ENDPOINTS } from "../apps/api/src/services/uistreams/endpoints.js";
import {
  resetUistreamsEnabledForTests,
  setUistreamsEnabledForTests,
} from "../apps/api/src/services/uistreams/featureFlag.js";
import { UistreamsInitiateService } from "../apps/api/src/services/uistreams/initiate.js";
import { clearUistreamsFlowSessionsForTests } from "../apps/api/src/services/uistreams/sessionStore.js";
import { mockUistreamsInitiateSuccess } from "./fixtures/decentro-uistreams.js";
import { createMockDecentroFetch } from "./helpers/mockDecentroFetch.js";
import { pocAuthHeaders } from "./helpers/pocAuth.js";

const RENDER_CALLBACK_HOST = "pramaanit-demo-digilocker.onrender.com";
const RENDER_REDIRECT_HOST = "pramaanit-demo-digilocker-1.onrender.com";
const RENDER_CALLBACK_PATH = "/api/digilocker/uistreams/callback";
const RENDER_REDIRECT_PATH = "/digilocker/callback";

const testOpts = {
  enforceLiveGate: false as const,
  enforceUistreamsFlag: false as const,
};

function hostOf(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    return new URL(raw).host;
  } catch {
    return null;
  }
}

function pathOf(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    return new URL(raw).pathname;
  } catch {
    return null;
  }
}

describe("UIStreams redirect vs callback URL configuration", () => {
  beforeEach(() => {
    clearUistreamsFlowSessionsForTests();
    resetUistreamsEnabledForTests();
  });

  afterEach(() => {
    resetUistreamsEnabledForTests();
    clearUistreamsFlowSessionsForTests();
  });

  it("keeps callback and redirect on distinct Render hosts when env is configured", () => {
    const callbackHost = hostOf(env.DIGILOCKER_UISTREAMS_CALLBACK_URL);
    const redirectHost = hostOf(
      env.DIGILOCKER_UISTREAMS_REDIRECT_URL || env.DIGILOCKER_REDIRECT_URL,
    );

    // Skip-shaped assertion when a machine has no Render hybrid env — still
    // proves the two fields must never resolve to the same role/path.
    if (callbackHost && redirectHost) {
      assert.notEqual(
        callbackHost,
        redirectHost,
        "callback API host and browser redirect host must differ",
      );
    }

    if (callbackHost === RENDER_CALLBACK_HOST) {
      assert.equal(pathOf(env.DIGILOCKER_UISTREAMS_CALLBACK_URL), RENDER_CALLBACK_PATH);
      assert.notEqual(
        pathOf(env.DIGILOCKER_UISTREAMS_CALLBACK_URL),
        RENDER_REDIRECT_PATH,
      );
    }
    if (redirectHost === RENDER_REDIRECT_HOST) {
      const redirect =
        env.DIGILOCKER_UISTREAMS_REDIRECT_URL || env.DIGILOCKER_REDIRECT_URL;
      assert.equal(pathOf(redirect), RENDER_REDIRECT_PATH);
      assert.notEqual(pathOf(redirect), RENDER_CALLBACK_PATH);
    }
  });

  it("buildRequest without overrides uses env callback and redirect (not localhost interchange)", () => {
    if (!env.DIGILOCKER_UISTREAMS_CALLBACK_URL) {
      return;
    }
    const svc = new UistreamsInitiateService(
      new DecentroClient({
        baseUrl: "https://in.staging.decentro.tech",
        clientId: "test-client-id",
        clientSecret: "test-client-secret",
        fetchImpl: createMockDecentroFetch({
          [DECENTRO_UISTREAMS_ENDPOINTS.initiate]: () => ({
            status: 200,
            json: mockUistreamsInitiateSuccess,
          }),
        }),
      }),
      testOpts,
    );

    const { body } = svc.buildRequest({
      consent: true,
      purpose: "for document retrieval poc only",
      uistream: "DIGILOCKER_AADHAAR",
    });

    const callback = new URL(body.callback_url);
    const redirect = new URL(body.redirect_url);

    assert.equal(callback.pathname, getUistreamsVendorCallbackPath());
    assert.match(callback.pathname, /^\/api\/digilocker\/uistreams\/callback/);
    assert.notEqual(redirect.pathname, callback.pathname);

    assert.equal(
      redirect.host,
      hostOf(env.DIGILOCKER_UISTREAMS_REDIRECT_URL || env.DIGILOCKER_REDIRECT_URL),
    );
    assert.equal(callback.host, hostOf(env.DIGILOCKER_UISTREAMS_CALLBACK_URL));

    // Configured Render hybrid: no localhost redirect.
    if (callback.host === RENDER_CALLBACK_HOST) {
      assert.equal(redirect.host, RENDER_REDIRECT_HOST);
      assert.equal(redirect.pathname, RENDER_REDIRECT_PATH);
      assert.equal(redirect.protocol, "https:");
      assert.ok(!/^(localhost|127\.0\.0\.1)$/i.test(redirect.hostname));
    }
  });

  it("service-level overrides still work for tests, and keep roles separated", () => {
    const svc = new UistreamsInitiateService(
      new DecentroClient({
        baseUrl: "https://in.staging.decentro.tech",
        clientId: "test-client-id",
        clientSecret: "test-client-secret",
        fetchImpl: createMockDecentroFetch(),
      }),
      testOpts,
    );

    const { body } = svc.buildRequest({
      consent: true,
      purpose: "for document retrieval poc only",
      uistream: "DIGILOCKER_AADHAAR",
      callbackUrl: `https://${RENDER_CALLBACK_HOST}${RENDER_CALLBACK_PATH}`,
      redirectUrl: `https://${RENDER_REDIRECT_HOST}${RENDER_REDIRECT_PATH}`,
    });

    assert.equal(new URL(body.callback_url).host, RENDER_CALLBACK_HOST);
    assert.equal(new URL(body.redirect_url).host, RENDER_REDIRECT_HOST);
    assert.match(
      new URL(body.callback_url).pathname,
      /^\/api\/digilocker\/uistreams\/callback/,
    );
    assert.equal(new URL(body.redirect_url).pathname, RENDER_REDIRECT_PATH);
  });

  it("HTTP session route ignores body callbackUrl/redirectUrl overrides", async () => {
    if (!env.DIGILOCKER_UISTREAMS_CALLBACK_URL) {
      return;
    }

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

    setUistreamsEnabledForTests(true);
    const app = createApp({
      decentroClient: client,
      serviceOptions: { enforceLiveGate: false },
      uistreamsServiceOptions: {
        enforceLiveGate: false,
        enforceUistreamsFlag: true,
      },
    });
    const server: Server = await new Promise((resolve) => {
      const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });
    try {
      const address = server.address();
      assert.ok(address && typeof address === "object");
      const baseUrl = `http://127.0.0.1:${address.port}`;

      const response = await fetch(`${baseUrl}/api/digilocker/uistreams/session`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...pocAuthHeaders(),
        },
        body: JSON.stringify({
          consent: true,
          purpose: "for document retrieval poc only",
          uistream: "DIGILOCKER_AADHAAR",
          // Attempted silent substitution — must be ignored by the HTTP route.
          callbackUrl: "http://localhost:3999/api/digilocker/uistreams/callback",
          redirectUrl: "http://localhost:3001/digilocker/callback",
        }),
      });
      assert.equal(response.status, 200);
      assert.ok(posted);

      const callback = new URL(String(posted.callback_url));
      const redirect = new URL(String(posted.redirect_url));

      assert.notEqual(callback.hostname, "localhost");
      assert.notEqual(redirect.hostname, "localhost");
      assert.equal(callback.host, hostOf(env.DIGILOCKER_UISTREAMS_CALLBACK_URL));
      assert.equal(
        redirect.host,
        hostOf(env.DIGILOCKER_UISTREAMS_REDIRECT_URL || env.DIGILOCKER_REDIRECT_URL),
      );
      assert.match(callback.pathname, /^\/api\/digilocker\/uistreams\/callback/);
      assert.notEqual(callback.pathname, redirect.pathname);

      if (callback.host === RENDER_CALLBACK_HOST) {
        assert.equal(redirect.host, RENDER_REDIRECT_HOST);
        assert.equal(redirect.pathname, RENDER_REDIRECT_PATH);
      }
    } finally {
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    }
  });
});
