import { env } from "../../config/env.js";
import type { DecentroClient } from "../decentro/client.js";
import { logger } from "../../logging.js";
import { requireExplicitConsent } from "./consent.js";
import { DECENTRO_DIGILOCKER_ENDPOINTS } from "./endpoints.js";
import { assertDecentroLiveCallsEnabled } from "./liveGate.js";
import {
  accessTokenRequestSchema,
  accessTokenResponseSchema,
  parseDecentroRequest,
  parseDecentroResponse,
  type AccessTokenRequest,
  type AccessTokenResponse,
} from "./schemas.js";
import {
  shouldEnforceLiveGate,
  type DigilockerServiceOptions,
} from "./serviceOptions.js";
import { touchFlowSessionReference } from "./sessionStore.js";

export type ExchangeAccessTokenInput = {
  referenceId: string;
  initialDecentroTransactionId: string;
  /** Must be supplied explicitly — callback query key names are UNKNOWN. */
  digilockerCode: string;
  consent: boolean;
  consentPurpose?: string;
};

export class AccessTokenService {
  constructor(
    private readonly client: DecentroClient,
    private readonly options: DigilockerServiceOptions = {},
  ) {}

  buildRequest(input: ExchangeAccessTokenInput): AccessTokenRequest {
    requireExplicitConsent(input.consent);

    return parseDecentroRequest(
      accessTokenRequestSchema,
      {
        reference_id: input.referenceId,
        consent: true,
        consent_purpose: input.consentPurpose ?? env.DEFAULT_CONSENT_PURPOSE,
        initial_decentro_transaction_id: input.initialDecentroTransactionId,
        digilocker_code: input.digilockerCode,
      },
      "access_token",
    );
  }

  async exchange(input: ExchangeAccessTokenInput): Promise<AccessTokenResponse> {
    const body = this.buildRequest(input);

    logger.info(
      {
        operation: "access_token",
        endpoint: DECENTRO_DIGILOCKER_ENDPOINTS.accessTokenFromCode,
        hasInitialTxnId: Boolean(body.initial_decentro_transaction_id),
        hasReferenceId: Boolean(body.reference_id),
        hasDigilockerCode: Boolean(body.digilocker_code),
      },
      "access_token_request_built",
    );

    if (shouldEnforceLiveGate(this.options)) {
      assertDecentroLiveCallsEnabled("access_token");
    }

    const raw = await this.client.request<unknown>({
      path: DECENTRO_DIGILOCKER_ENDPOINTS.accessTokenFromCode,
      body,
      operation: "access_token",
    });

    const parsed = parseDecentroResponse(
      accessTokenResponseSchema,
      raw,
      "access_token",
    );

    touchFlowSessionReference(
      body.initial_decentro_transaction_id,
      body.reference_id,
    );

    logger.info(
      {
        operation: "access_token",
        responseKey: parsed.responseKey,
        responseCode: parsed.responseCode,
        hasDataObject:
          typeof (parsed as { data?: unknown }).data === "object" &&
          (parsed as { data?: unknown }).data !== null,
      },
      "access_token_response_validated_envelope_only",
    );

    return parsed;
  }
}
