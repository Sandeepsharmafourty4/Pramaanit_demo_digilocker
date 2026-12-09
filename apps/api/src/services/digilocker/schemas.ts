import { z } from "zod";
import { AppError } from "../../errors.js";
import { isKnownDigilockerResponseKey } from "./responseKeys.js";

/** Decentro DigiLocker error examples document 20–50 char consent_purpose. */
export const consentPurposeSchema = z
  .string()
  .min(20, "consent_purpose must be at least 20 characters")
  .max(50, "consent_purpose must be at most 50 characters");

const commonEnvelopeSchema = z
  .object({
    decentroTxnId: z.string().min(1),
    status: z.string().min(1),
    responseCode: z.string().min(1),
    message: z.string().optional(),
    responseKey: z.string().optional(),
  })
  .passthrough();

export type DecentroEnvelope = z.infer<typeof commonEnvelopeSchema>;

export type DecentroFailureDetails = {
  operation: string;
  status: string;
  responseCode: string;
  responseKey?: string;
  message?: string;
  knownResponseKey: boolean;
};

/**
 * Reject Decentro DigiLocker envelopes that are not SUCCESS.
 * Preserves only safe metadata — never attaches raw `data` / Base64 / secrets.
 */
export function assertDecentroSuccessEnvelope(
  envelope: DecentroEnvelope,
  operation: string,
): void {
  if (envelope.status === "SUCCESS") {
    return;
  }

  const details: DecentroFailureDetails = {
    operation,
    status: envelope.status,
    responseCode: envelope.responseCode,
    responseKey: envelope.responseKey,
    message: envelope.message,
    knownResponseKey: isKnownDigilockerResponseKey(envelope.responseKey),
  };

  throw new AppError(
    envelope.message ||
      `${operation} returned non-SUCCESS status (${envelope.status})`,
    {
      statusCode: 502,
      code: "decentro_response_failure",
      details,
    },
  );
}

/** Initiate Session request body (Classic DigiLocker). */
export const initiateSessionRequestSchema = z.object({
  reference_id: z.string().min(1),
  consent: z.boolean(),
  consent_purpose: consentPurposeSchema,
  redirect_url: z.string().url(),
  redirect_to_signup: z.boolean().optional(),
  abstract_access_token: z.boolean().default(true),
});

export type InitiateSessionRequest = z.infer<typeof initiateSessionRequestSchema>;

export const initiateSessionResponseSchema = commonEnvelopeSchema.extend({
  data: z
    .object({
      authorizationUrl: z.string().min(1),
    })
    .passthrough(),
});

export type InitiateSessionResponse = z.infer<typeof initiateSessionResponseSchema>;

/** Access token from DigiLocker code (when abstract_access_token is not used). */
export const accessTokenRequestSchema = z.object({
  reference_id: z.string().min(1),
  consent: z.boolean(),
  consent_purpose: consentPurposeSchema,
  initial_decentro_transaction_id: z.string().min(1),
  digilocker_code: z.string().min(1),
});

export type AccessTokenRequest = z.infer<typeof accessTokenRequestSchema>;

/**
 * Access-token success `data` fields are UNKNOWN in official OpenAPI samples
 * captured for this POC — validate envelope only; do not invent token keys.
 */
export const accessTokenResponseSchema = commonEnvelopeSchema.passthrough();

export type AccessTokenResponse = z.infer<typeof accessTokenResponseSchema>;

export const issuedFilesRequestSchema = z.object({
  initial_decentro_transaction_id: z.string().min(1),
  consent: z.boolean(),
  consent_purpose: consentPurposeSchema,
  reference_id: z.string().min(1),
});

export type IssuedFilesRequest = z.infer<typeof issuedFilesRequestSchema>;

/** Issued file item fields from DigiLocker suite documented example. */
export const issuedFileItemSchema = z
  .object({
    name: z.string().optional(),
    type: z.string().optional(),
    size: z.string().optional(),
    date: z.string().optional(),
    parent: z.string().optional(),
    mime: z.array(z.string()).optional(),
    /** Optional on list items; required before download mapping. */
    uri: z.string().min(1).optional(),
    doctype: z.string().optional(),
    description: z.string().optional(),
    issuerid: z.string().optional(),
    issuer: z.string().optional(),
  })
  .passthrough();

export const issuedFilesResponseSchema = commonEnvelopeSchema.extend({
  data: z.array(issuedFileItemSchema),
});

export type IssuedFilesResponse = z.infer<typeof issuedFilesResponseSchema>;
export type IssuedFileItem = z.infer<typeof issuedFileItemSchema>;

export const downloadFileRequestSchema = z.object({
  initial_decentro_transaction_id: z.string().min(1),
  file_urn: z.string().min(1),
  consent: z.boolean(),
  consent_purpose: consentPurposeSchema,
  reference_id: z.string().min(1),
});

export type DownloadFileRequest = z.infer<typeof downloadFileRequestSchema>;

export const downloadFileResponseSchema = commonEnvelopeSchema.extend({
  data: z
    .object({
      file: z.string().min(1),
    })
    .passthrough(),
});

export type DownloadFileResponse = z.infer<typeof downloadFileResponseSchema>;

export function parseDecentroResponse<Schema extends z.ZodTypeAny>(
  schema: Schema,
  payload: unknown,
  operation: string,
): z.output<Schema> {
  const parsed = schema.safeParse(payload);
  if (!parsed.success) {
    const detail = parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
      .join("; ");
    throw new AppError(`${operation} response failed schema validation`, {
      statusCode: 502,
      code: "decentro_response_validation_failed",
      details: { operation, detail },
    });
  }

  assertDecentroSuccessEnvelope(
    parsed.data as DecentroEnvelope,
    operation,
  );

  return parsed.data;
}

export function parseDecentroRequest<Schema extends z.ZodTypeAny>(
  schema: Schema,
  payload: unknown,
  operation: string,
): z.output<Schema> {
  const parsed = schema.safeParse(payload);
  if (!parsed.success) {
    const detail = parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
      .join("; ");
    throw new AppError(`${operation} request failed schema validation`, {
      statusCode: 400,
      code: "validation_error",
      details: { operation, detail },
    });
  }
  return parsed.data;
}
