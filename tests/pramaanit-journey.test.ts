import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Server } from "node:http";
import { describe, it } from "node:test";
import { createApp } from "../apps/api/src/app.js";
import {
  STUDENT_DOCUMENT_MAX_BYTES,
  assertStudentDocument,
} from "../apps/api/src/services/pramaanit/documentRules.js";
import { decideSubmissionMode } from "../apps/api/src/services/pramaanit/liveConfig.js";
import { submitViaPramaanitContract } from "../apps/api/src/services/pramaanit/liveAdapter.js";
import { matchIssuedDocument as apiMatch } from "../apps/api/src/services/pramaanit/requirementMatch.js";
import { matchIssuedDocument as webMatch } from "../apps/web/src/lib/requirement-match.js";
import { validateStudentFile } from "../apps/web/src/lib/student-file.js";
import { resolveJourneyForIssuedFile } from "../apps/web/src/lib/student-journey.js";

const PDF = Buffer.from(
  "%PDF-1.1\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n",
  "utf8",
);

async function withServer(run: (baseUrl: string) => Promise<void>): Promise<void> {
  const app = createApp();
  const server: Server = await new Promise((resolve) => {
    const listening = app.listen(0, "127.0.0.1", () => resolve(listening));
  });
  try {
    const address = server.address();
    assert.ok(address && typeof address === "object");
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
}

function ids() {
  return {
    requestId: `req-${randomUUID()}`,
    requirementId: `doc-${randomUUID()}`,
  };
}

async function postJson(url: string, body: unknown, headers: Record<string, string> = {}) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
  const payload = (await response.json()) as {
    success: boolean;
    data?: Record<string, unknown>;
    error?: { code?: string; message?: string };
  };
  return { response, payload };
}

describe("Pramaanit student document journey", () => {
  it("keeps web and API requirement matching in sync", () => {
    const samples = [
      {
        documentTypeCode: "10TH_MARKSHEET",
        requirementName: "10th Marksheet",
        issuedName: "10th Marksheet (mock)",
        issuedDoctype: "SSCER",
      },
      {
        documentTypeCode: "10TH_MARKSHEET",
        requirementName: "10th Marksheet",
        issuedName: "Class XII Marksheet (mock)",
        issuedDoctype: "HSCER",
      },
      {
        documentTypeCode: "10TH_MARKSHEET",
        requirementName: "10th Marksheet",
        issuedName: "PAN Card (mock)",
        issuedDoctype: "PANCR",
      },
      {
        documentTypeCode: "ACADEMIC_CERTIFICATE",
        requirementName: "Academic Certificate",
        issuedName: "Degree certificate",
        issuedDoctype: "CERT",
      },
      {
        documentTypeCode: "GOVERNMENT_ID",
        requirementName: "Aadhaar",
        issuedName: "Aadhaar",
        issuedDoctype: "EAADHAAR",
      },
      {
        documentTypeCode: "10TH_MARKSHEET",
        requirementName: "10th Marksheet",
        issuedName: "Aadhaar",
        issuedDoctype: "EAADHAAR",
      },
    ];
    for (const sample of samples) {
      assert.equal(apiMatch(sample), webMatch(sample));
    }
    assert.equal(apiMatch(samples[0]), "match");
    assert.equal(apiMatch(samples[1]), "mismatch");
    assert.equal(apiMatch(samples[2]), "mismatch");
    assert.equal(apiMatch(samples[4]), "match");
    assert.equal(apiMatch(samples[5]), "mismatch");
  });

  it("routes a retrieved Aadhaar file to the Aadhaar requirement, not the 10th marksheet", () => {
    const target = resolveJourneyForIssuedFile(
      {
        requestId: "req-abc-pending",
        requirementId: "marksheet-10",
        documentName: "10th Marksheet",
        documentTypeCode: "10TH_MARKSHEET",
      },
      { name: "Aadhaar", doctype: "EAADHAAR" },
    );
    assert.ok(target);
    assert.equal(target.requirementId, "aadhaar");
    assert.equal(target.documentTypeCode, "GOVERNMENT_ID");
    const tenth = resolveJourneyForIssuedFile(null, {
      name: "10th Marksheet (mock)",
      doctype: "SSCER",
    });
    assert.equal(tenth?.requirementId, "marksheet-10");
  });

  it("rejects unsupported, empty, and oversized files before upload", () => {
    assert.equal(validateStudentFile({ type: "text/plain", size: 10 }).ok, false);
    assert.equal(validateStudentFile({ type: "application/pdf", size: 0 }).ok, false);
    assert.equal(
      validateStudentFile({
        type: "application/pdf",
        size: STUDENT_DOCUMENT_MAX_BYTES + 1,
      }).ok,
      false,
    );
    assert.equal(validateStudentFile({ type: "application/pdf", size: 120 }).ok, true);
    assert.throws(
      () => assertStudentDocument({ mimeType: "text/plain", byteLength: 10 }),
      (error: { code?: string }) => error.code === "document_type_unsupported",
    );
    assert.throws(
      () => assertStudentDocument({ mimeType: "application/pdf", byteLength: 0 }),
      (error: { code?: string }) => error.code === "empty_document",
    );
    assert.throws(
      () =>
        assertStudentDocument({
          mimeType: "application/pdf",
          byteLength: STUDENT_DOCUMENT_MAX_BYTES + 1,
        }),
      (error: { code?: string }) => error.code === "document_too_large",
    );
  });

  it("defaults to mock mode and refuses live mode without configuration", () => {
    assert.deepEqual(
      decideSubmissionMode({ requestedMode: undefined, enabled: false }),
      { kind: "mock" },
    );
    assert.equal(
      decideSubmissionMode({ requestedMode: "live", enabled: false }).kind,
      "error",
    );
    const missing = decideSubmissionMode({
      requestedMode: "live",
      enabled: true,
      baseUrl: "",
      bearer: "",
    });
    assert.equal(missing.kind, "error");
    if (missing.kind === "error") {
      assert.equal(missing.code, "pramaanit_credentials_missing");
      assert.equal(missing.message.includes("Bearer"), false);
    }
  });

  it("calls the FLOW-07 session, byte PUT, and submit contract without leaking the bearer", async () => {
    const secret = "student-bearer-not-for-logs";
    const calls: Array<{ url: string; method: string; authorization: string }> = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = init?.method || "GET";
      const headers = new Headers(init?.headers);
      calls.push({
        url,
        method,
        authorization: headers.get("authorization") || "",
      });
      if (url.endsWith("/upload-sessions")) {
        return new Response(
          JSON.stringify({
            uploadSessionId: "11111111-1111-4111-8111-111111111111",
            uploadUrl: "https://storage.example/signed-put",
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (url === "https://storage.example/signed-put") {
        return new Response("OK", { status: 200 });
      }
      return new Response(
        JSON.stringify({
          submissionId: "22222222-2222-4222-8222-222222222222",
          status: "PENDING_REVIEW",
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    };

    const result = await submitViaPramaanitContract({
      baseUrl: "http://pramaanit.local",
      bearer: secret,
      requestId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      requirementId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      contentType: "application/pdf",
      fileName: "10th-marksheet.pdf",
      bytes: PDF,
      slotIndex: 0,
      fetchImpl,
    });
    assert.equal(result.status, "PENDING_REVIEW");
    assert.equal(calls.length, 3);
    assert.equal(calls[0]?.method, "POST");
    assert.equal(calls[1]?.method, "PUT");
    assert.equal(calls[1]?.url, "https://storage.example/signed-put");
    assert.equal(calls[1]?.authorization, "");
    assert.equal(calls[2]?.method, "POST");
    assert.ok(calls[2]?.url.endsWith("/submissions"));

    const failingFetch: typeof fetch = async () =>
      new Response(JSON.stringify({ uploadUrl: "https://storage.example/signed-put" }), {
        status: 500,
        headers: { "content-type": "application/json" },
      });
    await assert.rejects(
      () =>
        submitViaPramaanitContract({
          baseUrl: "http://pramaanit.local",
          bearer: secret,
          requestId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
          requirementId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
          contentType: "application/pdf",
          fileName: "10th-marksheet.pdf",
          bytes: PDF,
          slotIndex: 0,
          fetchImpl: failingFetch,
        }),
      (error: Error) =>
        !error.message.includes(secret) && !error.message.includes("signed-put"),
    );
  });

  it("keeps the retrieved PDF bytes on the digilocker handoff and submits PENDING_REVIEW", async () => {
    await withServer(async (baseUrl) => {
      const { requestId, requirementId } = ids();
      const created = await postJson(`${baseUrl}/api/pramaanit/handoff`, {
        source: "digilocker",
        requestId,
        requirementId,
        documentTypeCode: "GOVERNMENT_ID",
        requirementName: "Aadhaar",
        issuedName: "Aadhaar",
        issuedDoctype: "EAADHAAR",
        fileName: "Aadhaar.pdf",
        mimeType: "application/pdf",
      });
      assert.equal(created.response.status, 201);
      const handoffId = String(created.payload.data?.handoffId);
      assert.equal(created.payload.data?.ready, false);
      assert.equal(created.payload.data?.source, "digilocker");
      assert.equal(created.payload.data?.mockFile, false);

      const put = await fetch(
        `${baseUrl}/api/pramaanit/handoff/bytes?handoffId=${encodeURIComponent(handoffId)}`,
        {
          method: "PUT",
          headers: { "content-type": "application/pdf" },
          body: PDF,
        },
      );
      assert.equal(put.status, 200);

      const file = await fetch(
        `${baseUrl}/api/pramaanit/handoff/file?handoffId=${encodeURIComponent(handoffId)}`,
      );
      assert.equal(file.status, 200);
      assert.equal(file.headers.get("content-type")?.split(";")[0], "application/pdf");
      const bytes = Buffer.from(await file.arrayBuffer());
      assert.equal(bytes.equals(PDF), true);

      const submitted = await postJson(
        `${baseUrl}/api/pramaanit/submissions`,
        { handoffId, slotIndex: 0 },
        { "idempotency-key": randomUUID() },
      );
      assert.equal(submitted.response.status, 200);
      assert.equal(submitted.payload.data?.status, "PENDING_REVIEW");
      assert.equal(submitted.payload.data?.fileName, "Aadhaar.pdf");
      assert.equal(submitted.payload.data?.documentTypeCode, "GOVERNMENT_ID");
      assert.equal(submitted.payload.data?.pramaanitLiveSubmission, false);
    });
  });

  it("hands a matching mock PDF to preview and a mock PENDING_REVIEW submission", async () => {
    await withServer(async (baseUrl) => {
      const { requestId, requirementId } = ids();
      const created = await postJson(`${baseUrl}/api/pramaanit/handoff`, {
        source: "mock",
        requestId,
        requirementId,
        documentTypeCode: "10TH_MARKSHEET",
        requirementName: "10th Marksheet",
        fileName: "10th-marksheet.pdf",
        mimeType: "application/pdf",
        documentId: "mock-doc-10th-marksheet",
      });
      assert.equal(created.response.status, 201);
      const handoffId = String(created.payload.data?.handoffId);
      assert.equal(created.payload.data?.ready, true);
      assert.equal(created.payload.data?.mockFile, true);
      assert.equal(created.payload.data?.match, "match");

      const file = await fetch(
        `${baseUrl}/api/pramaanit/handoff/file?handoffId=${encodeURIComponent(handoffId)}`,
      );
      assert.equal(file.status, 200);
      const bytes = Buffer.from(await file.arrayBuffer());
      assert.equal(bytes.subarray(0, 5).toString("utf8"), "%PDF-");
      assert.ok(bytes.toString("utf8").includes("10th Marksheet"));

      const submitted = await postJson(
        `${baseUrl}/api/pramaanit/submissions`,
        { handoffId, slotIndex: 0 },
        { "idempotency-key": randomUUID() },
      );
      assert.equal(submitted.response.status, 200);
      assert.equal(submitted.payload.data?.status, "PENDING_REVIEW");
      assert.equal(submitted.payload.data?.integration, "mock");
      assert.equal(submitted.payload.data?.pramaanitLiveSubmission, false);
      assert.equal(submitted.payload.data?.productionIntegrationAvailable, false);
      assert.deepEqual(submitted.payload.data?.steps, [
        "createUploadSession",
        "putBytes",
        "submit",
      ]);
      const serialized = JSON.stringify(submitted.payload);
      assert.equal(serialized.includes("uploadUrl"), false);
      assert.equal(serialized.includes("Bearer"), false);
      assert.equal(serialized.toLowerCase().includes("aadhaar"), false);
    });
  });

  it("accepts a manual PDF through the same handoff and submit path", async () => {
    await withServer(async (baseUrl) => {
      const { requestId, requirementId } = ids();
      const created = await postJson(`${baseUrl}/api/pramaanit/handoff`, {
        source: "manual",
        requestId,
        requirementId,
        documentTypeCode: "10TH_MARKSHEET",
        requirementName: "10th Marksheet",
        fileName: "scan.pdf",
        mimeType: "application/pdf",
      });
      assert.equal(created.response.status, 201);
      const handoffId = String(created.payload.data?.handoffId);
      const put = await fetch(
        `${baseUrl}/api/pramaanit/handoff/bytes?handoffId=${encodeURIComponent(handoffId)}`,
        {
          method: "PUT",
          headers: { "content-type": "application/pdf" },
          body: PDF,
        },
      );
      assert.equal(put.status, 200);
      const submitted = await postJson(
        `${baseUrl}/api/pramaanit/submissions`,
        { handoffId, slotIndex: 0 },
        { "idempotency-key": randomUUID() },
      );
      assert.equal(submitted.payload.data?.status, "PENDING_REVIEW");
      assert.equal(submitted.payload.data?.source, "manual");
      assert.equal(submitted.payload.data?.fileName, "scan.pdf");
    });
  });

  it("does not attach an unrelated DigiLocker document", async () => {
    await withServer(async (baseUrl) => {
      const { requestId, requirementId } = ids();
      const created = await postJson(`${baseUrl}/api/pramaanit/handoff`, {
        source: "mock",
        requestId,
        requirementId,
        documentTypeCode: "10TH_MARKSHEET",
        requirementName: "10th Marksheet",
        fileName: "pan.pdf",
        mimeType: "application/pdf",
        documentId: "mock-doc-pan",
      });
      assert.equal(created.response.status, 409);
      assert.equal(created.payload.error?.code, "document_requirement_mismatch");
    });
  });

  it("rejects an empty body, a non-PDF payload, and a file over 10 MB", async () => {
    await withServer(async (baseUrl) => {
      const { requestId, requirementId } = ids();
      const created = await postJson(`${baseUrl}/api/pramaanit/handoff`, {
        source: "manual",
        requestId,
        requirementId,
        documentTypeCode: "10TH_MARKSHEET",
        requirementName: "10th Marksheet",
        fileName: "scan.pdf",
        mimeType: "application/pdf",
      });
      const handoffId = String(created.payload.data?.handoffId);
      const empty = await fetch(
        `${baseUrl}/api/pramaanit/handoff/bytes?handoffId=${encodeURIComponent(handoffId)}`,
        { method: "PUT", headers: { "content-type": "application/pdf" }, body: Buffer.alloc(0) },
      );
      const emptyBody = (await empty.json()) as { error?: { code?: string } };
      assert.equal(empty.status, 400);
      assert.equal(emptyBody.error?.code, "empty_document");

      const text = await fetch(
        `${baseUrl}/api/pramaanit/handoff/bytes?handoffId=${encodeURIComponent(handoffId)}`,
        {
          method: "PUT",
          headers: { "content-type": "application/pdf" },
          body: Buffer.from("not-a-pdf"),
        },
      );
      const textBody = (await text.json()) as { error?: { code?: string } };
      assert.equal(text.status, 400);
      assert.equal(textBody.error?.code, "document_type_unsupported");

      const tooBig = await fetch(
        `${baseUrl}/api/pramaanit/handoff/bytes?handoffId=${encodeURIComponent(handoffId)}`,
        {
          method: "PUT",
          headers: { "content-type": "application/pdf" },
          body: Buffer.alloc(STUDENT_DOCUMENT_MAX_BYTES + 1, 0x25),
        },
      );
      const tooBigBody = (await tooBig.json()) as { error?: { code?: string } };
      assert.equal(tooBig.status, 400);
      assert.equal(tooBigBody.error?.code, "document_too_large");
    });
  });

  it("replays the same idempotency key and blocks a second submission", async () => {
    await withServer(async (baseUrl) => {
      const { requestId, requirementId } = ids();
      const created = await postJson(`${baseUrl}/api/pramaanit/handoff`, {
        source: "mock",
        requestId,
        requirementId,
        documentTypeCode: "10TH_MARKSHEET",
        requirementName: "10th Marksheet",
        fileName: "10th-marksheet.pdf",
        mimeType: "application/pdf",
        documentId: "mock-doc-10th-marksheet",
      });
      const handoffId = String(created.payload.data?.handoffId);
      const key = randomUUID();
      const first = await postJson(
        `${baseUrl}/api/pramaanit/submissions`,
        { handoffId, slotIndex: 0 },
        { "idempotency-key": key },
      );
      const second = await postJson(
        `${baseUrl}/api/pramaanit/submissions`,
        { handoffId, slotIndex: 0 },
        { "idempotency-key": key },
      );
      assert.equal(first.payload.data?.submissionId, second.payload.data?.submissionId);

      const duplicate = await postJson(
        `${baseUrl}/api/pramaanit/submissions`,
        { handoffId, slotIndex: 0 },
        { "idempotency-key": randomUUID() },
      );
      assert.equal(duplicate.response.status, 409);
      assert.equal(duplicate.payload.error?.code, "document_already_submitted");
    });
  });

  it("reports real API mode disabled by default and does not echo secrets", async () => {
    await withServer(async (baseUrl) => {
      const status = await fetch(`${baseUrl}/api/pramaanit/integration`);
      const payload = (await status.json()) as {
        data: { defaultMode: string; liveEnabled: boolean; productionIntegrationAvailable: boolean };
      };
      assert.equal(payload.data.defaultMode, "mock");
      assert.equal(payload.data.liveEnabled, false);
      assert.equal(payload.data.productionIntegrationAvailable, false);
      const serialized = JSON.stringify(payload);
      assert.equal(serialized.toLowerCase().includes("bearer"), false);

      const { requestId, requirementId } = ids();
      const created = await postJson(`${baseUrl}/api/pramaanit/handoff`, {
        source: "mock",
        requestId,
        requirementId,
        documentTypeCode: "10TH_MARKSHEET",
        requirementName: "10th Marksheet",
        fileName: "10th-marksheet.pdf",
        mimeType: "application/pdf",
        documentId: "mock-doc-10th-marksheet",
      });
      const live = await postJson(
        `${baseUrl}/api/pramaanit/submissions`,
        {
          handoffId: created.payload.data?.handoffId,
          slotIndex: 0,
          mode: "live",
        },
        { "idempotency-key": randomUUID() },
      );
      assert.equal(live.response.status, 409);
      assert.equal(live.payload.error?.code, "pramaanit_live_disabled");
      assert.equal(JSON.stringify(live.payload).toLowerCase().includes("bearer"), false);
    });
  });
});
