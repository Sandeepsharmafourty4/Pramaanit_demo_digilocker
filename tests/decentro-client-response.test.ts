import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AppError } from "../apps/api/src/errors.js";
import {
  DecentroClient,
  type DecentroSafeResponseMeta,
} from "../apps/api/src/services/decentro/client.js";

function testClient(fetchImpl: typeof fetch) {
  return new DecentroClient({
    baseUrl: "https://in.staging.decentro.tech",
    clientId: "test-client-id",
    clientSecret: "test-client-secret",
    fetchImpl,
  });
}

function assertSafeMeta(details: unknown): asserts details is DecentroSafeResponseMeta {
  assert.ok(details && typeof details === "object");
  const meta = details as Record<string, unknown>;
  assert.equal(typeof meta.upstreamStatus, "number");
  assert.ok(
    meta.contentType === null || typeof meta.contentType === "string",
  );
  assert.ok(meta.server === null || typeof meta.server === "string");
  assert.ok(
    meta.contentLengthHeader === null ||
      typeof meta.contentLengthHeader === "string",
  );
  assert.equal(typeof meta.bodyByteLength, "number");
  assert.equal(typeof meta.bodyEmpty, "boolean");
  assert.equal(typeof meta.bodyLooksLikeHtml, "boolean");
  const serialized = JSON.stringify(details);
  assert.equal(serialized.includes("<html"), false);
  assert.equal(serialized.includes("test-client-secret"), false);
  assert.equal(serialized.includes("test-client-id"), false);
}

describe("DecentroClient outbound destination (safe diagnostics)", () => {
  it("POSTs to the configured base host + path without exposing secrets in URL", async () => {
    let hit: { host: string; pathname: string; method: string } | null = null;
    const client = testClient(async (input, init) => {
      const url = new URL(String(input));
      hit = {
        host: url.host,
        pathname: url.pathname,
        method: String(init?.method ?? "GET"),
      };
      assert.equal(url.search, "");
      assert.equal(url.username, "");
      assert.equal(url.password, "");
      return new Response(
        JSON.stringify({
          decentroTxnId: "DEC_SAFE",
          status: "SUCCESS",
          responseCode: "S00000",
          data: { ok: true },
        }),
        {
          status: 200,
          headers: { "content-type": "application/json; charset=utf-8" },
        },
      );
    });

    await client.request({
      path: "/v2/kyc/workflows/uistream",
      body: { reference_id: "ref-safe-dest" },
      operation: "uistreams_initiate",
    });

    assert.ok(hit);
    assert.equal(hit.host, "in.staging.decentro.tech");
    assert.equal(hit.pathname, "/v2/kyc/workflows/uistream");
    assert.equal(hit.method, "POST");
  });
});

describe("DecentroClient safe non-JSON diagnostics", () => {
  it("captures safe metadata for non-JSON 4xx responses without body text", async () => {
    const html = "<html><body>gateway auth error</body></html>";
    const client = testClient(async () =>
      new Response(html, {
        status: 401,
        headers: {
          "content-type": "text/html; charset=utf-8",
          server: "mock-edge",
          "content-length": String(Buffer.byteLength(html)),
        },
      }),
    );

    await assert.rejects(
      () =>
        client.request({
          path: "/v2/kyc/digilocker/initiate_session",
          body: { reference_id: "ref-1" },
          operation: "initiate_session",
        }),
      (err: unknown) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.code, "decentro_invalid_response");
        assert.equal(err.statusCode, 502);
        assertSafeMeta(err.details);
        assert.equal(err.details.upstreamStatus, 401);
        assert.equal(err.details.contentType, "text/html; charset=utf-8");
        assert.equal(err.details.server, "mock-edge");
        assert.equal(err.details.bodyEmpty, false);
        assert.equal(err.details.bodyLooksLikeHtml, true);
        assert.equal(
          err.details.bodyByteLength,
          Buffer.byteLength(html, "utf8"),
        );
        assert.equal(JSON.stringify(err.details).includes(html), false);
        return true;
      },
    );
  });

  it("captures safe metadata for non-JSON 5xx responses without body text", async () => {
    const plain = "Bad Gateway from upstream edge";
    const client = testClient(async () =>
      new Response(plain, {
        status: 502,
        headers: {
          "content-type": "text/plain",
          server: "mock-proxy",
        },
      }),
    );

    await assert.rejects(
      () =>
        client.request({
          path: "/v2/kyc/digilocker/initiate_session",
          body: { reference_id: "ref-2" },
          operation: "initiate_session",
        }),
      (err: unknown) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.code, "decentro_invalid_response");
        assertSafeMeta(err.details);
        assert.equal(err.details.upstreamStatus, 502);
        assert.equal(err.details.contentType, "text/plain");
        assert.equal(err.details.server, "mock-proxy");
        assert.equal(err.details.bodyEmpty, false);
        assert.equal(err.details.bodyLooksLikeHtml, false);
        assert.equal(JSON.stringify(err.details).includes(plain), false);
        return true;
      },
    );
  });

  it("treats empty response body as parsed null (not invalid JSON)", async () => {
    const clientOk = testClient(async () =>
      new Response("", {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    const emptyOk = await clientOk.request({
      path: "/v2/kyc/digilocker/initiate_session",
      body: {},
      operation: "initiate_session",
    });
    assert.equal(emptyOk, null);

    const clientErr = testClient(async () =>
      new Response("", {
        status: 503,
        headers: {
          "content-type": "application/json",
          server: "mock-edge",
        },
      }),
    );
    await assert.rejects(
      () =>
        clientErr.request({
          path: "/v2/kyc/digilocker/initiate_session",
          body: {},
          operation: "initiate_session",
        }),
      (err: unknown) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.code, "decentro_api_error");
        assert.equal(err.statusCode, 503);
        assert.ok(err.details && typeof err.details === "object");
        const details = err.details as { statusCode?: number; server?: string };
        assert.equal(details.statusCode, 503);
        assert.equal(details.server, "mock-edge");
        return true;
      },
    );
  });

  it("surfaces Decentro validation message and responseKey on JSON 422 without dumping nested payloads", async () => {
    const payload = {
      decentroTxnId: "DEC_ERR",
      status: "FAILURE",
      responseCode: "E00009",
      message:
        "Kindly reach out to support@decentro.tech to configure callback url.",
      responseKey: "error_callback_url",
      data: {
        documentBase64: "SHOULD_NOT_APPEAR",
        aadhaarUid: "1234",
      },
    };
    const client = testClient(async () =>
      new Response(JSON.stringify(payload), {
        status: 422,
        headers: { "content-type": "application/json" },
      }),
    );

    await assert.rejects(
      () =>
        client.request({
          path: "/v2/kyc/workflows/uistream",
          body: { reference_id: "ref-422" },
          operation: "uistreams_initiate",
        }),
      (err: unknown) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.code, "decentro_api_error");
        assert.equal(err.statusCode, 422);
        assert.match(err.message, /error_callback_url|configure callback url/i);
        assert.ok(err.details && typeof err.details === "object");
        const details = err.details as {
          responseKey?: string;
          responseCode?: string;
          message?: string;
          safeTopLevelFields?: Record<string, unknown>;
        };
        assert.equal(details.responseKey, "error_callback_url");
        assert.equal(details.responseCode, "E00009");
        assert.match(String(details.message), /configure callback url/i);
        const serialized = JSON.stringify(err.details);
        assert.equal(serialized.includes("SHOULD_NOT_APPEAR"), false);
        assert.equal(serialized.includes("documentBase64"), false);
        assert.equal(serialized.includes("aadhaarUid"), false);
        assert.equal(serialized.includes("test-client-secret"), false);
        return true;
      },
    );
  });

  it("returns valid JSON success payloads unchanged", async () => {
    const payload = {
      decentroTxnId: "DEC_TEST",
      status: "SUCCESS",
      responseCode: "S00000",
      data: { authorizationUrl: "https://example.test/auth" },
    };
    const client = testClient(async () =>
      new Response(JSON.stringify(payload), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

    const result = await client.request<typeof payload>({
      path: "/v2/kyc/digilocker/initiate_session",
      body: { reference_id: "ref-ok" },
      operation: "initiate_session",
    });
    assert.deepEqual(result, payload);
  });
});
