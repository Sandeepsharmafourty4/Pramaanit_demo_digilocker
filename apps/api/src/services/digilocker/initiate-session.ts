import { env } from "../../config/env.js";
import type { DecentroClient } from "../decentro/client.js";
import { logger } from "../../logging.js";
import { requireExplicitConsent } from "./consent.js";
import { DECENTRO_DIGILOCKER_ENDPOINTS } from "./endpoints.js";
import { assertDecentroLiveCallsEnabled } from "./liveGate.js";
import {
  initiateSessionRequestSchema,
  initiateSessionResponseSchema,
  parseDecentroRequest,
  parseDecentroResponse,
  type InitiateSessionRequest,
  type InitiateSessionResponse,
} from "./schemas.js";
import {
  shouldEnforceLiveGate,
  type DigilockerServiceOptions,
} from "./serviceOptions.js";
import {
  saveFlowSession,
  toPublicSession,
  type DigilockerFlowSession,
} from "./sessionStore.js";

export type InitiateSessionInput = {
  referenceId: string;
  /** Must be true — explicit user consent required. */
  consent: boolean;
  redirectUrl?: string;
  consentPurpose?: string;
  redirectToSignup?: boolean;
  /** Defaults to true per Decentro docs when omitted. */
  abstractAccessToken?: boolean;
};

export type InitiateSessionResult = InitiateSessionResponse & {
  flowSession: DigilockerFlowSession;
  pocSessionId: string;
  ownershipToken: string;
  flowExpiresAt: string;
};

export class InitiateSessionService {
  constructor(
    private readonly client: DecentroClient,
    private readonly options: DigilockerServiceOptions = {},
  ) {}

  buildRequest(input: InitiateSessionInput): InitiateSessionRequest {
    requireExplicitConsent(input.consent);

    const body: Record<string, unknown> = {
      reference_id: input.referenceId,
      consent: true,
      consent_purpose: input.consentPurpose ?? env.DEFAULT_CONSENT_PURPOSE,
      redirect_url: input.redirectUrl ?? env.DIGILOCKER_REDIRECT_URL,
      abstract_access_token: input.abstractAccessToken ?? true,
    };

    if (input.redirectToSignup !== undefined) {
      body.redirect_to_signup = input.redirectToSignup;
    }

    return parseDecentroRequest(
      initiateSessionRequestSchema,
      body,
      "initiate_session",
    );
  }

  async initiate(input: InitiateSessionInput): Promise<InitiateSessionResult> {
    const body = this.buildRequest(input);

    logger.info(
      {
        operation: "initiate_session",
        endpoint: DECENTRO_DIGILOCKER_ENDPOINTS.initiateSession,
        redirectConfigured: Boolean(body.redirect_url),
        abstractAccessToken: body.abstract_access_token,
        hasReferenceId: Boolean(body.reference_id),
        consent: true,
      },
      "initiate_session_request_built",
    );

    if (shouldEnforceLiveGate(this.options)) {
      assertDecentroLiveCallsEnabled("initiate_session");
    }

    const raw = await this.client.request<unknown>({
      path: DECENTRO_DIGILOCKER_ENDPOINTS.initiateSession,
      body,
      operation: "initiate_session",
    });

    const parsed = parseDecentroResponse(
      initiateSessionResponseSchema,
      raw,
      "initiate_session",
    );

    const flowSession = saveFlowSession({
      initialDecentroTransactionId: parsed.decentroTxnId,
      initiateReferenceId: body.reference_id,
      authorizationUrl: parsed.data.authorizationUrl,
      abstractAccessToken: body.abstract_access_token ?? true,
    });

    logger.info(
      {
        operation: "initiate_session",
        pocSessionId: flowSession.pocSessionId,
        flowStatus: flowSession.status,
        expiresAt: flowSession.expiresAt,
        publicFlow: toPublicSession(flowSession),
      },
      "initiate_session_flow_stored",
    );

    return {
      ...parsed,
      flowSession,
      pocSessionId: flowSession.pocSessionId,
      ownershipToken: flowSession.ownershipToken,
      flowExpiresAt: flowSession.expiresAt,
    };
  }
}
