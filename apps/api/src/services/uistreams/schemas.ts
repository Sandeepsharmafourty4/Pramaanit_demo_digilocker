import { z } from "zod";
import { AppError } from "../../errors.js";

/**
 * Atomic UIStreams schemas from official Decentro DigiLocker UIStreams docs.
 * Initiate: Atomic API reference (purpose >20 chars).
 * Callback: DigiLocker UIStreams guide (`initialDecentroTxnId`, `responseKey`, `data`).
 */

/** Official: purpose mandatory and >20 characters. */
export const uistreamsPurposeSchema = z
  .string()
  .min(21, "purpose must be greater than 20 characters");

export const uistreamsInitiateRequestSchema = z
  .object({
    reference_id: z.string().min(1),
    consent: z.literal(true),
    purpose: uistreamsPurposeSchema,
    callback_url: z.string().url(),
    redirect_url: z.string().url(),
    uistream: z.string().min(1),
    additional_data: z.unknown().optional(),
    skip_survey: z.boolean().optional(),
    disable_multiple_tabs: z.boolean().optional(),
    language: z.string().min(1).optional(),
    force_aadhaar: z.boolean().optional(),
    force_mobile: z.boolean().optional(),
    clear_cookies: z.boolean().optional(),
    /** Documented for DIGILOCKER_AADHAAR_PAN name-match flow. */
    enable_name_match: z.boolean().optional(),
    name_match_cutoff: z.number().optional(),
  })
  .strict();

export type UistreamsInitiateRequest = z.infer<
  typeof uistreamsInitiateRequestSchema
>;

const uistreamsEnvelopeSchema = z
  .object({
    decentroTxnId: z.string().min(1),
    status: z.string().min(1),
    responseCode: z.string().min(1),
    message: z.string().optional(),
    response_key: z.string().optional(),
    responseKey: z.string().optional(),
  })
  .passthrough();

export const uistreamsInitiateResponseSchema = uistreamsEnvelopeSchema.extend({
  data: z
    .object({
      url: z.string().min(1),
    })
    .passthrough(),
});

export type UistreamsInitiateResponse = z.infer<
  typeof uistreamsInitiateResponseSchema
>;

/** Vendor callback high-level envelope (DigiLocker UIStreams guide examples). */
export const uistreamsVendorCallbackSchema = z
  .object({
    initialDecentroTxnId: z.string().min(1),
    status: z.string().min(1),
    message: z.string().optional(),
    responseKey: z.string().min(1),
    data: z.unknown().optional().nullable(),
  })
  .passthrough();

export type UistreamsVendorCallback = z.infer<
  typeof uistreamsVendorCallbackSchema
>;

export function parseUistreamsRequest<Schema extends z.ZodTypeAny>(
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

export function parseUistreamsVendorCallback(
  payload: unknown,
  operation: string,
): UistreamsVendorCallback {
  return parseUistreamsRequest(
    uistreamsVendorCallbackSchema,
    payload,
    operation,
  );
}

export function parseUistreamsInitiateResponse(
  payload: unknown,
  operation: string,
): UistreamsInitiateResponse {
  const envelope = uistreamsEnvelopeSchema
    .extend({
      data: z.unknown().optional(),
    })
    .safeParse(payload);

  if (!envelope.success) {
    const detail = envelope.error.issues
      .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
      .join("; ");
    throw new AppError(`${operation} response failed schema validation`, {
      statusCode: 502,
      code: "decentro_response_validation_failed",
      details: { operation, detail },
    });
  }

  if (envelope.data.status !== "SUCCESS") {
    throw new AppError(
      envelope.data.message ||
        `${operation} returned non-SUCCESS status (${envelope.data.status})`,
      {
        statusCode: 502,
        code: "decentro_response_failure",
        details: {
          operation,
          status: envelope.data.status,
          responseCode: envelope.data.responseCode,
          response_key: envelope.data.response_key,
          responseKey: envelope.data.responseKey,
        },
      },
    );
  }

  const parsed = uistreamsInitiateResponseSchema.safeParse(payload);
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

  return parsed.data;
}
