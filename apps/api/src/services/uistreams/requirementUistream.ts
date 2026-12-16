import { AppError } from "../../errors.js";

/**
 * Server-side mapping from POC student requirement codes to documented
 * Decentro DigiLocker Atomic UIStream identifiers.
 *
 * Catalogue source (official docs):
 * https://docs.decentro.tech/docs/kyc-and-onboarding-workflows-uistreams-digilocker-uistreams
 *
 * Merchant staging enablement for each stream is separate from documentation —
 * Decentro may return error_invalid_uistream when a stream is not enabled.
 */

export const DECENTRO_UISTREAMS = {
  AADHAAR: "DIGILOCKER_AADHAAR",
  CLASS_X_MARKSHEET: "DIGILOCKER_CLASS_X_MARKSHEET",
  CLASS_XII_MARKSHEET: "DIGILOCKER_CLASS_XII_MARKSHEET",
  DRIVING_LICENSE: "DIGILOCKER_DRIVING_LICENSE",
  PAN_CERTIFICATE: "DIGILOCKER_PAN_CERTIFICATE",
} as const;

export type DecentroUistreamId =
  (typeof DECENTRO_UISTREAMS)[keyof typeof DECENTRO_UISTREAMS];

export type RequirementUistreamInput = {
  requirementId?: string;
  documentTypeCode?: string;
  requirementName?: string;
  /** Explicit Decentro uistream — used only when no requirement context is supplied. */
  uistream?: string;
  /** Env fallback — used only when no requirement context and no explicit uistream. */
  envDefaultUistream?: string;
};

export type RequirementUistreamResolution = {
  uistream: string;
  source:
    | "requirement_mapping"
    | "explicit_uistream"
    | "env_default";
  requirementId?: string;
  documentTypeCode?: string;
  requirementName?: string;
};

function normalizeCode(value: string | undefined): string {
  return (value ?? "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
}

function normalizeText(value: string | undefined): string {
  return (value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ");
}

function hasRequirementContext(input: RequirementUistreamInput): boolean {
  return Boolean(
    input.requirementId?.trim() ||
      input.documentTypeCode?.trim() ||
      input.requirementName?.trim(),
  );
}

function looksLikeAadhaar(name: string, requirementId: string): boolean {
  return (
    name.includes("aadhaar") ||
    name.includes("aadhar") ||
    requirementId === "aadhaar" ||
    requirementId.includes("aadhaar") ||
    requirementId.includes("aadhar")
  );
}

function looksLikePan(name: string, requirementId: string): boolean {
  return (
    name === "pan" ||
    name.includes("pan card") ||
    name.includes("pan certificate") ||
    requirementId === "pan" ||
    requirementId.includes("pan")
  );
}

function looksLikeDrivingLicense(name: string, requirementId: string): boolean {
  return (
    name.includes("driving") ||
    name.includes("driver") ||
    requirementId.includes("driving") ||
    requirementId === "dl" ||
    requirementId.includes("drvlc")
  );
}

/**
 * Map GOVERNMENT_ID (or similar) to a concrete identity UIStream using
 * requirement name/id. Never assume every government ID is Aadhaar.
 */
function mapGovernmentId(
  requirementId: string,
  requirementName: string,
): DecentroUistreamId | null {
  if (looksLikeAadhaar(requirementName, requirementId)) {
    return DECENTRO_UISTREAMS.AADHAAR;
  }
  if (looksLikePan(requirementName, requirementId)) {
    return DECENTRO_UISTREAMS.PAN_CERTIFICATE;
  }
  if (looksLikeDrivingLicense(requirementName, requirementId)) {
    return DECENTRO_UISTREAMS.DRIVING_LICENSE;
  }
  return null;
}

function mapByDocumentTypeCode(
  code: string,
  requirementId: string,
  requirementName: string,
): DecentroUistreamId | null {
  switch (code) {
    case "10TH_MARKSHEET":
      return DECENTRO_UISTREAMS.CLASS_X_MARKSHEET;
    case "12TH_MARKSHEET":
      return DECENTRO_UISTREAMS.CLASS_XII_MARKSHEET;
    case "GOVERNMENT_ID":
      return mapGovernmentId(requirementId, requirementName);
    case "AADHAAR":
    case "AADHAR":
      return DECENTRO_UISTREAMS.AADHAAR;
    case "PAN":
    case "PAN_CERTIFICATE":
      return DECENTRO_UISTREAMS.PAN_CERTIFICATE;
    case "DRIVING_LICENSE":
    case "DRIVING_LICENCE":
    case "DL":
      return DECENTRO_UISTREAMS.DRIVING_LICENSE;
    // Ambiguous academic types — no inventing a Decentro stream.
    case "ACADEMIC_CERTIFICATE":
    case "ACADEMIC_MARKSHEET":
      return null;
    default:
      return null;
  }
}

function unsupportedRequirementError(input: {
  requirementId?: string;
  documentTypeCode?: string;
  requirementName?: string;
}): AppError {
  const code = normalizeCode(input.documentTypeCode) || "(missing)";
  const name = input.requirementName?.trim() || "(missing)";
  const id = input.requirementId?.trim() || "(missing)";
  return new AppError(
    `Unsupported DigiLocker document requirement for UIStreams: type=${code}, name=${name}, id=${id}. ` +
      "This POC only maps known codes to documented Decentro streams " +
      "(e.g. 10TH_MARKSHEET → DIGILOCKER_CLASS_X_MARKSHEET, Aadhaar GOVERNMENT_ID → DIGILOCKER_AADHAAR). " +
      "Generic Academic Certificate has no Decentro UIStream mapping. " +
      "Ask Decentro to enable the required stream if it exists in their catalogue.",
    {
      statusCode: 400,
      code: "unsupported_document_requirement",
      details: {
        requirementId: input.requirementId ?? null,
        documentTypeCode: input.documentTypeCode ?? null,
        requirementName: input.requirementName ?? null,
      },
    },
  );
}

/**
 * Resolve the Decentro `uistream` for initiate.
 *
 * Priority:
 * 1. When any requirement field is present → server mapping only (never silent Aadhaar fallback).
 * 2. Else explicit `uistream` from client.
 * 3. Else env default `DIGILOCKER_UISTREAMS_ID`.
 */
export function resolveRequirementUistream(
  input: RequirementUistreamInput,
): RequirementUistreamResolution {
  if (hasRequirementContext(input)) {
    const requirementId = normalizeText(input.requirementId);
    const requirementName = normalizeText(input.requirementName);
    const documentTypeCode = normalizeCode(input.documentTypeCode);

    let mapped: DecentroUistreamId | null = null;
    if (documentTypeCode) {
      mapped = mapByDocumentTypeCode(
        documentTypeCode,
        requirementId,
        requirementName,
      );
    }
    if (!mapped && (requirementName || requirementId)) {
      // Name/id hints when type code is missing or unknown.
      if (
        requirementName.includes("10th marksheet") ||
        requirementName.includes("class x marksheet") ||
        requirementId === "marksheet-10" ||
        requirementId.includes("10th")
      ) {
        mapped = DECENTRO_UISTREAMS.CLASS_X_MARKSHEET;
      } else if (
        requirementName.includes("12th marksheet") ||
        requirementName.includes("class xii marksheet") ||
        requirementId.includes("12th") ||
        requirementId.includes("marksheet-12")
      ) {
        mapped = DECENTRO_UISTREAMS.CLASS_XII_MARKSHEET;
      } else {
        mapped = mapGovernmentId(requirementId, requirementName);
      }
    }

    if (!mapped) {
      throw unsupportedRequirementError(input);
    }

    return {
      uistream: mapped,
      source: "requirement_mapping",
      requirementId: input.requirementId?.trim(),
      documentTypeCode: input.documentTypeCode?.trim(),
      requirementName: input.requirementName?.trim(),
    };
  }

  const explicit = input.uistream?.trim();
  if (explicit) {
    return {
      uistream: explicit,
      source: "explicit_uistream",
    };
  }

  const envDefault = input.envDefaultUistream?.trim();
  if (envDefault) {
    return {
      uistream: envDefault,
      source: "env_default",
    };
  }

  throw new AppError("Missing required UIStreams field: uistream", {
    statusCode: 400,
    code: "validation_error",
    details: { field: "uistream" },
  });
}
