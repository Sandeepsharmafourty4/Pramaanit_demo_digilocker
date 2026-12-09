import { env } from "../../config/env.js";
import { AppError } from "../../errors.js";

export type DecodedDigilockerFile = {
  buffer: Buffer;
  byteLength: number;
};

export type DecodeDigilockerFileOptions = {
  /** Override env DECENTRO_MAX_DECODED_FILE_BYTES (tests). */
  maxDecodedBytes?: number;
};

/**
 * Safely decode DigiLocker Download File `data.file` Base64 on the server.
 * Never log the Base64 string or buffer contents.
 */
export function decodeDigilockerFileBase64(
  fileBase64: string,
  options: DecodeDigilockerFileOptions = {},
): DecodedDigilockerFile {
  const maxDecodedBytes =
    options.maxDecodedBytes ?? env.DECENTRO_MAX_DECODED_FILE_BYTES;
  const trimmed = fileBase64.trim();
  if (!trimmed) {
    throw new AppError("Download response file payload was empty", {
      statusCode: 502,
      code: "decentro_empty_file_payload",
    });
  }

  // Base64 expands ~4/3; reject oversized encoded strings before allocate.
  const maxEncodedChars = Math.ceil(maxDecodedBytes * (4 / 3)) + 8;
  if (trimmed.length > maxEncodedChars) {
    throw new AppError("Download file Base64 exceeds configured size limit", {
      statusCode: 413,
      code: "decentro_file_too_large",
      details: { maxDecodedBytes },
    });
  }

  let buffer: Buffer;
  try {
    buffer = Buffer.from(trimmed, "base64");
  } catch (error) {
    throw new AppError("Download response file payload was not valid Base64", {
      statusCode: 502,
      code: "decentro_invalid_file_payload",
      cause: error,
    });
  }

  if (buffer.byteLength === 0) {
    throw new AppError("Download response decoded to an empty file", {
      statusCode: 502,
      code: "decentro_empty_file_payload",
    });
  }

  if (buffer.byteLength > maxDecodedBytes) {
    buffer.fill(0);
    throw new AppError("Decoded DigiLocker file exceeds configured size limit", {
      statusCode: 413,
      code: "decentro_file_too_large",
      details: { maxDecodedBytes },
    });
  }

  return {
    buffer,
    byteLength: buffer.byteLength,
  };
}

/**
 * Map issued-files `uri` to Download File `file_urn` (documented equivalence).
 */
export function fileUrnFromIssuedUri(uri: string): string {
  const value = uri.trim();
  if (!value) {
    throw new AppError("Issued document uri is required to build file_urn", {
      statusCode: 400,
      code: "validation_error",
    });
  }
  return value;
}
