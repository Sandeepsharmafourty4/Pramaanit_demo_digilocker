import { env } from "../../config/env.js";
import type { DecentroClient } from "../decentro/client.js";
import { logger } from "../../logging.js";
import { requireExplicitConsent } from "./consent.js";
import { DECENTRO_DIGILOCKER_ENDPOINTS } from "./endpoints.js";
import {
  decodeDigilockerFileBase64,
  fileUrnFromIssuedUri,
  type DecodedDigilockerFile,
} from "./filePayload.js";
import { assertDecentroLiveCallsEnabled } from "./liveGate.js";
import {
  downloadFileRequestSchema,
  downloadFileResponseSchema,
  parseDecentroRequest,
  parseDecentroResponse,
  type DownloadFileRequest,
  type DownloadFileResponse,
} from "./schemas.js";
import {
  shouldEnforceLiveGate,
  type DigilockerServiceOptions,
} from "./serviceOptions.js";
import { touchFlowSessionReference } from "./sessionStore.js";

export type DownloadDocumentInput = {
  initialDecentroTransactionId: string;
  /** Download File file_urn, or issued-files uri (mapped equivalently). */
  fileUrn: string;
  referenceId: string;
  consent: boolean;
  consentPurpose?: string;
};

export type DownloadDocumentResult = {
  response: DownloadFileResponse;
  file: DecodedDigilockerFile;
  fileUrn: string;
};

export class DownloadDocumentService {
  constructor(
    private readonly client: DecentroClient,
    private readonly options: DigilockerServiceOptions = {},
  ) {}

  buildRequest(input: DownloadDocumentInput): DownloadFileRequest {
    requireExplicitConsent(input.consent);

    return parseDecentroRequest(
      downloadFileRequestSchema,
      {
        initial_decentro_transaction_id: input.initialDecentroTransactionId,
        file_urn: fileUrnFromIssuedUri(input.fileUrn),
        consent: true,
        consent_purpose: input.consentPurpose ?? env.DEFAULT_CONSENT_PURPOSE,
        reference_id: input.referenceId,
      },
      "download_file",
    );
  }

  async download(input: DownloadDocumentInput): Promise<DownloadDocumentResult> {
    const body = this.buildRequest(input);

    logger.info(
      {
        operation: "download_document",
        endpoint: DECENTRO_DIGILOCKER_ENDPOINTS.downloadFile,
        hasInitialTxnId: Boolean(body.initial_decentro_transaction_id),
        hasFileUrn: Boolean(body.file_urn),
        hasReferenceId: Boolean(body.reference_id),
        consent: true,
      },
      "download_file_request_built",
    );

    if (shouldEnforceLiveGate(this.options)) {
      assertDecentroLiveCallsEnabled("download_document");
    }

    const raw = await this.client.request<unknown>({
      path: DECENTRO_DIGILOCKER_ENDPOINTS.downloadFile,
      body,
      operation: "download_file",
    });

    const parsed = parseDecentroResponse(
      downloadFileResponseSchema,
      raw,
      "download_file",
    );

    const fileBase64 = parsed.data.file;
    const file = decodeDigilockerFileBase64(fileBase64);

    // Drop Base64 from held response so callers cannot re-read document bytes.
    parsed.data.file = "";
    if (raw && typeof raw === "object" && raw !== null && "data" in raw) {
      const rawData = (raw as { data?: { file?: unknown } }).data;
      if (rawData && typeof rawData === "object") {
        rawData.file = undefined;
      }
    }

    touchFlowSessionReference(
      body.initial_decentro_transaction_id,
      body.reference_id,
    );

    logger.info(
      {
        operation: "download_file",
        byteLength: file.byteLength,
        responseKey: parsed.responseKey,
        responseCode: parsed.responseCode,
      },
      "download_file_decoded",
    );

    return {
      response: parsed,
      file,
      fileUrn: body.file_urn,
    };
  }
}
