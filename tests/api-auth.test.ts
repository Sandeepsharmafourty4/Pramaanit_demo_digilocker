import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Server } from "node:http";
import { createApp } from "../apps/api/src/app.js";
import { env } from "../apps/api/src/config/env.js";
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

describe("DigiLocker POC API authentication", () => {
  it("keeps health and mock routes reachable without Bearer token", async () => {
    await withServer(async (baseUrl) => {
      const health = await fetch(`${baseUrl}/api/digilocker/health`);
      assert.equal(health.status, 200);

      const mock = await fetch(`${baseUrl}/api/mock/session`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ consent: true }),
      });
      assert.equal(mock.status, 200);
    });
  });

  it("rejects DigiLocker session without Bearer token", async () => {
    await withServer(async (baseUrl) => {
      const response = await fetch(`${baseUrl}/api/digilocker/session`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          consent: true,
          consentPurpose: "for document retrieval poc only",
          referenceId: "ref-auth-1",
        }),
      });
      assert.equal(response.status, 401);
      const payload = (await response.json()) as {
        error: { code: string };
      };
      assert.equal(payload.error.code, "unauthorized");
    });
  });

  it("rejects DigiLocker callback without Bearer token", async () => {
    await withServer(async (baseUrl) => {
      const response = await fetch(
        `${baseUrl}/api/digilocker/callback?sample=1`,
      );
      assert.equal(response.status, 401);
    });
  });

  it("accepts Bearer token then hits live gate on DigiLocker session", async () => {
    await withServer(async (baseUrl) => {
      assert.equal(env.DECENTRO_LIVE_CALLS_ENABLED, false);
      const response = await fetch(`${baseUrl}/api/digilocker/session`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...pocAuthHeaders(),
        },
        body: JSON.stringify({
          consent: true,
          consentPurpose: "for document retrieval poc only",
          referenceId: "ref-auth-2",
        }),
      });
      assert.equal(response.status, 501);
      const payload = (await response.json()) as {
        error: { code: string };
      };
      assert.equal(payload.error.code, "decentro_live_calls_disabled");
    });
  });
});
