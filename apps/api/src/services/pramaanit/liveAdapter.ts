import { randomUUID } from "node:crypto";
import { AppError } from "../../errors.js";

export type PramaanitSubmitInput = {
  baseUrl: string;
  bearer: string;
  requestId: string;
  requirementId: string;
  contentType: string;
  fileName: string;
  bytes: Buffer;
  slotIndex: number;
  fetchImpl?: typeof fetch;
};

export type PramaanitSubmitResult = {
  uploadSessionId: string;
  submissionId: string;
  status: string;
};

type JsonRecord = Record<string, unknown>;

/**
 * Server-side FLOW-07 sequence. Signed upload URLs and the bearer stay here.
 * Errors never include those values.
 */
export async function submitViaPramaanitContract(
  input: PramaanitSubmitInput,
): Promise<PramaanitSubmitResult> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const base = input.baseUrl.replace(/\/$/, "");
  const requirementPath = `/v1/student/verification-requests/${encodeURIComponent(input.requestId)}/documents/${encodeURIComponent(input.requirementId)}`;
  const sessionKey = randomUUID();

  const sessionResponse = await fetchImpl(`${base}${requirementPath}/upload-sessions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${input.bearer}`,
      Accept: "application/json",
      "Content-Type": "application/json",
      "Idempotency-Key": sessionKey,
    },
    body: JSON.stringify({
      contentType: input.contentType,
      contentLength: input.bytes.byteLength,
      slotIndex: input.slotIndex,
      fileName: input.fileName,
    }),
  });
  const sessionBody = await readJson(sessionResponse);
  if (!sessionResponse.ok) {
    throw stepError("create upload session", sessionResponse.status);
  }
  const uploadSessionId = stringField(sessionBody, "uploadSessionId");
  const uploadUrl = stringField(sessionBody, "uploadUrl");
  if (!uploadSessionId || !uploadUrl) {
    throw stepError("create upload session", sessionResponse.status);
  }

  const putResponse = await fetchImpl(uploadUrl, {
    method: "PUT",
    headers: { "Content-Type": input.contentType },
    body: input.bytes,
  });
  if (!putResponse.ok) {
    throw stepError("upload document bytes", putResponse.status);
  }

  const submitResponse = await fetchImpl(`${base}${requirementPath}/submissions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${input.bearer}`,
      Accept: "application/json",
      "Content-Type": "application/json",
      "Idempotency-Key": randomUUID(),
    },
    body: JSON.stringify({
      uploadSessionId,
      slotIndex: input.slotIndex,
    }),
  });
  const submitBody = await readJson(submitResponse);
  if (!submitResponse.ok) {
    throw stepError("submit document", submitResponse.status);
  }
  const submissionId = stringField(submitBody, "submissionId");
  const status = stringField(submitBody, "status");
  if (!submissionId || !status) {
    throw stepError("submit document", submitResponse.status);
  }
  return { uploadSessionId, submissionId, status };
}

function stepError(step: string, status: number): AppError {
  return new AppError(`Pramaanit ${step} failed (${status}).`, {
    statusCode: status >= 400 && status < 600 ? status : 502,
    code: "pramaanit_request_failed",
  });
}

async function readJson(response: Response): Promise<JsonRecord> {
  try {
    const payload = (await response.json()) as unknown;
    if (payload && typeof payload === "object" && !Array.isArray(payload)) {
      return payload as JsonRecord;
    }
  } catch {
    /* non-JSON body — caller treats missing fields as failure */
  }
  return {};
}

function stringField(body: JsonRecord, key: string): string {
  const value = body[key];
  return typeof value === "string" ? value.trim() : "";
}
