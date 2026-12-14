"use client";

import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import {
  downloadDigilockerDocument,
  downloadUistreamsDocument,
  saveBlobToDisk,
  exchangeDigilockerAccessToken,
  fetchDigilockerCallbackIntake,
  fetchDigilockerHealth,
  fetchDigilockerIssuedDocuments,
  fetchMockDownload,
  fetchMockIssuedDocuments,
  fetchMockSession,
  fetchUistreamsStatus,
  initiateDigilockerSession,
  initiateUistreamsSession,
} from "@/lib/api-client";
import {
  normalizeDigilockerDocuments,
  normalizeMockDocuments,
  normalizeUistreamsDocuments,
} from "@/lib/documents";
import type {
  ApiError,
  ApiMode,
  FlowState,
  ScreenName,
  UiDocument,
} from "@/lib/types";
import { isUistreamsCallbackReturn } from "@/lib/uistreamsCallbackMode";

const MODE_STORAGE_KEY = "digilocker_poc_api_mode";
const FLOW_STORAGE_KEY = "digilocker_poc_flow";
const UISTREAMS_POLL_INTERVAL_MS = 2500;
const UISTREAMS_POLL_MAX_MS = 120_000;

const initialState: FlowState = {
  screen: "welcome",
  apiMode: "uistreams",
  sessionId: null,
  referenceId: null,
  initialDecentroTransactionId: null,
  pocSessionId: null,
  ownershipToken: null,
  authorizationUrl: null,
  consentGranted: false,
  consentPurpose: "for document retrieval poc only",
  documents: [],
  selectedId: null,
  callbackKeys: [],
  callbackNote:
    "Secure intake only. Query keys are listed; values are not shown.",
  accessPath: null,
  digilockerCodeExtracted: false,
  callbackCodeMappingConfigured: false,
  accessTokenExchanged: false,
  abstractAccessToken: true,
  liveApiCallsEnabled: false,
  integrationClaim: "not_integrated",
  errorMessage: "",
  errorCode: "",
  errorReturnScreen: "welcome",
  downloadProgress: 0,
  downloadLabel: "Fetching file payload for the selected document…",
  successMessage:
    "Document package prepared. Live DigiLocker staging success is not claimed.",
  successMetaHtml: "",
  gatedMessage:
    "DigiLocker routes are wired, but Decentro live calls are disabled.",
  loading: false,
};

type DigiLockerAppProps = {
  initialPath?: string;
  initialSearch?: string;
};

function isMockMode(mode: ApiMode): boolean {
  return mode === "mock";
}

function isUistreamsMode(mode: ApiMode): boolean {
  return mode === "uistreams";
}

function isClassicDigilockerMode(mode: ApiMode): boolean {
  return mode === "digilocker";
}

function isUistreamsTerminalStatus(status: string): boolean {
  return (
    status === "documents_ready" ||
    status === "documents_partial" ||
    status === "failed" ||
    status === "timed_out" ||
    status === "terminated" ||
    status === "expired"
  );
}

function selectedDocument(
  documents: UiDocument[],
  selectedId: string | null,
): UiDocument | null {
  return documents.find((doc) => doc.id === selectedId) || null;
}

export function DigiLockerApp({
  initialPath = "/",
  initialSearch = "",
}: DigiLockerAppProps) {
  const [state, setState] = useState<FlowState>(initialState);
  const downloadTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const uistreamsPollTimer = useRef<ReturnType<typeof setInterval> | null>(
    null,
  );
  const uistreamsPollStartedAt = useRef(0);
  const booted = useRef(false);

  function stopUistreamsStatusPoll() {
    if (uistreamsPollTimer.current) {
      clearInterval(uistreamsPollTimer.current);
      uistreamsPollTimer.current = null;
    }
  }

  function showScreen(screen: ScreenName) {
    setState((prev) => ({ ...prev, screen }));
  }

  function persistMode(apiMode: ApiMode) {
    sessionStorage.setItem(MODE_STORAGE_KEY, apiMode);
  }

  function persistFlow(next: Partial<FlowState> & Pick<FlowState, "apiMode">) {
    sessionStorage.setItem(
      FLOW_STORAGE_KEY,
      JSON.stringify({
        apiMode: next.apiMode,
        referenceId: next.referenceId ?? null,
        initialDecentroTransactionId:
          next.initialDecentroTransactionId ?? null,
        pocSessionId: next.pocSessionId ?? null,
        ownershipToken: next.ownershipToken ?? null,
        consentGranted: Boolean(next.consentGranted),
        consentPurpose: next.consentPurpose,
      }),
    );
  }

  function showError(
    message: string,
    returnScreen: ScreenName = "welcome",
    code = "",
  ) {
    setState((prev) => ({
      ...prev,
      screen: "error",
      errorMessage: message,
      errorCode: code,
      errorReturnScreen: returnScreen,
    }));
  }

  function showGated(message?: string) {
    setState((prev) => ({
      ...prev,
      screen: "gated",
      gatedMessage:
        message ||
        "DigiLocker routes are wired, but Decentro live calls are disabled (DECENTRO_LIVE_CALLS_ENABLED=false). This is expected until staging succeeds.",
    }));
  }

  function handleApiError(error: unknown, returnScreen: ScreenName) {
    const apiError = error as ApiError;
    const code = apiError?.code || "";
    if (code === "decentro_live_calls_disabled" || apiError?.status === 501) {
      showGated(apiError.message);
      return;
    }
    showError(apiError?.message || "Request failed.", returnScreen, code);
  }

  async function refreshDigilockerHealth() {
    try {
      const health = await fetchDigilockerHealth();
      setState((prev) => ({
        ...prev,
        liveApiCallsEnabled: Boolean(health.data?.liveApiCallsEnabled),
        integrationClaim: health.data?.integrationClaim || "not_integrated",
      }));
    } catch {
      setState((prev) => ({
        ...prev,
        liveApiCallsEnabled: false,
        integrationClaim: "not_integrated",
      }));
    }
  }

  async function loadIssuedDocuments(
    options: { forceEmpty?: boolean } = {},
    snapshot?: FlowState,
  ) {
    const current = snapshot || state;

    if (isMockMode(current.apiMode)) {
      if (!current.sessionId) {
        showError("Missing mock session. Start authorization again.", "consent");
        return;
      }
      try {
        const result = await fetchMockIssuedDocuments(
          current.sessionId,
          options,
        );
        setState((prev) => ({
          ...prev,
          documents: normalizeMockDocuments(result.data.documents),
          screen: "list",
        }));
      } catch (error) {
        handleApiError(error, "consent");
      }
      return;
    }

    if (!current.consentGranted) {
      showError(
        "Explicit user consent is required before continuing.",
        "consent",
        "consent_required",
      );
      return;
    }
    if (
      !current.initialDecentroTransactionId ||
      !current.referenceId ||
      !current.pocSessionId ||
      !current.ownershipToken
    ) {
      showError(
        "Missing DigiLocker session identifiers. Initiate a session first.",
        "consent",
        "validation_error",
      );
      return;
    }

    try {
      const result = await fetchDigilockerIssuedDocuments({
        consent: true,
        consentPurpose: current.consentPurpose,
        referenceId: current.referenceId,
        initialDecentroTransactionId: current.initialDecentroTransactionId,
        ownership: {
          pocSessionId: current.pocSessionId,
          ownershipToken: current.ownershipToken,
        },
      });
      setState((prev) => ({
        ...prev,
        documents: normalizeDigilockerDocuments(result.data.documents),
        screen: "list",
      }));
    } catch (error) {
      handleApiError(error, "consent");
    }
  }

  async function startAuthorization() {
    if (!state.consentGranted) {
      showError(
        "Explicit user consent is required before continuing.",
        "consent",
        "consent_required",
      );
      return;
    }

    const purpose = state.consentPurpose.trim();
    if (isUistreamsMode(state.apiMode)) {
      if (purpose.length <= 20) {
        showError(
          "UIStreams purpose must be greater than 20 characters.",
          "consent",
          "validation_error",
        );
        return;
      }
    } else if (purpose.length < 20 || purpose.length > 50) {
      showError(
        "Consent purpose must be between 20 and 50 characters.",
        "consent",
        "validation_error",
      );
      return;
    }

    setState((prev) => ({ ...prev, screen: "auth-loading", loading: true }));

    try {
      if (isMockMode(state.apiMode)) {
        const session = await fetchMockSession();
        const next: FlowState = {
          ...state,
          sessionId: session.data.sessionId,
          initialDecentroTransactionId: null,
          authorizationUrl: null,
          consentPurpose: purpose,
          loading: false,
        };
        persistFlow(next);
        setState(next);
        await loadIssuedDocuments({}, next);
        return;
      }

      if (isUistreamsMode(state.apiMode)) {
        const result = await initiateUistreamsSession({
          consent: true,
          purpose,
        });
        const next: FlowState = {
          ...state,
          referenceId: result.data.referenceId || null,
          initialDecentroTransactionId:
            result.data.initialDecentroTransactionId ||
            result.data.decentroTxnId ||
            null,
          pocSessionId: result.data.pocSessionId || null,
          ownershipToken: result.data.ownershipToken || null,
          authorizationUrl: result.data.url || null,
          consentPurpose: purpose,
          accessPath: null,
          accessTokenExchanged: false,
          digilockerCodeExtracted: false,
          screen: "redirect-pending",
          loading: false,
        };
        persistFlow(next);
        setState(next);
        return;
      }

      const referenceId = crypto.randomUUID();
      const result = await initiateDigilockerSession({
        consent: true,
        consentPurpose: purpose,
        referenceId,
        abstractAccessToken: state.abstractAccessToken,
      });

      const next: FlowState = {
        ...state,
        referenceId,
        initialDecentroTransactionId:
          result.data.initialDecentroTransactionId ||
          result.data.decentroTxnId ||
          null,
        pocSessionId: result.data.pocSessionId || null,
        ownershipToken: result.data.ownershipToken || null,
        authorizationUrl: result.data.authorizationUrl || null,
        consentPurpose: purpose,
        accessPath: state.abstractAccessToken ? "abstract" : "explicit_token",
        accessTokenExchanged: false,
        digilockerCodeExtracted: false,
        screen: "redirect-pending",
        loading: false,
      };
      persistFlow(next);
      setState(next);
    } catch (error) {
      handleApiError(error, "consent");
    } finally {
      setState((prev) => ({ ...prev, loading: false }));
    }
  }

  async function loadUistreamsStatus(
    ownership?: { pocSessionId: string | null; ownershipToken: string | null },
    options?: { quiet?: boolean },
  ): Promise<string | null> {
    const pocSessionId = ownership?.pocSessionId ?? state.pocSessionId;
    const ownershipToken = ownership?.ownershipToken ?? state.ownershipToken;
    if (!pocSessionId || !ownershipToken) {
      stopUistreamsStatusPoll();
      showError(
        "Missing UIStreams session ownership. Initiate a session first.",
        "callback",
        "session_not_found",
      );
      return null;
    }

    if (!options?.quiet) {
      setState((prev) => ({ ...prev, loading: true }));
    }
    try {
      const result = await fetchUistreamsStatus({
        pocSessionId,
        ownershipToken,
      });
      const flowStatus = result.data.flow?.status || "initiated";
      const docs = normalizeUistreamsDocuments(result.data.documents);
      setState((prev) => ({
        ...prev,
        documents: docs,
        callbackKeys: [
          `status:${flowStatus}`,
          result.data.flow?.lastResponseKey
            ? `responseKey:${result.data.flow.lastResponseKey}`
            : "responseKey:(none)",
          `documents:${docs.length}`,
          `poll:${uistreamsPollTimer.current ? "active" : "idle"}`,
        ],
        callbackNote:
          result.data.flow?.lastCallbackMessage ||
          "Waiting for Decentro UIStreams callback results (bounded poll).",
        screen:
          docs.length > 0 ||
          flowStatus === "documents_ready" ||
          flowStatus === "documents_partial"
            ? "list"
            : flowStatus === "failed" ||
                flowStatus === "timed_out" ||
                flowStatus === "terminated"
              ? "error"
              : "callback",
        errorMessage:
          flowStatus === "failed" ||
          flowStatus === "timed_out" ||
          flowStatus === "terminated"
            ? result.data.flow?.lastCallbackMessage ||
              `UIStreams session ended (${flowStatus})`
            : prev.errorMessage,
        errorCode: result.data.flow?.lastResponseKey || prev.errorCode,
        loading: false,
      }));
      if (isUistreamsTerminalStatus(flowStatus) || docs.length > 0) {
        stopUistreamsStatusPoll();
      }
      return flowStatus;
    } catch (error) {
      stopUistreamsStatusPoll();
      handleApiError(error, "callback");
      return null;
    } finally {
      setState((prev) => ({ ...prev, loading: false }));
    }
  }

  function startUistreamsStatusPoll(ownership?: {
    pocSessionId: string | null;
    ownershipToken: string | null;
  }) {
    stopUistreamsStatusPoll();
    uistreamsPollStartedAt.current = Date.now();
    uistreamsPollTimer.current = setInterval(() => {
      void (async () => {
        if (Date.now() - uistreamsPollStartedAt.current > UISTREAMS_POLL_MAX_MS) {
          stopUistreamsStatusPoll();
          setState((prev) => ({
            ...prev,
            screen: "error",
            errorMessage:
              "Timed out waiting for UIStreams webhook results. Refresh status or retry initiate.",
            errorCode: "uistreams_poll_timeout",
            errorReturnScreen: "consent",
            loading: false,
          }));
          return;
        }
        await loadUistreamsStatus(ownership, { quiet: true });
      })();
    }, UISTREAMS_POLL_INTERVAL_MS);
  }

  function openDocument(id: string) {
    setState((prev) => ({ ...prev, selectedId: id, screen: "detail" }));
  }

  function startDownload() {
    const doc = selectedDocument(state.documents, state.selectedId);
    if (!doc) {
      showError("Select a document before downloading.", "list");
      return;
    }
    if (!state.consentGranted) {
      showError(
        "Explicit user consent is required before continuing.",
        "detail",
        "consent_required",
      );
      return;
    }
    if (
      isClassicDigilockerMode(state.apiMode) &&
      !(doc.fileUrn || doc.uri)
    ) {
      showError(
        "Selected document has no URI/file_urn and cannot be downloaded.",
        "detail",
        "validation_error",
      );
      return;
    }

    setState((prev) => ({
      ...prev,
      screen: "download",
      downloadProgress: 8,
      downloadLabel: isMockMode(state.apiMode)
        ? `Preparing MOCK download for “${doc.name}”…`
        : isUistreamsMode(state.apiMode)
          ? `Preparing Aadhaar PDF download for “${doc.name}”…`
          : `Requesting DigiLocker download for “${doc.name}”…`,
    }));

    if (downloadTimer.current) clearInterval(downloadTimer.current);
    downloadTimer.current = setInterval(() => {
      setState((prev) => ({
        ...prev,
        downloadProgress: Math.min(prev.downloadProgress + 14, 92),
      }));
    }, 180);

    if (
      !isMockMode(state.apiMode) &&
      (!state.pocSessionId || !state.ownershipToken)
    ) {
      showError(
        "Missing DigiLocker session ownership. Initiate a session first.",
        "detail",
        "validation_error",
      );
      return;
    }

    const request = isMockMode(state.apiMode)
      ? fetchMockDownload(state.sessionId || "", doc.id)
      : isUistreamsMode(state.apiMode)
        ? downloadUistreamsDocument({
            consent: true,
            documentId: doc.id,
            kind: "pdf",
            ownership: {
              pocSessionId: state.pocSessionId || "",
              ownershipToken: state.ownershipToken || "",
            },
          })
        : downloadDigilockerDocument({
          consent: true,
          consentPurpose: state.consentPurpose,
          referenceId: state.referenceId || "",
          initialDecentroTransactionId:
            state.initialDecentroTransactionId || "",
          fileUrn: doc.fileUrn || doc.uri || "",
          ownership: {
            pocSessionId: state.pocSessionId || "",
            ownershipToken: state.ownershipToken || "",
          },
        });

    request
      .then((result) => {
        if (downloadTimer.current) clearInterval(downloadTimer.current);
        const file = result.data;
        if ("sizeBytes" in file) {
          setState((prev) => ({
            ...prev,
            downloadProgress: 100,
            successMessage:
              "Mock document package prepared. Live Decentro download is not claimed.",
            successMetaHtml: `<strong>MOCK download result</strong><br />File: ${escapeHtml(String(file.fileName))}<br />MIME: ${escapeHtml(String(file.mimeType))}<br />Bytes (mock): ${escapeHtml(String(file.sizeBytes))}<br />Note: ${escapeHtml(String(file.note))}`,
          }));
        } else if ("blob" in file && file.blob instanceof Blob) {
          const name = String(file.fileName || "Aadhaar.pdf");
          saveBlobToDisk(file.blob, name);
          setState((prev) => ({
            ...prev,
            downloadProgress: 100,
            successMessage:
              "Aadhaar PDF saved to your computer from the in-memory UIStreams session (no Decentro re-fetch).",
            successMetaHtml: `<strong>Download complete</strong><br />File: ${escapeHtml(name)}<br />MIME: ${escapeHtml(String(file.mimeType || "application/pdf"))}<br />Bytes: ${escapeHtml(String(file.byteLength ?? file.blob.size))}`,
          }));
        } else {
          const label =
            "fileName" in file && file.fileName
              ? String(file.fileName)
              : "fileUrn" in file && file.fileUrn
                ? String(file.fileUrn)
                : "";
          setState((prev) => ({
            ...prev,
            downloadProgress: 100,
            successMessage:
              "Download confirmed at the POC API layer. Classic DigiLocker file bytes remain server-side metadata-only in this POC path.",
            successMetaHtml: `<strong>Download metadata</strong><br />File: ${escapeHtml(label)}<br />Decoded byte length: ${escapeHtml(String(file.byteLength ?? ""))}<br />Note: ${escapeHtml(String("note" in file ? file.note || "" : ""))}`,
          }));
        }
        window.setTimeout(() => showScreen("success"), 350);
      })
      .catch((error) => {
        if (downloadTimer.current) clearInterval(downloadTimer.current);
        setState((prev) => ({ ...prev, downloadProgress: 0 }));
        handleApiError(error, "detail");
      });
  }

  async function handleCallbackBoot(
    search: string,
    ownership?: {
      pocSessionId: string | null;
      ownershipToken: string | null;
    },
    restoredApiMode?: ApiMode | null,
  ) {
    const savedMode = sessionStorage.getItem(MODE_STORAGE_KEY);
    const useUistreams = isUistreamsCallbackReturn({
      modeStorage: savedMode,
      restoredApiMode: restoredApiMode ?? null,
      search,
    });

    if (useUistreams) {
      // Heal mode key when FLOW/query identified UIStreams but MODE_STORAGE was missing.
      persistMode("uistreams");
      setState((prev) => ({
        ...prev,
        apiMode: "uistreams",
        screen: "callback",
        callbackNote:
          "UIStreams browser return. Polling owned status for Decentro callback results (documents arrive via server webhook).",
        callbackKeys: ["Loading UIStreams status…"],
      }));
      const flowStatus = await loadUistreamsStatus(ownership);
      if (flowStatus && !isUistreamsTerminalStatus(flowStatus)) {
        startUistreamsStatusPoll(ownership);
      }
      return;
    }

    setState((prev) => ({
      ...prev,
      screen: "callback",
      callbackNote:
        "Secure intake only. Query parameter names are forwarded to the API; values are not displayed or used to invent digilocker_code.",
      callbackKeys: ["Loading callback intake…"],
    }));

    const pocSessionId = ownership?.pocSessionId;
    const ownershipToken = ownership?.ownershipToken;
    if (!pocSessionId || !ownershipToken) {
      showError(
        "Missing DigiLocker flow ownership for callback. Initiate a session in this browser before returning from DigiLocker.",
        "welcome",
        "session_not_found",
      );
      return;
    }

    try {
      const intake = await fetchDigilockerCallbackIntake(search, {
        pocSessionId,
        ownershipToken,
      });
      const keys = intake.data?.queryKeys || [];
      const accessPath = intake.data?.flow?.accessPath || null;
      const digilockerCodeExtracted = Boolean(
        intake.data?.digilockerCodeExtracted,
      );
      const callbackCodeMappingConfigured = Boolean(
        intake.data?.callbackCodeMappingConfigured,
      );
      setState((prev) => ({
        ...prev,
        accessPath,
        digilockerCodeExtracted,
        callbackCodeMappingConfigured,
        accessTokenExchanged: Boolean(
          intake.data?.flow?.accessTokenExchanged,
        ),
        callbackKeys: keys.length === 0 ? ["No query keys reported"] : keys,
        callbackNote: [
          intake.data?.note || "",
          intake.data?.nextStep || "",
          accessPath === "abstract"
            ? "Abstract path staging claim: UNKNOWN until Decentro confirms."
            : digilockerCodeExtracted
              ? "Explicit path: server sealed digilocker_code; exchange access-token before documents (code never shown here)."
              : "Explicit path: access-token exchange required; callback mapping unset or code key missing — do not invent digilocker_code.",
          `Live Decentro calls enabled: ${Boolean(intake.data?.liveDecentroCallsEnabled)}`,
        ]
          .filter(Boolean)
          .join(" "),
      }));
    } catch (error) {
      handleApiError(error, "welcome");
    }
  }

  async function exchangeAccessTokenThenContinue() {
    if (!state.consentGranted) {
      showError(
        "Explicit user consent is required before continuing.",
        "callback",
        "consent_required",
      );
      return;
    }
    if (
      !state.pocSessionId ||
      !state.ownershipToken ||
      !state.referenceId ||
      !state.initialDecentroTransactionId
    ) {
      showError(
        "Missing DigiLocker session ownership or transaction ids for access-token exchange.",
        "consent",
        "validation_error",
      );
      return;
    }
    if (!state.digilockerCodeExtracted) {
      showError(
        "No server-sealed digilocker_code is available. Configure DIGILOCKER_CALLBACK_CODE_QUERY_PARAM only after EXT-3/EXT-4; codes are never invented or typed in the browser.",
        "callback",
        "digilocker_code_unavailable",
      );
      return;
    }

    setState((prev) => ({ ...prev, loading: true }));
    try {
      const result = await exchangeDigilockerAccessToken({
        consent: true,
        consentPurpose: state.consentPurpose,
        referenceId: state.referenceId,
        initialDecentroTransactionId: state.initialDecentroTransactionId,
        ownership: {
          pocSessionId: state.pocSessionId,
          ownershipToken: state.ownershipToken,
        },
      });
      setState((prev) => ({
        ...prev,
        accessTokenExchanged: Boolean(
          result.data?.flow?.accessTokenExchanged ?? true,
        ),
        digilockerCodeExtracted: false,
        loading: false,
        callbackNote: [
          result.data?.note || "Access-token envelope received (data fields UNKNOWN).",
          "Continue to issued documents after successful exchange.",
        ].join(" "),
      }));
      await loadIssuedDocuments();
    } catch (error) {
      handleApiError(error, "callback");
    } finally {
      setState((prev) => ({ ...prev, loading: false }));
    }
  }

  useEffect(() => {
    if (booted.current) return;
    booted.current = true;

    const savedMode = sessionStorage.getItem(MODE_STORAGE_KEY);
    let restored: Partial<FlowState> = {};
    if (
      savedMode === "mock" ||
      savedMode === "digilocker" ||
      savedMode === "uistreams"
    ) {
      restored.apiMode = savedMode;
    }

    try {
      const raw = sessionStorage.getItem(FLOW_STORAGE_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as Partial<FlowState>;
        if (
          saved.apiMode === "mock" ||
          saved.apiMode === "digilocker" ||
          saved.apiMode === "uistreams"
        ) {
          restored.apiMode = saved.apiMode;
        }
        restored.referenceId = saved.referenceId || null;
        restored.initialDecentroTransactionId =
          saved.initialDecentroTransactionId || null;
        restored.pocSessionId = saved.pocSessionId || null;
        restored.ownershipToken = saved.ownershipToken || null;
        restored.consentGranted = Boolean(saved.consentGranted);
        if (
          typeof saved.consentPurpose === "string" &&
          saved.consentPurpose
        ) {
          restored.consentPurpose = saved.consentPurpose;
        }
      }
    } catch {
      /* ignore corrupt storage */
    }

    const merged: FlowState = { ...initialState, ...restored };
    setState(merged);

    void (async () => {
      await refreshDigilockerHealth();
      const path = initialPath.replace(/\/$/, "") || "/";
      if (path === "/digilocker/callback") {
        await handleCallbackBoot(
          initialSearch || window.location.search,
          {
            pocSessionId: merged.pocSessionId,
            ownershipToken: merged.ownershipToken,
          },
          merged.apiMode,
        );
        return;
      }
      showScreen("welcome");
    })();

    return () => {
      if (downloadTimer.current) clearInterval(downloadTimer.current);
      stopUistreamsStatusPoll();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const mock = isMockMode(state.apiMode);
  const uistreams = isUistreamsMode(state.apiMode);
  const selected = selectedDocument(state.documents, state.selectedId);
  const hasDocs = state.documents.length > 0;

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">Standalone POC</span>
          <span className="brand-title">DigiLocker Retrieval</span>
        </div>
        <span
          className={`badge${mock ? "" : " badge-gated"}`}
          title="Mock is default. DigiLocker API mode is wired; live Decentro stays gated."
        >
          {mock
            ? "Mock data"
            : uistreams
              ? "UIStreams · flag gated"
              : state.liveApiCallsEnabled
                ? "DigiLocker API"
                : "DigiLocker API · live gated"}
        </span>
      </header>

      <main className="stage">
        <Screen active={state.screen === "welcome"}>
          <div className="panel">
            <div className="hero-icon" aria-hidden="true">
              DL
            </div>
            <h1 className="screen-title">Connect DigiLocker</h1>
            <p className="screen-lead">
              Retrieve issued documents from DigiLocker for this admissions
              verification demo. This is a standalone retrieval journey — not
              the Pramaanit archive-preference or local-upload flows.
            </p>

            <fieldset className="mode-toggle">
              <legend>API mode</legend>
              <label className="mode-option">
                <input
                  type="radio"
                  name="api-mode"
                  value="mock"
                  checked={mock}
                  onChange={() => {
                    setState((prev) => ({ ...prev, apiMode: "mock" }));
                    persistMode("mock");
                  }}
                />
                <span>
                  <strong>Mock</strong>
                  Local UI demo via <code>/api/mock</code>
                </span>
              </label>
              <label className="mode-option">
                <input
                  type="radio"
                  name="api-mode"
                  value="digilocker"
                  checked={isClassicDigilockerMode(state.apiMode)}
                  onChange={() => {
                    setState((prev) => ({ ...prev, apiMode: "digilocker" }));
                    persistMode("digilocker");
                  }}
                />
                <span>
                  <strong>Classic DigiLocker</strong>
                  Wired to <code>/api/digilocker</code> (live Decentro gated)
                </span>
              </label>
              <label className="mode-option">
                <input
                  type="radio"
                  name="api-mode"
                  value="uistreams"
                  checked={uistreams}
                  onChange={() => {
                    setState((prev) => ({ ...prev, apiMode: "uistreams" }));
                    persistMode("uistreams");
                  }}
                />
                <span>
                  <strong>Atomic UIStreams</strong>
                  Direct DigiLocker via <code>/api/digilocker/uistreams</code>{" "}
                  (<code>DECENTRO_UISTREAMS_ENABLED</code> flag gated)
                </span>
              </label>
            </fieldset>

            <div className="note">
              <strong>Integration claim:</strong>{" "}
              <code>{state.integrationClaim}</code>. DigiLocker API mode calls
              POC backend routes; Decentro live HTTP remains disabled until
              staging succeeds.
            </div>
            <ul className="checklist">
              <li>Start DigiLocker authorization</li>
              <li>Confirm consent</li>
              <li>Review issued documents</li>
              <li>Download a selected file</li>
            </ul>
            <div className="actions">
              <button
                type="button"
                className="button button-primary"
                onClick={() => showScreen("consent")}
              >
                Continue
              </button>
            </div>
          </div>
        </Screen>

        <Screen active={state.screen === "consent"}>
          <div className="panel">
            <div className="nav-row">
              <button
                type="button"
                className="button button-ghost"
                aria-label="Back"
                onClick={() => showScreen("welcome")}
              >
                ←
              </button>
              <h2>Authorization &amp; consent</h2>
            </div>
            <p className="screen-lead">
              {mock ? (
                <>
                  In production, DigiLocker authorization opens via Decentro{" "}
                  <code>authorizationUrl</code>. Mock mode simulates a session
                  without Decentro.
                </>
              ) : uistreams ? (
                <>
                  UIStreams mode calls{" "}
                  <code>POST /api/digilocker/uistreams/session</code>, opens{" "}
                  <code>data.url</code>, and receives documents on the server
                  webhook. Feature flag defaults off.
                </>
              ) : (
                <>
                  Classic DigiLocker mode calls{" "}
                  <code>POST /api/digilocker/session</code>. Live Decentro
                  remains disabled until sandbox testing succeeds — expect a
                  gated response while live calls are off.
                </>
              )}
            </p>
            <div className="field">
              <label htmlFor="consent-purpose">Consent purpose</label>
              <input
                id="consent-purpose"
                type="text"
                maxLength={50}
                value={state.consentPurpose}
                onChange={(event) =>
                  setState((prev) => ({
                    ...prev,
                    consentPurpose: event.target.value,
                  }))
                }
              />
            </div>
            <label className="consent">
              <input
                type="checkbox"
                checked={state.consentGranted}
                onChange={(event) =>
                  setState((prev) => ({
                    ...prev,
                    consentGranted: event.target.checked,
                  }))
                }
              />
              <p>
                I consent to retrieving my DigiLocker issued documents for this
                verification demo. Consent is required before every
                consent-based API request.
              </p>
            </label>
            {isClassicDigilockerMode(state.apiMode) ? (
              <label className="consent">
                <input
                  type="checkbox"
                  checked={state.abstractAccessToken}
                  onChange={(event) =>
                    setState((prev) => ({
                      ...prev,
                      abstractAccessToken: event.target.checked,
                    }))
                  }
                />
                <p>
                  Use abstract access-token path (default). Uncheck for the
                  explicit-token path that requires{" "}
                  <code>POST /api/digilocker/access-token</code> after callback
                  when a verified mapping is configured.
                </p>
              </label>
            ) : null}
            <div className="actions">
              <button
                type="button"
                className="button button-primary"
                disabled={!state.consentGranted}
                onClick={() => void startAuthorization()}
              >
                {mock
                  ? "Authorize with DigiLocker (mock)"
                  : uistreams
                    ? "Initiate UIStreams session"
                    : "Initiate DigiLocker session"}
              </button>
              <button
                type="button"
                className="button button-secondary"
                onClick={() => showScreen("welcome")}
              >
                Cancel
              </button>
            </div>
          </div>
        </Screen>

        <Screen active={state.screen === "auth-loading"}>
          <div className="panel">
            <div className="state-block loading">
              <div className="state-icon">…</div>
              <h2 className="screen-title">Connecting to DigiLocker</h2>
              <p className="screen-lead">
                Creating a session via the selected API mode. DigiLocker API
                mode will call <code>POST /api/digilocker/session</code>.
              </p>
            </div>
          </div>
        </Screen>

        <Screen active={state.screen === "redirect-pending"}>
          <div className="panel">
            <div className="nav-row">
              <button
                type="button"
                className="button button-ghost"
                aria-label="Back"
                onClick={() => showScreen("consent")}
              >
                ←
              </button>
              <h2>Authorization redirect</h2>
            </div>
            <p className="screen-lead">
              Session initiate returned an <code>authorizationUrl</code>. Open
              it to continue DigiLocker authorization. After DigiLocker
              redirects back, this app lands on{" "}
              <code>/digilocker/callback</code>.
            </p>
            <div className="note break-all">
              {state.authorizationUrl || "(no authorizationUrl)"}
            </div>
            <div className="actions">
              <button
                type="button"
                className="button button-primary"
                onClick={() => {
                  if (!state.authorizationUrl) {
                    showError(
                      "No authorizationUrl available to open.",
                      "redirect-pending",
                    );
                    return;
                  }
                  window.location.assign(state.authorizationUrl);
                }}
              >
                Open authorization URL
              </button>
              <button
                type="button"
                className="button button-secondary"
                onClick={() => showScreen("consent")}
              >
                Back
              </button>
            </div>
          </div>
        </Screen>

        <Screen active={state.screen === "callback"}>
          <div className="panel">
            <div className="state-block ok">
              <div className="state-icon">↩</div>
              <h2 className="screen-title">Callback received</h2>
              <p className="screen-lead">{state.callbackNote}</p>
            </div>
            <div className="note">
              <strong>Query keys (names only)</strong>
              <ul className="key-list">
                {state.callbackKeys.map((key) => (
                  <li key={key}>
                    <code>{key}</code>
                  </li>
                ))}
              </ul>
            </div>
            <div className="actions">
              {uistreams ? (
                <button
                  type="button"
                  className="button button-primary"
                  disabled={state.loading}
                  onClick={() => void loadUistreamsStatus()}
                >
                  Refresh UIStreams status
                </button>
              ) : state.accessPath === "explicit_token" ? (
                state.accessTokenExchanged ? (
                  <button
                    type="button"
                    className="button button-primary"
                    disabled={state.loading}
                    onClick={() => {
                      if (!state.initialDecentroTransactionId) {
                        showError(
                          "No initial Decentro transaction id in this browser session. Initiate a session first (or use Mock mode).",
                          "consent",
                          "validation_error",
                        );
                        return;
                      }
                      void loadIssuedDocuments();
                    }}
                  >
                    Continue to issued documents
                  </button>
                ) : (
                  <button
                    type="button"
                    className="button button-primary"
                    disabled={state.loading}
                    onClick={() => void exchangeAccessTokenThenContinue()}
                  >
                    {state.digilockerCodeExtracted
                      ? "Exchange access token (server-sealed code)"
                      : "Access-token required (mapping unset)"}
                  </button>
                )
              ) : (
                <button
                  type="button"
                  className="button button-primary"
                  onClick={() => {
                    if (!state.initialDecentroTransactionId) {
                      showError(
                        "No initial Decentro transaction id in this browser session. Initiate a session first (or use Mock mode).",
                        "consent",
                        "validation_error",
                      );
                      return;
                    }
                    void loadIssuedDocuments();
                  }}
                >
                  Continue to issued documents (abstract path)
                </button>
              )}
              <button
                type="button"
                className="button button-secondary"
                onClick={() => showScreen("welcome")}
              >
                Back to welcome
              </button>
            </div>
          </div>
        </Screen>

        <Screen active={state.screen === "gated"}>
          <div className="panel">
            <div className="state-block gated">
              <div className="state-icon">⏸</div>
              <h2 className="screen-title">Live DigiLocker gated</h2>
              <p className="screen-lead">{state.gatedMessage}</p>
            </div>
            <div className="note">
              Switch to <strong>Mock</strong> mode for a full local UI demo, or
              keep DigiLocker API mode to verify wiring without claiming staging
              success.
            </div>
            <div className="actions">
              <button
                type="button"
                className="button button-primary"
                onClick={() => showScreen("welcome")}
              >
                Choose API mode
              </button>
              <button
                type="button"
                className="button button-secondary"
                onClick={() => showScreen("consent")}
              >
                Back to consent
              </button>
            </div>
          </div>
        </Screen>

        <Screen active={state.screen === "list"}>
          <div className="panel">
            <div className="nav-row">
              <button
                type="button"
                className="button button-ghost"
                aria-label="Back"
                onClick={() => showScreen("consent")}
              >
                ←
              </button>
              <h2>Issued documents</h2>
            </div>
            <p className="screen-lead">
              {mock
                ? "Documents returned from the mock issued-files service. Labels include MOCK so demo data is obvious."
                : "Documents from POST /api/digilocker/issued-documents when live calls are enabled. With live gated, this step will show a gated error instead of invented data."}
            </p>
            <div className="note">
              {hasDocs ? (
                mock ? (
                  <>
                    <strong>{state.documents.length} MOCK document(s)</strong>{" "}
                    from local mock API (not Decentro).
                  </>
                ) : (
                  <>
                    <strong>{state.documents.length} document(s)</strong> from
                    DigiLocker issued-files API.
                  </>
                )
              ) : mock ? (
                <>
                  <strong>Empty mock result.</strong> No issued documents in
                  this demo session.
                </>
              ) : (
                <>
                  <strong>Empty result.</strong> No issued documents returned
                  for this DigiLocker session.
                </>
              )}
            </div>
            {hasDocs ? (
              <ul className="doc-list">
                {state.documents.map((doc) => (
                  <li key={doc.id}>
                    <button
                      type="button"
                      className="doc-item"
                      onClick={() => openDocument(doc.id)}
                    >
                      <span className="doc-meta">
                        <span className="chip">{doc.sourceLabel}</span>
                        <strong>{doc.name}</strong>
                        <span>
                          {doc.issuer} · {doc.doctype}
                        </span>
                      </span>
                      <span className="chevron" aria-hidden="true">
                        ›
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="empty">
                <p>No issued documents were returned for this session.</p>
                <div className="actions">
                  <button
                    type="button"
                    className="button button-secondary"
                    onClick={() => void loadIssuedDocuments()}
                  >
                    Reload list
                  </button>
                </div>
              </div>
            )}
            {mock ? (
              <div className="actions row spaced">
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => void loadIssuedDocuments({ forceEmpty: true })}
                >
                  Simulate empty
                </button>
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() =>
                    showError(
                      "Simulated issued-documents failure (mock). DigiLocker API errors map to the same error screen.",
                      "list",
                    )
                  }
                >
                  Simulate error
                </button>
              </div>
            ) : null}
          </div>
        </Screen>

        <Screen active={state.screen === "detail"}>
          <div className="panel">
            <div className="nav-row">
              <button
                type="button"
                className="button button-ghost"
                aria-label="Back"
                onClick={() => showScreen("list")}
              >
                ←
              </button>
              <h2>Document details</h2>
            </div>
            <div className="preview-frame">
              <div>
                <strong>{selected?.name || "Document"}</strong>
                <span>
                  {mock
                    ? "Mock preview placeholder — no binary loaded"
                    : "Metadata preview only — DigiLocker file bytes stay server-side"}
                </span>
              </div>
            </div>
            <div className="detail-grid">
              {(
                [
                  ["Type", selected?.doctype],
                  ["Issuer", selected?.issuer],
                  ["URI / URN", selected?.fileUrn || selected?.uri],
                  ["MIME", (selected?.mime || []).join(", ") || "—"],
                  ["Date", selected?.date || "—"],
                  ["Source", selected?.sourceLabel],
                ] as Array<[string, string | undefined]>
              ).map(([label, value]) => (
                <div className="detail-row" key={label}>
                  <span>{label}</span>
                  <span>{value || "—"}</span>
                </div>
              ))}
            </div>
            <div className="actions">
              <button
                type="button"
                className="button button-primary"
                onClick={startDownload}
              >
                {mock
                  ? "Download document (mock)"
                  : isUistreamsMode(state.apiMode)
                    ? "Download Aadhaar.pdf"
                    : "Request DigiLocker download"}
              </button>
              <button
                type="button"
                className="button button-secondary"
                onClick={() => showScreen("list")}
              >
                Back to list
              </button>
            </div>
          </div>
        </Screen>

        <Screen active={state.screen === "download"}>
          <div className="panel">
            <div className="state-block loading">
              <div className="state-icon">↓</div>
              <h2 className="screen-title">Preparing download</h2>
              <p className="screen-lead">{state.downloadLabel}</p>
            </div>
            <div className="progress" aria-hidden="true">
              <span
                data-progress={state.downloadProgress}
                style={
                  {
                    ["--progress"]: `${state.downloadProgress}%`,
                  } as CSSProperties
                }
              />
            </div>
            <div className="actions">
              {mock ? (
                <button
                  type="button"
                  className="button button-danger"
                  onClick={() => {
                    if (downloadTimer.current)
                      clearInterval(downloadTimer.current);
                    showError("Simulated download failure (mock).", "detail");
                  }}
                >
                  Simulate download error
                </button>
              ) : null}
            </div>
          </div>
        </Screen>

        <Screen active={state.screen === "success"}>
          <div className="panel">
            <div className="state-block ok">
              <div className="state-icon">✓</div>
              <h2 className="screen-title">Download ready</h2>
              <p className="screen-lead">{state.successMessage}</p>
            </div>
            <div
              className="note"
              dangerouslySetInnerHTML={{ __html: state.successMetaHtml }}
            />
            <div className="actions">
              <button
                type="button"
                className="button button-primary"
                onClick={() => showScreen("list")}
              >
                Back to issued documents
              </button>
              <button
                type="button"
                className="button button-secondary"
                onClick={() => showScreen("welcome")}
              >
                Start over
              </button>
            </div>
          </div>
        </Screen>

        <Screen active={state.screen === "error"}>
          <div className="panel">
            <div className="state-block err">
              <div className="state-icon">!</div>
              <h2 className="screen-title">Something went wrong</h2>
              <p className="screen-lead">{state.errorMessage}</p>
              {state.errorCode ? (
                <p className="error-code">Error code: {state.errorCode}</p>
              ) : null}
            </div>
            <div className="actions">
              <button
                type="button"
                className="button button-primary"
                onClick={() => showScreen(state.errorReturnScreen || "welcome")}
              >
                Retry
              </button>
              <button
                type="button"
                className="button button-secondary"
                onClick={() => showScreen("welcome")}
              >
                Back to welcome
              </button>
            </div>
          </div>
        </Screen>
      </main>

      <p className="footer-note">
        DigiLocker Document Retrieval POC · Mock default · DigiLocker API wired
        · Secrets stay on the server · Decentro live calls not enabled · claim:
        not_integrated
      </p>
    </div>
  );
}

function Screen({
  active,
  children,
}: {
  active: boolean;
  children: ReactNode;
}) {
  const className = active ? "screen is-active" : "screen";
  return <section className={className}>{children}</section>;
}

function escapeHtml(value: string): string {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
