import { env } from "../../config/env.js";
import { AppError } from "../../errors.js";
import { logger } from "../../logging.js";
import {
  nextStepForAccessPath,
  resolveAccessPath,
} from "./accessPath.js";
import { authorizeDigilockerFlow } from "./authorizeFlow.js";
import {
  extractDigilockerCodeFromCallbackQuery,
  getConfiguredCallbackCodeQueryParam,
} from "./callbackMapping.js";
import {
  markCallbackReceived,
  stashSealedDigilockerCode,
  toPublicSession,
  type DigilockerFlowSessionPublic,
} from "./sessionStore.js";

/**
 * Secure DigiLocker redirect callback intake.
 *
 * Does NOT invent query parameter names. Extraction of digilocker_code happens
 * only when DIGILOCKER_CALLBACK_CODE_QUERY_PARAM is explicitly configured (Task 5a).
 * Extracted values are sealed server-side and never returned or logged.
 *
 * Requires an existing owned POC flow session (from initiate) so callback
 * cannot be processed as an anonymous orphan request.
 */
export type AuthCallbackInput = {
  rawQuery: Record<string, unknown>;
  pocSessionId: string;
  ownershipToken: string;
};

export type AuthCallbackIntakeResult = {
  status: "received";
  queryKeyCount: number;
  queryKeys: string[];
  digilockerCodeExtracted: boolean;
  callbackCodeMappingConfigured: boolean;
  accessTokenExchanged: boolean;
  liveDecentroCallsEnabled: boolean;
  flow: DigilockerFlowSessionPublic;
  nextStep: string;
  note: string;
};

const RESERVED_OWNERSHIP_QUERY_KEYS = new Set([
  "pocSessionId",
  "ownershipToken",
  "poc_session_id",
  "ownership_token",
]);

export class AuthCallbackService {
  handle(input: AuthCallbackInput): AuthCallbackIntakeResult {
    authorizeDigilockerFlow({
      operation: "callback",
      pocSessionId: input.pocSessionId,
      ownershipToken: input.ownershipToken,
    });

    const digilockerQuery: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(input.rawQuery)) {
      if (RESERVED_OWNERSHIP_QUERY_KEYS.has(key)) {
        continue;
      }
      digilockerQuery[key] = value;
    }

    const queryKeys = Object.keys(digilockerQuery).sort();

    logger.info(
      {
        operation: "auth_callback",
        queryKeyCount: queryKeys.length,
        queryKeys,
        pocSessionId: input.pocSessionId,
        callbackCodeMappingConfigured: getConfiguredCallbackCodeQueryParam() !== null,
      },
      "auth_callback_received",
    );

    if (queryKeys.length === 0) {
      throw new AppError(
        "Authorization callback received without DigiLocker query parameters",
        {
          statusCode: 400,
          code: "missing_callback_params",
        },
      );
    }

    // Intentionally do not log query values (may contain DigiLocker codes).
    const extraction = extractDigilockerCodeFromCallbackQuery(digilockerQuery);
    if (extraction.extracted && extraction.digilockerCode) {
      stashSealedDigilockerCode(input.pocSessionId, extraction.digilockerCode);
    }

    const updated = markCallbackReceived(input.pocSessionId);
    const accessPath = resolveAccessPath(updated);
    const mappingConfigured = extraction.configuredParam !== null;

    let note: string;
    if (!mappingConfigured) {
      note =
        "Secure intake only. Callback query parameter mapping is unset; no DigiLocker code extraction performed. Session ownership verified; values never returned.";
    } else if (extraction.extracted) {
      note =
        "Secure intake with configured callback mapping. digilocker_code sealed server-side for access-token exchange; value never returned or logged.";
    } else {
      note =
        "Secure intake with configured callback mapping, but the configured query key was absent or empty. digilockerCodeExtracted remains false; values never returned.";
    }

    return {
      status: "received",
      queryKeyCount: queryKeys.length,
      queryKeys,
      digilockerCodeExtracted: extraction.extracted,
      callbackCodeMappingConfigured: mappingConfigured,
      accessTokenExchanged: updated.accessTokenExchanged,
      liveDecentroCallsEnabled: env.DECENTRO_LIVE_CALLS_ENABLED,
      flow: toPublicSession(updated),
      nextStep: nextStepForAccessPath(accessPath),
      note,
    };
  }
}
