import { randomUUID } from "node:crypto";
import { env } from "../../config/env.js";
import { AppError } from "../../errors.js";
import { logger } from "../../logging.js";
import type { DecentroClient } from "../decentro/client.js";
import { requireExplicitConsent } from "../digilocker/consent.js";
import { assertDecentroLiveCallsEnabled } from "../digilocker/liveGate.js";
import { alignUistreamsCallbackUrl } from "./callbackPath.js";
import { DECENTRO_UISTREAMS_ENDPOINTS } from "./endpoints.js";
import { assertUistreamsEnabled } from "./featureFlag.js";
import {
  parseUistreamsInitiateResponse,
  parseUistreamsRequest,
  uistreamsInitiateRequestSchema,
  type UistreamsInitiateRequest,
  type UistreamsInitiateResponse,
} from "./schemas.js";
import {
  shouldEnforceLiveGate,
  shouldEnforceUistreamsFlag,
  type UistreamsServiceOptions,
} from "./serviceOptions.js";
import {
  resolveRequirementUistream,
  type RequirementUistreamResolution,
} from "./requirementUistream.js";
import {
  saveUistreamsFlowSession,
  toPublicUistreamsSession,
  type UistreamsFlowSession,
} from "./sessionStore.js";

export type UistreamsInitiateInput = {
  /** Must be true — explicit user consent required. */
  consent: boolean;
  /** Optional override; server generates a UUID when omitted. */
  referenceId?: string;
  purpose?: string;
  callbackUrl?: string;
  redirectUrl?: string;
  /**
   * Explicit Decentro uistream. Ignored when requirement fields are present —
   * the server maps the requirement instead of falling back to DIGILOCKER_AADHAAR.
   */
  uistream?: string;
  /** Student journey requirement id (e.g. marksheet-10, aadhaar). */
  requirementId?: string;
  /** Opaque requirement type code (e.g. 10TH_MARKSHEET, GOVERNMENT_ID). */
  documentTypeCode?: string;
  /** Human-readable requirement name from the student UI. */
  requirementName?: string;
  additionalData?: unknown;
  skipSurvey?: boolean;
  disableMultipleTabs?: boolean;
  language?: string;
  forceAadhaar?: boolean;
  forceMobile?: boolean;
  clearCookies?: boolean;
  enableNameMatch?: boolean;
  nameMatchCutoff?: number;
};

export type UistreamsInitiateResult = UistreamsInitiateResponse & {
  flowSession: UistreamsFlowSession;
  pocSessionId: string;
  ownershipToken: string;
  flowExpiresAt: string;
  /** Normalized response_key for clients (snake or camel from upstream). */
  responseKeyNormalized?: string;
  uistreamResolution: RequirementUistreamResolution;
};

function resolveRequiredUrl(
  override: string | undefined,
  fromEnv: string | undefined,
  field: string,
): string {
  const value = override?.trim() || fromEnv?.trim();
  if (!value) {
    const hint =
      field === "callback_url"
        ? " (set DIGILOCKER_UISTREAMS_CALLBACK_URL to a public HTTPS origin)"
        : "";
    throw new AppError(`Missing required UIStreams field: ${field}${hint}`, {
      statusCode: 400,
      code: "validation_error",
      details: { field },
    });
  }
  return value;
}

function resolveRequiredString(
  override: string | undefined,
  fromEnv: string | undefined,
  field: string,
): string {
  const value = override?.trim() || fromEnv?.trim();
  if (!value) {
    throw new AppError(`Missing required UIStreams field: ${field}`, {
      statusCode: 400,
      code: "validation_error",
      details: { field },
    });
  }
  return value;
}

/** Host/path metadata only — never log query, credentials, or ingress token. */
function safeUrlParts(raw: string): {
  protocol: string;
  host: string;
  pathnameTemplate: string;
  isHttps: boolean;
  isLocalhost: boolean;
} | { parseError: true } {
  try {
    const url = new URL(raw);
    const pathnameTemplate = url.pathname.startsWith(
      "/api/digilocker/uistreams/callback/",
    )
      ? "/api/digilocker/uistreams/callback/<ingress-token>"
      : url.pathname;
    return {
      protocol: url.protocol,
      host: url.host,
      pathnameTemplate,
      isHttps: url.protocol === "https:",
      isLocalhost: /^(localhost|127\.0\.0\.1)(:|$)/i.test(url.host),
    };
  } catch {
    return { parseError: true };
  }
}

export class UistreamsInitiateService {
  constructor(
    private readonly client: DecentroClient,
    private readonly options: UistreamsServiceOptions = {},
  ) {}

  buildRequest(input: UistreamsInitiateInput): {
    body: UistreamsInitiateRequest;
    resolution: RequirementUistreamResolution;
  } {
    requireExplicitConsent(input.consent);

    const referenceId =
      input.referenceId?.trim() || randomUUID();
    const purpose = resolveRequiredString(
      input.purpose,
      env.DIGILOCKER_UISTREAMS_PURPOSE || env.DEFAULT_CONSENT_PURPOSE,
      "purpose",
    );
    // HTTP routes never pass body callbackUrl/redirectUrl — env is authoritative.
    // Service-level overrides remain for unit tests / internal callers only.
    // Precedence: explicit input override → env (UIStreams-specific → DIGILOCKER_REDIRECT_URL).
    const callbackUrl = alignUistreamsCallbackUrl(
      resolveRequiredUrl(
        input.callbackUrl,
        env.DIGILOCKER_UISTREAMS_CALLBACK_URL,
        "callback_url",
      ),
    );
    const redirectUrl = resolveRequiredUrl(
      input.redirectUrl,
      env.DIGILOCKER_UISTREAMS_REDIRECT_URL || env.DIGILOCKER_REDIRECT_URL,
      "redirect_url",
    );
    const resolution = resolveRequirementUistream({
      requirementId: input.requirementId,
      documentTypeCode: input.documentTypeCode,
      requirementName: input.requirementName,
      uistream: input.uistream,
      envDefaultUistream: env.DIGILOCKER_UISTREAMS_ID,
    });

    const raw: Record<string, unknown> = {
      reference_id: referenceId,
      consent: true,
      purpose,
      callback_url: callbackUrl,
      redirect_url: redirectUrl,
      uistream: resolution.uistream,
      /** Official default is true when omitted. */
      skip_survey: input.skipSurvey ?? true,
    };

    if (input.additionalData !== undefined) {
      raw.additional_data = input.additionalData;
    }
    if (input.disableMultipleTabs !== undefined) {
      raw.disable_multiple_tabs = input.disableMultipleTabs;
    }
    if (input.language !== undefined) {
      raw.language = input.language;
    }
    if (input.forceAadhaar !== undefined) {
      raw.force_aadhaar = input.forceAadhaar;
    }
    if (input.forceMobile !== undefined) {
      raw.force_mobile = input.forceMobile;
    }
    if (input.clearCookies !== undefined) {
      raw.clear_cookies = input.clearCookies;
    }
    if (input.enableNameMatch !== undefined) {
      raw.enable_name_match = input.enableNameMatch;
    }
    if (input.nameMatchCutoff !== undefined) {
      raw.name_match_cutoff = input.nameMatchCutoff;
    }

    const body = parseUistreamsRequest(
      uistreamsInitiateRequestSchema,
      raw,
      "uistreams_initiate",
    );
    return { body, resolution };
  }

  async initiate(
    input: UistreamsInitiateInput,
  ): Promise<UistreamsInitiateResult> {
    if (shouldEnforceUistreamsFlag(this.options)) {
      assertUistreamsEnabled("uistreams_initiate");
    }

    const { body, resolution } = this.buildRequest(input);

    const callbackParts = safeUrlParts(body.callback_url);
    const relayOrigin = env.DIGILOCKER_UISTREAMS_CALLBACK_RELAY_ORIGIN?.trim();
    let relayHost: string | null = null;
    if (relayOrigin) {
      try {
        relayHost = new URL(relayOrigin).host;
      } catch {
        relayHost = null;
      }
    }
    const callbackHost =
      "host" in callbackParts ? callbackParts.host : null;
    const sessionWebhookMismatch =
      Boolean(callbackHost) &&
      !/^(localhost|127\.0\.0\.1)(:|$)/i.test(callbackHost || "") &&
      Boolean(relayHost) &&
      callbackHost === relayHost;

    logger.info(
      {
        operation: "uistreams_initiate",
        endpoint: DECENTRO_UISTREAMS_ENDPOINTS.initiate,
        hasReferenceId: Boolean(body.reference_id),
        referenceIdLength: body.reference_id.length,
        purposeLength: body.purpose.length,
        purposeExceeds20: body.purpose.length > 20,
        uistream: body.uistream,
        uistreamSource: resolution.source,
        hasRequirementContext: resolution.source === "requirement_mapping",
        consent: body.consent === true,
        skipSurvey: body.skip_survey ?? null,
        callback: callbackParts,
        redirect: safeUrlParts(body.redirect_url),
        /** True when webhook host is remote and local relay pull is configured. */
        remoteWebhookWithLocalRelay: sessionWebhookMismatch,
        relayHost,
        optionalKeysPresent: {
          additional_data: body.additional_data !== undefined,
          disable_multiple_tabs: body.disable_multiple_tabs !== undefined,
          language: body.language !== undefined,
          force_aadhaar: body.force_aadhaar !== undefined,
          force_mobile: body.force_mobile !== undefined,
          clear_cookies: body.clear_cookies !== undefined,
          enable_name_match: body.enable_name_match !== undefined,
          name_match_cutoff: body.name_match_cutoff !== undefined,
        },
      },
      "uistreams_initiate_request_built",
    );

    if (
      callbackHost &&
      !/^(localhost|127\.0\.0\.1)(:|$)/i.test(callbackHost) &&
      !relayOrigin
    ) {
      logger.warn(
        {
          operation: "uistreams_initiate",
          callbackHost,
          note: "callback_url is a remote host but DIGILOCKER_UISTREAMS_CALLBACK_RELAY_ORIGIN is unset — Decentro webhook will not update this process's in-memory session",
        },
        "uistreams_callback_session_host_mismatch",
      );
    }

    if (shouldEnforceLiveGate(this.options)) {
      assertDecentroLiveCallsEnabled("uistreams_initiate");
    }

    const raw = await this.client.request<unknown>({
      path: DECENTRO_UISTREAMS_ENDPOINTS.initiate,
      body,
      operation: "uistreams_initiate",
    });

    const parsed = parseUistreamsInitiateResponse(raw, "uistreams_initiate");

    const flowSession = saveUistreamsFlowSession({
      decentroTxnId: parsed.decentroTxnId,
      referenceId: body.reference_id,
      uistream: body.uistream,
      url: parsed.data.url,
      requirementId: resolution.requirementId,
      documentTypeCode: resolution.documentTypeCode,
      requirementName: resolution.requirementName,
      uistreamSource: resolution.source,
    });

    logger.info(
      {
        operation: "uistreams_initiate",
        pocSessionId: flowSession.pocSessionId,
        flowStatus: flowSession.status,
        expiresAt: flowSession.expiresAt,
        uistream: flowSession.uistream,
        uistreamSource: flowSession.uistreamSource,
        publicFlow: toPublicUistreamsSession(flowSession),
      },
      "uistreams_initiate_flow_stored",
    );

    return {
      ...parsed,
      flowSession,
      pocSessionId: flowSession.pocSessionId,
      ownershipToken: flowSession.ownershipToken,
      flowExpiresAt: flowSession.expiresAt,
      responseKeyNormalized: parsed.response_key ?? parsed.responseKey,
      uistreamResolution: resolution,
    };
  }
}
