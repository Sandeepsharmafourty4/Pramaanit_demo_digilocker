import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Server } from "node:http";
import { createApp } from "../apps/api/src/app.js";
import { pocAuthHeaders } from "./helpers/pocAuth.js";

async function withServer(
  run: (baseUrl: string) => Promise<void>,
): Promise<void> {
  const app = createApp();
  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });

  try {
    const address = server.address();
    assert.ok(address && typeof address === "object");
    const baseUrl = `http://127.0.0.1:${address.port}`;
    await run(baseUrl);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
}

describe("Mock DigiLocker HTTP API (node:http)", () => {
  it("rejects mock session without consent", async () => {
    await withServer(async (baseUrl) => {
      const response = await fetch(`${baseUrl}/api/mock/session`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ consent: false }),
      });
      assert.equal(response.status, 400);
      const payload = (await response.json()) as {
        success: boolean;
        error: { code: string };
      };
      assert.equal(payload.success, false);
      assert.equal(payload.error.code, "consent_required");
    });
  });

  it("creates session, lists sample docs including the original catalogue, and downloads without Base64", async () => {
    await withServer(async (baseUrl) => {
      const sessionResponse = await fetch(`${baseUrl}/api/mock/session`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ consent: true }),
      });
      assert.equal(sessionResponse.status, 200);
      const sessionPayload = (await sessionResponse.json()) as {
        success: boolean;
        data: { sessionId: string; mode: string };
      };
      assert.equal(sessionPayload.success, true);
      assert.equal(sessionPayload.data.mode, "mock");
      assert.ok(sessionPayload.data.sessionId);

      const listResponse = await fetch(`${baseUrl}/api/mock/issued-documents`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          sessionId: sessionPayload.data.sessionId,
          consent: true,
        }),
      });
      assert.equal(listResponse.status, 200);
      const listPayload = (await listResponse.json()) as {
        success: boolean;
        data: { documents: Array<{ id: string }> };
      };
      const ids = listPayload.data.documents.map((doc) => doc.id);
      assert.ok(ids.includes("mock-doc-aadhaar"));
      assert.ok(ids.includes("mock-doc-pan"));
      assert.ok(ids.includes("mock-doc-marksheet"));
      assert.ok(ids.includes("mock-doc-10th-marksheet"));

      const downloadResponse = await fetch(`${baseUrl}/api/mock/download`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          sessionId: sessionPayload.data.sessionId,
          documentId: listPayload.data.documents[0].id,
          consent: true,
        }),
      });
      assert.equal(downloadResponse.status, 200);
      const downloadPayload = await downloadResponse.json();
      const serialized = JSON.stringify(downloadPayload);
      assert.equal(serialized.includes("base64"), false);
      assert.equal(serialized.includes('"file"'), false);
    });
  });

  it("keeps DigiLocker session gated while live calls are disabled", async () => {
    await withServer(async (baseUrl) => {
      const response = await fetch(`${baseUrl}/api/digilocker/session`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...pocAuthHeaders(),
        },
        body: JSON.stringify({
          consent: true,
          consentPurpose: "for document retrieval poc only",
          referenceId: "ref-http-test-1",
        }),
      });
      assert.equal(response.status, 501);
      const payload = (await response.json()) as {
        success: boolean;
        error: { code: string };
      };
      assert.equal(payload.error.code, "decentro_live_calls_disabled");
    });
  });
});
