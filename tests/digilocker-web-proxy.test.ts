import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  assertSafeProxyPayload,
  buildDigilockerUpstreamRequest,
  readDigilockerProxyEnv,
} from "../apps/web/src/lib/server/digilockerProxy.ts";
import { resolveNextBuildApiOrigin } from "../apps/web/src/lib/server/hosted-origin-guard.ts";

describe("DigiLocker Next.js server proxy", () => {
  it("injects server Bearer and ignores browser Authorization", () => {
    const incoming = new Headers({
      authorization: "Bearer browser-should-not-win",
      accept: "application/json",
      "content-type": "application/json",
      "x-poc-session-id": "poc-1",
      "x-poc-ownership-token": "own-1",
    });

    const built = buildDigilockerUpstreamRequest({
      method: "POST",
      pathSegments: ["session"],
      search: "",
      incomingHeaders: incoming,
      bodyText: JSON.stringify({ consent: true }),
      env: {
        apiOrigin: "http://127.0.0.1:3010",
        pocApiAccessToken: "server-only-poc-token-16",
      },
    });

    assert.equal(built.url, "http://127.0.0.1:3010/api/digilocker/session");
    const headers = built.init.headers as Headers;
    assert.equal(headers.get("authorization"), "Bearer server-only-poc-token-16");
    assert.equal(headers.get("x-poc-session-id"), "poc-1");
    assert.equal(headers.get("x-poc-ownership-token"), "own-1");
    assert.equal(built.init.body, JSON.stringify({ consent: true }));
  });

  it("forwards callback query string and ownership headers on GET", () => {
    const built = buildDigilockerUpstreamRequest({
      method: "GET",
      pathSegments: ["callback"],
      search: "?sample_unknown_key=secret-value",
      incomingHeaders: new Headers({
        "x-poc-session-id": "poc-2",
        "x-poc-ownership-token": "own-2",
      }),
      bodyText: null,
      env: {
        apiOrigin: "http://127.0.0.1:3010/",
        pocApiAccessToken: "server-only-poc-token-16",
      },
    });

    assert.equal(
      built.url,
      "http://127.0.0.1:3010/api/digilocker/callback?sample_unknown_key=secret-value",
    );
    assert.equal(built.init.body, undefined);
  });

  it("requires server POC token and blocks echoing it in responses", () => {
    assert.throws(
      () =>
        buildDigilockerUpstreamRequest({
          method: "GET",
          pathSegments: ["health"],
          search: "",
          incomingHeaders: new Headers(),
          bodyText: null,
          env: { apiOrigin: "http://127.0.0.1:3010", pocApiAccessToken: "" },
        }),
      /POC_API_ACCESS_TOKEN/,
    );

    assert.throws(
      () =>
        assertSafeProxyPayload(
          JSON.stringify({ token: "server-only-poc-token-16" }),
          "server-only-poc-token-16",
        ),
      /Refusing/,
    );

    assert.doesNotThrow(() =>
      assertSafeProxyPayload(
        JSON.stringify({ pocSessionId: "poc-1", ownershipToken: "own-1" }),
        "server-only-poc-token-16",
      ),
    );
  });

  it("reads server-only env keys (not NEXT_PUBLIC)", () => {
    const env = readDigilockerProxyEnv({
      DIGILOCKER_API_ORIGIN: "http://127.0.0.1:3010",
      POC_API_ACCESS_TOKEN: "server-only-poc-token-16",
      NEXT_PUBLIC_POC_API_ACCESS_TOKEN: "must-be-ignored",
    } as NodeJS.ProcessEnv);

    assert.equal(env.pocApiAccessToken, "server-only-poc-token-16");
    assert.equal(env.apiOrigin, "http://127.0.0.1:3010");
  });

  it("builds UIStreams session and status URLs against a Render origin", () => {
    const renderOrigin = "https://pramaanit-demo-digilocker.onrender.com";
    const env = {
      apiOrigin: renderOrigin,
      pocApiAccessToken: "server-only-poc-token-16",
    };

    const session = buildDigilockerUpstreamRequest({
      method: "POST",
      pathSegments: ["uistreams", "session"],
      search: "",
      incomingHeaders: new Headers({ "content-type": "application/json" }),
      bodyText: JSON.stringify({ consent: true }),
      env,
    });
    assert.equal(
      session.url,
      `${renderOrigin}/api/digilocker/uistreams/session`,
    );

    const status = buildDigilockerUpstreamRequest({
      method: "GET",
      pathSegments: ["uistreams", "status"],
      search: "",
      incomingHeaders: new Headers({
        "x-poc-session-id": "poc-uis",
        "x-poc-ownership-token": "own-uis",
      }),
      bodyText: null,
      env,
    });
    assert.equal(
      status.url,
      `${renderOrigin}/api/digilocker/uistreams/status`,
    );
  });

  it("does not treat blank DIGILOCKER_API_ORIGIN as configured", () => {
    const env = readDigilockerProxyEnv({
      DIGILOCKER_API_ORIGIN: "   ",
      POC_API_ACCESS_TOKEN: "server-only-poc-token-16",
      NODE_ENV: "development",
    } as NodeJS.ProcessEnv);
    assert.equal(env.apiOrigin, "http://127.0.0.1:3010");
  });

  it("requires non-localhost DIGILOCKER_API_ORIGIN in production", () => {
    assert.throws(
      () =>
        readDigilockerProxyEnv({
          NODE_ENV: "production",
          POC_API_ACCESS_TOKEN: "server-only-poc-token-16",
        } as NodeJS.ProcessEnv),
      /DIGILOCKER_API_ORIGIN is required/,
    );
    assert.throws(
      () =>
        readDigilockerProxyEnv({
          NODE_ENV: "production",
          DIGILOCKER_API_ORIGIN: "http://127.0.0.1:3010",
          POC_API_ACCESS_TOKEN: "server-only-poc-token-16",
        } as NodeJS.ProcessEnv),
      /must not point at localhost/,
    );
    const env = readDigilockerProxyEnv({
      NODE_ENV: "production",
      DIGILOCKER_API_ORIGIN: "https://pramaanit-demo-digilocker.onrender.com",
      POC_API_ACCESS_TOKEN: "server-only-poc-token-16",
    } as NodeJS.ProcessEnv);
    assert.equal(
      env.apiOrigin,
      "https://pramaanit-demo-digilocker.onrender.com",
    );
  });

  it("allows a localhost API origin for a local next build", () => {
    assert.equal(
      resolveNextBuildApiOrigin({
        NODE_ENV: "production",
        DIGILOCKER_API_ORIGIN: "http://127.0.0.1:3010",
      } as NodeJS.ProcessEnv),
      "http://127.0.0.1:3010",
    );
  });

  it("still rejects a localhost API origin for a hosted production build", () => {
    assert.throws(
      () =>
        resolveNextBuildApiOrigin({
          NODE_ENV: "production",
          RENDER: "true",
          DIGILOCKER_API_ORIGIN: "http://127.0.0.1:3010",
        } as NodeJS.ProcessEnv),
      /must not point at localhost/,
    );
    assert.throws(
      () =>
        resolveNextBuildApiOrigin({
          NODE_ENV: "production",
          DIGILOCKER_HOSTED_PRODUCTION: "true",
        } as NodeJS.ProcessEnv),
      /DIGILOCKER_API_ORIGIN is required/,
    );
    assert.equal(
      resolveNextBuildApiOrigin({
        NODE_ENV: "production",
        RENDER: "true",
        DIGILOCKER_API_ORIGIN: "https://pramaanit-demo-digilocker.onrender.com",
      } as NodeJS.ProcessEnv),
      "https://pramaanit-demo-digilocker.onrender.com",
    );
  });
});
