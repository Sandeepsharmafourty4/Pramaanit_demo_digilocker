import { randomUUID } from "node:crypto";
import { AppError } from "../../errors.js";
import { env } from "../../config/env.js";
import { getHandoff } from "./handoffStore.js";
import { decideSubmissionMode } from "./liveConfig.js";
import { submitViaPramaanitContract } from "./liveAdapter.js";

export type SubmissionRecord = {
  submissionId: string;
  uploadSessionId: string;
  handoffId: string;
  requestId: string;
  requirementId: string;
  slotIndex: number;
  status: "PENDING_REVIEW";
  integration: "mock" | "pramaanit_local_test";
  pramaanitLiveSubmission: boolean;
  productionIntegrationAvailable: false;
  label: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  documentTypeCode: string;
  requirementName: string;
  issuedName: string;
  source: string;
  idempotencyKey: string;
  steps: string[];
};

const submissions = new Map<string, SubmissionRecord>();
const byRequirement = new Map<string, SubmissionRecord>();
const byIdempotency = new Map<string, SubmissionRecord>();

export function resetSubmissionStoreForTests(): void {
  submissions.clear();
  byRequirement.clear();
  byIdempotency.clear();
}

export async function submitHandoff(input: {
  handoffId: string;
  slotIndex: unknown;
  requestedMode: unknown;
  idempotencyKey: string;
}): Promise<SubmissionRecord> {
  const key = input.idempotencyKey.trim();
  if (key.length < 8 || key.length > 128) {
    throw new AppError("Idempotency-Key is required", {
      statusCode: 400,
      code: "validation_error",
    });
  }
  const prior = byIdempotency.get(key);
  if (prior) {
    if (prior.handoffId !== input.handoffId.trim()) {
      throw new AppError("Idempotency-Key was already used for another document.", {
        statusCode: 409,
        code: "idempotency_key_conflict",
      });
    }
    return prior;
  }

  const handoff = getHandoff(input.handoffId);
  if (!handoff.ready || !handoff.bytes) {
    throw new AppError("Document bytes have not been stored yet.", {
      statusCode: 409,
      code: "document_bytes_missing",
    });
  }
  if (handoff.match !== "match") {
    throw new AppError(
      "This document does not match the requested requirement and was not submitted.",
      { statusCode: 409, code: "document_requirement_mismatch" },
    );
  }
  const slotIndex = Number(input.slotIndex ?? 0);
  if (!Number.isInteger(slotIndex) || slotIndex < 0) {
    throw new AppError("Invalid slotIndex", {
      statusCode: 400,
      code: "validation_error",
    });
  }

  const requirementKey = `${handoff.requestId}:${handoff.requirementId}`;
  const existing = byRequirement.get(requirementKey);
  if (existing) {
    throw new AppError("This requirement already has a submission.", {
      statusCode: 409,
      code: "document_already_submitted",
      details: { submissionId: existing.submissionId, status: existing.status },
    });
  }

  const decision = decideSubmissionMode({
    requestedMode: input.requestedMode,
    enabled: env.PRAMAANIT_DOCUMENT_API_ENABLED,
    baseUrl: env.PRAMAANIT_API_BASE_URL,
    bearer: env.PRAMAANIT_STUDENT_BEARER,
  });
  if (decision.kind === "error") {
    throw new AppError(decision.message, {
      statusCode: decision.statusCode,
      code: decision.code,
    });
  }

  let record: SubmissionRecord;
  if (decision.kind === "mock") {
    const uploadSessionId = randomUUID();
    record = {
      submissionId: randomUUID(),
      uploadSessionId,
      handoffId: handoff.handoffId,
      requestId: handoff.requestId,
      requirementId: handoff.requirementId,
      slotIndex,
      status: "PENDING_REVIEW",
      integration: "mock",
      pramaanitLiveSubmission: false,
      productionIntegrationAvailable: false,
      label: "Mock submission — not a verified Pramaanit submission",
      fileName: handoff.fileName,
      mimeType: handoff.mimeType,
      sizeBytes: handoff.bytes.byteLength,
      documentTypeCode: handoff.documentTypeCode,
      requirementName: handoff.requirementName,
      issuedName: handoff.issuedName,
      source: handoff.source,
      idempotencyKey: key,
      steps: ["createUploadSession", "putBytes", "submit"],
    };
  } else {
    const live = await submitViaPramaanitContract({
      baseUrl: decision.baseUrl,
      bearer: decision.bearer,
      requestId: handoff.requestId,
      requirementId: handoff.requirementId,
      contentType: handoff.mimeType,
      fileName: handoff.fileName,
      bytes: handoff.bytes,
      slotIndex,
    });
    if (live.status !== "PENDING_REVIEW") {
      throw new AppError("Pramaanit submit returned an unexpected status.", {
        statusCode: 502,
        code: "pramaanit_request_failed",
      });
    }
    record = {
      submissionId: live.submissionId,
      uploadSessionId: live.uploadSessionId,
      handoffId: handoff.handoffId,
      requestId: handoff.requestId,
      requirementId: handoff.requirementId,
      slotIndex,
      status: "PENDING_REVIEW",
      integration: "pramaanit_local_test",
      pramaanitLiveSubmission: true,
      productionIntegrationAvailable: false,
      label:
        "Submitted through the Pramaanit FLOW-07 local-test contract. Production storage is not available.",
      fileName: handoff.fileName,
      mimeType: handoff.mimeType,
      sizeBytes: handoff.bytes.byteLength,
      documentTypeCode: handoff.documentTypeCode,
      requirementName: handoff.requirementName,
      issuedName: handoff.issuedName,
      source: handoff.source,
      idempotencyKey: key,
      steps: ["createUploadSession", "putBytes", "submit"],
    };
  }

  submissions.set(record.submissionId, record);
  byRequirement.set(requirementKey, record);
  byIdempotency.set(key, record);
  return record;
}

export function integrationStatus() {
  return {
    defaultMode: "mock" as const,
    liveEnabled: env.PRAMAANIT_DOCUMENT_API_ENABLED === true,
    credentialsConfigured: Boolean(
      env.PRAMAANIT_API_BASE_URL && env.PRAMAANIT_STUDENT_BEARER,
    ),
    productionIntegrationAvailable: false,
    note: "Mock submission is the default. Real mode uses the FLOW-07 upload-session, byte PUT, and submit contract and is off unless PRAMAANIT_DOCUMENT_API_ENABLED=true. The reference document service is local-test only.",
  };
}
