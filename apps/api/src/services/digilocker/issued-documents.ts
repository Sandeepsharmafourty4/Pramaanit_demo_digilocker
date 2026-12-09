import { env } from "../../config/env.js";
import type { DecentroClient } from "../decentro/client.js";
import { logger } from "../../logging.js";
import { requireExplicitConsent } from "./consent.js";
import { DECENTRO_DIGILOCKER_ENDPOINTS } from "./endpoints.js";
import { fileUrnFromIssuedUri } from "./filePayload.js";
import { assertDecentroLiveCallsEnabled } from "./liveGate.js";
import {
  issuedFilesRequestSchema,
  issuedFilesResponseSchema,
  parseDecentroRequest,
  parseDecentroResponse,
  type IssuedFileItem,
  type IssuedFilesRequest,
  type IssuedFilesResponse,
} from "./schemas.js";
import {
  shouldEnforceLiveGate,
  type DigilockerServiceOptions,
} from "./serviceOptions.js";
import { touchFlowSessionReference } from "./sessionStore.js";

export type ListIssuedDocumentsInput = {
  initialDecentroTransactionId: string;
  referenceId: string;
  consent: boolean;
  consentPurpose?: string;
};

export type IssuedDocumentView = IssuedFileItem & {
  /** Present only when issued-files item includes a downloadable `uri`. */
  fileUrn?: string;
};

export class IssuedDocumentsService {
  constructor(
    private readonly client: DecentroClient,
    private readonly options: DigilockerServiceOptions = {},
  ) {}

  buildRequest(input: ListIssuedDocumentsInput): IssuedFilesRequest {
    requireExplicitConsent(input.consent);

    return parseDecentroRequest(
      issuedFilesRequestSchema,
      {
        initial_decentro_transaction_id: input.initialDecentroTransactionId,
        consent: true,
        consent_purpose: input.consentPurpose ?? env.DEFAULT_CONSENT_PURPOSE,
        reference_id: input.referenceId,
      },
      "issued_files",
    );
  }

  mapDocuments(items: IssuedFileItem[]): IssuedDocumentView[] {
    return items.map((item) => {
      const uri = typeof item.uri === "string" ? item.uri.trim() : "";
      if (!uri) {
        return { ...item };
      }
      return {
        ...item,
        fileUrn: fileUrnFromIssuedUri(uri),
      };
    });
  }

  async list(input: ListIssuedDocumentsInput): Promise<{
    response: IssuedFilesResponse;
    documents: IssuedDocumentView[];
  }> {
    const body = this.buildRequest(input);

    logger.info(
      {
        operation: "list_issued_documents",
        endpoint: DECENTRO_DIGILOCKER_ENDPOINTS.issuedFiles,
        hasInitialTxnId: Boolean(body.initial_decentro_transaction_id),
        hasReferenceId: Boolean(body.reference_id),
        consent: true,
      },
      "issued_files_request_built",
    );

    if (shouldEnforceLiveGate(this.options)) {
      assertDecentroLiveCallsEnabled("list_issued_documents");
    }

    const raw = await this.client.request<unknown>({
      path: DECENTRO_DIGILOCKER_ENDPOINTS.issuedFiles,
      body,
      operation: "issued_files",
    });

    const parsed = parseDecentroResponse(
      issuedFilesResponseSchema,
      raw,
      "issued_files",
    );

    touchFlowSessionReference(
      body.initial_decentro_transaction_id,
      body.reference_id,
    );

    const documents = this.mapDocuments(parsed.data);

    logger.info(
      {
        operation: "issued_files",
        documentCount: documents.length,
        responseKey: parsed.responseKey,
        responseCode: parsed.responseCode,
      },
      "issued_files_response_validated",
    );

    return { response: parsed, documents };
  }
}
