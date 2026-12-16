"use client";

import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import {
  downloadUistreamsDocument,
  fetchDigilockerHealth,
  fetchMockDownload,
  fetchMockIssuedDocuments,
  fetchMockSession,
  fetchUistreamsStatus,
  initiateUistreamsSession,
} from "@/lib/api-client";
import {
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
import {
  createDocumentHandoff,
  putDocumentBytes,
} from "@/lib/pramaanit-client";
import {
  readJourney,
  resolveJourneyForIssuedFile,
  saveJourney,
  type StudentJourneyContext,
} from "@/lib/student-journey";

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

function coerceApiMode(value: unknown): ApiMode | null {
  if (value === "mock" || value === "uistreams") {
    return value;
  }
  // Legacy Classic mode in sessionStorage → Atomic UIStreams journey.
  if (value === "digilocker") {
    return "uistreams";
  }
  return null;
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

function previewPath(active: StudentJourneyContext, handoffId: string): string {
  return `/student/requests/${encodeURIComponent(active.requestId)}/preview/${encodeURIComponent(active.requirementId)}?handoff=${encodeURIComponent(handoffId)}&source=digilocker`;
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
  const [journey, setJourney] = useState<StudentJourneyContext | null>(null);
  const journeyRef = useRef<StudentJourneyContext | null>(null);
  journeyRef.current = journey;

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

    // Non-mock document listing uses UIStreams status (not Classic issued-files).
    await loadUistreamsStatus({
      pocSessionId: current.pocSessionId,
      ownershipToken: current.ownershipToken,
    });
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

      const activeJourney = journeyRef.current ?? readJourney();
      const result = await initiateUistreamsSession({
        consent: true,
        purpose,
        ...(activeJourney
          ? {
              requirementId: activeJourney.requirementId,
              documentTypeCode: activeJourney.documentTypeCode,
              requirementName: activeJourney.documentName,
            }
          : {}),
      });
      const next: FlowState = {
        ...state,
        apiMode: "uistreams",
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
      persistMode("uistreams");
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
    setState((prev) => ({
      ...prev,
      screen: "download",
      downloadProgress: 8,
      downloadLabel: isMockMode(state.apiMode)
        ? `Preparing MOCK download for “${doc.name}”…`
        : `Preparing Aadhaar PDF download for “${doc.name}”…`,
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
      : downloadUistreamsDocument({
          consent: true,
          documentId: doc.id,
          kind: "pdf",
          ownership: {
            pocSessionId: state.pocSessionId || "",
            ownershipToken: state.ownershipToken || "",
          },
        });

    request
      .then((result) => {
        if (downloadTimer.current) clearInterval(downloadTimer.current);
        const file = result.data;
        const activeJourney = resolveJourneyForIssuedFile(journeyRef.current ?? readJourney(), {
          name: doc.name,
          doctype: doc.doctype,
        });
        if (!activeJourney) {
          showError(
            `“${doc.name}” does not match an open document requirement. It was not attached.`,
            "detail",
            "document_requirement_mismatch",
          );
          return;
        }
        saveJourney(activeJourney);
        setJourney(activeJourney);
        void (async () => {
          try {
            if ("blob" in file && file.blob instanceof Blob && file.blob.size > 0) {
              const mime = String(file.mimeType || "application/pdf");
              const created = await createDocumentHandoff({
                source: "digilocker",
                requestId: activeJourney.requestId,
                requirementId: activeJourney.requirementId,
                documentTypeCode: activeJourney.documentTypeCode,
                requirementName: activeJourney.documentName,
                issuedName: doc.name,
                issuedDoctype: doc.doctype,
                fileName: String(file.fileName || doc.name),
                mimeType: mime,
              });
              await putDocumentBytes(created.handoffId, file.blob, mime);
              window.location.assign(previewPath(activeJourney, created.handoffId));
              return;
            }
            if ("sizeBytes" in file && isMockMode(state.apiMode)) {
              const created = await createDocumentHandoff({
                source: "mock",
                requestId: activeJourney.requestId,
                requirementId: activeJourney.requirementId,
                documentTypeCode: activeJourney.documentTypeCode,
                requirementName: activeJourney.documentName,
                fileName: String(file.fileName || `${doc.name}.pdf`),
                mimeType: String(file.mimeType || "application/pdf"),
                documentId: doc.id,
              });
              window.location.assign(previewPath(activeJourney, created.handoffId));
              return;
            }
            showError(
              "No document bytes were returned, so nothing was attached.",
              "detail",
            );
          } catch (error) {
            handleApiError(error, "detail");
          }
        })();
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

    // Primary DigiLocker journey is UIStreams. Non-UIStreams returns are not Classic intake.
    if (!useUistreams) {
      showError(
        "This DigiLocker return was not recognized as Atomic UIStreams. Start again from Atomic UIStreams mode.",
        "welcome",
        "unsupported_callback_mode",
      );
      return;
    }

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
  }

  useEffect(() => {
    if (booted.current) return;
    booted.current = true;

    const savedMode = sessionStorage.getItem(MODE_STORAGE_KEY);
    let restored: Partial<FlowState> = {};
    const coercedSavedMode = coerceApiMode(savedMode);
    if (coercedSavedMode) {
      restored.apiMode = coercedSavedMode;
    }

    try {
      const raw = sessionStorage.getItem(FLOW_STORAGE_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as Partial<FlowState>;
        const coercedFlowMode = coerceApiMode(saved.apiMode);
        if (coercedFlowMode) {
          restored.apiMode = coercedFlowMode;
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

    const search = initialSearch || window.location.search;
    const params = new URLSearchParams(
      search.startsWith("?") ? search.slice(1) : search,
    );
    const pathNow = initialPath.replace(/\/$/, "") || "/";
    if (
      params.get("journey") === "1" ||
      pathNow === "/digilocker" ||
      pathNow === "/digilocker/callback"
    ) {
      setJourney(readJourney());
    }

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
  const selectedTarget = selected
    ? resolveJourneyForIssuedFile(journey, {
        name: selected.name,
        doctype: selected.doctype,
      })
    : null;
  const journeyBlocked = Boolean(selected && !selectedTarget);

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">Standalone POC</span>
          <span className="brand-title">DigiLocker Retrieval</span>
        </div>
        <span
          className={`badge${mock ? "" : " badge-gated"}`}
          title="Mock for local UI demo. Atomic UIStreams is the DigiLocker retrieval journey."
        >
          {mock
            ? "Mock data"
            : state.liveApiCallsEnabled
              ? "UIStreams · live"
              : "UIStreams · live gated"}
        </span>
      </header>

      <main className="stage">
        <Screen active={state.screen === "welcome"}>
          <div className="panel">
            <div className="hero-icon" aria-hidden="true">
              DL
            </div>
            <h1 className="screen-title">Connect DigiLocker</h1>
            {journey ? (
              <p className="mock-banner">
                Sharing <strong>{journey.documentName}</strong> into the open
                application request. For a local demo without Decentro, choose
                Mock. A matching file returns to document preview.
              </p>
            ) : null}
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
                  value="uistreams"
                  checked={uistreams}
                  onChange={() => {
                    setState((prev) => ({ ...prev, apiMode: "uistreams" }));
                    persistMode("uistreams");
                  }}
                />
                <span>
                  <strong>Atomic UIStreams</strong>
                  DigiLocker Aadhaar retrieval via{" "}
                  <code>/api/digilocker/uistreams</code> (requires live +
                  UIStreams flags)
                </span>
              </label>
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
                  Local UI demo via <code>/api/mock</code> (no Decentro)
                </span>
              </label>
            </fieldset>

            <div className="note">
              <strong>Integration claim:</strong>{" "}
              <code>{state.integrationClaim}</code>. Atomic UIStreams is the
              DigiLocker journey. Decentro live HTTP stays gated until flags are
              enabled for staging.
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
                  Mock mode simulates a session without Decentro. Use Atomic
                  UIStreams for real DigiLocker Aadhaar retrieval.
                </>
              ) : (
                <>
                  Atomic UIStreams calls{" "}
                  <code>POST /api/digilocker/uistreams/session</code>, opens{" "}
                  <code>data.url</code> (Meri Pehchaan), and receives documents
                  on the server webhook (<code>callback_url</code>).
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
            <div className="actions">
              <button
                type="button"
                className="button button-primary"
                disabled={!state.consentGranted}
                onClick={() => void startAuthorization()}
              >
                {mock
                  ? "Authorize with DigiLocker (mock)"
                  : "Initiate UIStreams session"}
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
                {mock
                  ? "Creating a mock session via /api/mock."
                  : "Creating an Atomic UIStreams session via POST /api/digilocker/uistreams/session."}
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
              Session initiate returned Decentro <code>data.url</code>. Open it
              to continue DigiLocker / Meri Pehchaan. After authorization, the
              browser returns to <code>/digilocker/callback</code>. Documents
              arrive later via the server-to-server webhook.
            </p>
            <div className="note break-all">
              {state.authorizationUrl || "(no data.url)"}
            </div>
            <div className="actions">
              <button
                type="button"
                className="button button-primary"
                onClick={() => {
                  if (!state.authorizationUrl) {
                    showError(
                      "No DigiLocker data.url available to open.",
                      "redirect-pending",
                    );
                    return;
                  }
                  window.location.assign(state.authorizationUrl);
                }}
              >
                Open DigiLocker URL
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
              <button
                type="button"
                className="button button-primary"
                disabled={state.loading}
                onClick={() => void loadUistreamsStatus()}
              >
                Refresh UIStreams status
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

        <Screen active={state.screen === "gated"}>
          <div className="panel">
            <div className="state-block gated">
              <div className="state-icon">⏸</div>
              <h2 className="screen-title">Live DigiLocker gated</h2>
              <p className="screen-lead">{state.gatedMessage}</p>
            </div>
            <div className="note">
              Switch to <strong>Mock</strong> for a local UI demo without
              Decentro, or enable live + UIStreams flags for Atomic UIStreams.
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
              {journey
                ? `Choose the issued file that matches ${journey.documentName}. The session used the Decentro UIStream mapped for this requirement. Other returned documents stay listed and are not submitted.`
                : mock
                  ? "Documents returned from the mock issued-files service. Labels include MOCK so demo data is obvious."
                  : "Documents from the UIStreams webhook (status poll) for the selected workflow — not a full DigiLocker wallet dump."}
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
                    Atomic UIStreams callback / status for this workflow.
                  </>
                )
              ) : mock ? (
                <>
                  <strong>Empty mock result.</strong> No issued documents in
                  this demo session.
                </>
              ) : (
                <>
                  <strong>Empty result.</strong> No matching document was
                  returned for this DigiLocker UIStream
                  {journey
                    ? ` (${journey.documentName} / ${journey.documentTypeCode})`
                    : ""}
                  . This is not treated as mock success.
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
                        {(() => {
                          const target = resolveJourneyForIssuedFile(journey, {
                            name: doc.name,
                            doctype: doc.doctype,
                          });
                          return (
                            <span
                              className={
                                target ? "chip chip-match" : "chip chip-mismatch"
                              }
                            >
                              {target
                                ? `Matches ${target.documentName}`
                                : "Not an open requirement"}
                            </span>
                          );
                        })()}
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
                    : "Metadata preview — PDF bytes stay server-side until Download"}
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
              {selected && journeyBlocked ? (
                <p className="form-error" role="status">
                  This file does not match an open requirement. It will not be
                  attached.
                </p>
              ) : null}
              {selectedTarget &&
              journey &&
              selectedTarget.requirementId !== journey.requirementId ? (
                <p className="form-error" role="status">
                  This file matches {selectedTarget.documentName}, so it will be
                  added to that requirement.
                </p>
              ) : null}
              <button
                type="button"
                className="button button-primary"
                onClick={startDownload}
                disabled={journeyBlocked}
              >
                {journeyBlocked ? "Does not match an open requirement" : "Use this document"}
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
