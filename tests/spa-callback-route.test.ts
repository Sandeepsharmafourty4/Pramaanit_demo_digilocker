import assert from "node:assert/strict";
import { describe, it, beforeEach } from "node:test";
import type { Server } from "node:http";
import { createApp } from "../apps/api/src/app.js";
import {
  clearFlowSessionsForTests,
  saveFlowSession,
} from "../apps/api/src/services/digilocker/sessionStore.js";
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

describe("DigiLocker callback routes after Next.js migration", () => {
  beforeEach(() => {
    clearFlowSessionsForTests();
  });

  it("API no longer serves the SPA at GET /digilocker/callback (UI moved to Next.js)", async () => {
    await withServer(async (baseUrl) => {
      const response = await fetch(`${baseUrl}/digilocker/callback?sample_key=1`);
      assert.equal(response.status, 404);
      const payload = (await response.json()) as {
        success: boolean;
        error: { code: string };
      };
      assert.equal(payload.success, false);
      assert.equal(payload.error.code, "not_found");
    });
  });

  it("GET /api/digilocker/callback returns keys-only intake without inventing code extraction", async () => {
    await withServer(async (baseUrl) => {
      const session = saveFlowSession({
        initialDecentroTransactionId: "TXN-CALLBACK-HTTP",
        initiateReferenceId: "ref-callback-http",
        abstractAccessToken: true,
      });

      const response = await fetch(
        `${baseUrl}/api/digilocker/callback?sample_unknown_key=secret-value`,
        {
          headers: pocAuthHeaders({
            pocSessionId: session.pocSessionId,
            ownershipToken: session.ownershipToken,
          }),
        },
      );
      assert.equal(response.status, 200);
      const payload = (await response.json()) as {
        success: boolean;
        data: {
          queryKeys: string[];
          digilockerCodeExtracted: boolean;
          accessTokenExchanged: boolean;
          note: string;
          flow: {
            status: string;
            pocSessionId: string;
            accessPath: string;
            abstractPathStagingClaim: string | null;
          };
        };
      };

      assert.equal(payload.success, true);
      assert.deepEqual(payload.data.queryKeys, ["sample_unknown_key"]);
      assert.equal(payload.data.digilockerCodeExtracted, false);
      assert.equal(payload.data.accessTokenExchanged, false);
      assert.match(payload.data.note, /unset/i);
      assert.equal(payload.data.flow.status, "ready");
      assert.equal(payload.data.flow.accessPath, "abstract");
      assert.equal(payload.data.flow.abstractPathStagingClaim, "UNKNOWN");
      assert.equal(payload.data.flow.pocSessionId, session.pocSessionId);
      assert.equal(JSON.stringify(payload).includes("secret-value"), false);
      assert.equal(
        JSON.stringify(payload).includes(session.ownershipToken),
        false,
      );
    });
  });

  it("rejects callback without ownership even with Bearer auth", async () => {
    await withServer(async (baseUrl) => {
      const response = await fetch(
        `${baseUrl}/api/digilocker/callback?sample_unknown_key=1`,
        { headers: pocAuthHeaders() },
      );
      assert.equal(response.status, 400);
      const payload = (await response.json()) as {
        error: { code: string };
      };
      assert.equal(payload.error.code, "validation_error");
    });
  });

  it("GET /health and GET /api/digilocker/health succeed", async () => {
    await withServer(async (baseUrl) => {
      const rootHealth = await fetch(`${baseUrl}/health`);
      assert.equal(rootHealth.status, 200);
      const digilockerHealth = await fetch(`${baseUrl}/api/digilocker/health`);
      assert.equal(digilockerHealth.status, 200);
      const payload = (await digilockerHealth.json()) as {
        success: boolean;
        data: { liveApiCallsEnabled: boolean };
      };
      assert.equal(payload.success, true);
      assert.equal(payload.data.liveApiCallsEnabled, false);
    });
  });
});
