import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  assertSafeProxyPayload,
  buildDigilockerUpstreamRequest,
  readDigilockerProxyEnv,
} from "../apps/web/src/lib/server/digilockerProxy.ts";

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
});
