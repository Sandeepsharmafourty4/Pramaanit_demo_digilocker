import { AppError } from "../../errors.js";
import {
  resolveAccessPath,
  type DigilockerAccessPath,
} from "./accessPath.js";
import {
  requireOwnedFlowSession,
  type DigilockerFlowSession,
} from "./sessionStore.js";

export type DigilockerFlowOperation =
  | "callback"
  | "access_token"
  | "issued_documents"
  | "download";

export type AuthorizeDigilockerFlowInput = {
  operation: DigilockerFlowOperation;
  pocSessionId: string;
  ownershipToken: string;
  initialDecentroTransactionId?: string;
  referenceId?: string;
  now?: Date;
};

/**
 * Central DigiLocker flow authorization (Task 7) + abstract/explicit path rules (Task 4).
 * Assumes POC Bearer auth was already enforced at the HTTP layer.
 */
export function authorizeDigilockerFlow(
  input: AuthorizeDigilockerFlowInput,
): DigilockerFlowSession {
  const needsTxnBinding =
    input.operation === "access_token" ||
    input.operation === "issued_documents" ||
    input.operation === "download";

  if (needsTxnBinding) {
    if (!input.initialDecentroTransactionId || !input.referenceId) {
      throw new AppError(
        "initialDecentroTransactionId and referenceId are required for this operation",
        {
          statusCode: 400,
          code: "validation_error",
        },
      );
    }
  }

  const session = requireOwnedFlowSession({
    pocSessionId: input.pocSessionId,
    ownershipToken: input.ownershipToken,
    initialDecentroTransactionId: input.initialDecentroTransactionId,
    referenceId: input.referenceId,
    now: input.now,
  });

  const accessPath = resolveAccessPath(session);

  switch (input.operation) {
    case "callback":
      return authorizeCallback(session);
    case "access_token":
      return authorizeAccessToken(session, accessPath);
    case "issued_documents":
    case "download":
      return authorizeDocumentAccess(session, accessPath, input.operation);
    default: {
      const _exhaustive: never = input.operation;
      throw new AppError(`Unsupported DigiLocker flow operation: ${_exhaustive}`, {
        statusCode: 500,
        code: "internal_error",
      });
    }
  }
}

function authorizeCallback(session: DigilockerFlowSession): DigilockerFlowSession {
  if (
    session.status === "initiated" ||
    session.status === "callback_received" ||
    session.status === "ready"
  ) {
    return session;
  }
  throw new AppError("DigiLocker flow session is not ready for callback intake", {
    statusCode: 409,
    code: "session_not_ready",
    details: { status: session.status },
  });
}

function authorizeAccessToken(
  session: DigilockerFlowSession,
  accessPath: DigilockerAccessPath,
): DigilockerFlowSession {
  if (accessPath === "abstract") {
    throw new AppError(
      "Access-token exchange is not used when abstract_access_token is true",
      {
        statusCode: 409,
        code: "access_token_not_required",
        details: {
          accessPath,
          abstractPathStagingClaim: "UNKNOWN",
        },
      },
    );
  }

  if (session.status === "initiated") {
    throw new AppError(
      "Complete DigiLocker authorization callback before access-token exchange",
      {
        statusCode: 409,
        code: "session_not_ready",
        details: { status: session.status, accessPath },
      },
    );
  }

  if (session.status === "callback_received") {
    return session;
  }

  if (session.status === "ready" && session.accessTokenExchanged) {
    throw new AppError("Access-token exchange already completed for this flow", {
      statusCode: 409,
      code: "access_token_already_exchanged",
      details: { status: session.status, accessPath },
    });
  }

  throw new AppError("DigiLocker flow session cannot exchange access token", {
    statusCode: 409,
    code: "session_not_ready",
    details: { status: session.status, accessPath },
  });
}

function authorizeDocumentAccess(
  session: DigilockerFlowSession,
  accessPath: DigilockerAccessPath,
  operation: "issued_documents" | "download",
): DigilockerFlowSession {
  if (session.status === "ready") {
    if (accessPath === "explicit_token" && !session.accessTokenExchanged) {
      throw new AppError(
        "Access-token exchange is required before document access on the explicit-token path",
        {
          statusCode: 409,
          code: "access_token_required",
          details: { status: session.status, accessPath, operation },
        },
      );
    }
    return session;
  }

  if (
    accessPath === "explicit_token" &&
    session.status === "callback_received" &&
    !session.accessTokenExchanged
  ) {
    throw new AppError(
      "Access-token exchange is required before issued documents or download",
      {
        statusCode: 409,
        code: "access_token_required",
        details: { status: session.status, accessPath, operation },
      },
    );
  }

  throw new AppError(
    "DigiLocker flow session is not ready for document access",
    {
      statusCode: 409,
      code: "session_not_ready",
      details: { status: session.status, accessPath, operation },
    },
  );
}
