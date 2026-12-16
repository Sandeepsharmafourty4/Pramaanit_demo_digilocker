"use client";

import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { StudentShell } from "@/components/StudentShell";
import { getRequest } from "@/lib/demo-data";
import {
  fetchDocumentHandoff,
  handoffFileUrl,
  submitStudentDocument,
  type HandoffView,
  type SubmissionView,
} from "@/lib/pramaanit-client";
import { saveSubmission } from "@/lib/student-journey";
import type { ApiError } from "@/lib/types";

export default function PreviewDocumentPage() {
  return (
    <Suspense fallback={<p className="screen-lead">Loading preview…</p>}>
      <PreviewBody />
    </Suspense>
  );
}

function PreviewBody() {
  const params = useParams<{ id: string; docId: string }>();
  const search = useSearchParams();
  const router = useRouter();
  const handoffId = search.get("handoff") || "";
  const req = getRequest(params.id);
  const doc = req?.documents.find((item) => item.id === params.docId);
  const [handoff, setHandoff] = useState<HandoffView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(Boolean(handoffId));
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!handoffId) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    fetchDocumentHandoff(handoffId)
      .then((row) => {
        if (!cancelled) {
          setHandoff(row);
          setError(null);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Preview unavailable.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [handoffId]);

  if (!req || !doc) {
    return (
      <StudentShell title="Preview Document" backHref="/student/requests">
        <p>Document not found.</p>
      </StudentShell>
    );
  }

  const uploadHref = `/student/requests/${encodeURIComponent(params.id)}/upload/${encodeURIComponent(params.docId)}`;
  const previewReady = Boolean(handoff?.ready && handoffId);
  const mockBanner =
    handoff?.source === "mock" || handoff?.mockFile
      ? "Mock DigiLocker file for this demo. The bytes are a labelled sample, not a live issued document."
      : null;

  async function onSubmit() {
    if (!handoff || !req || !doc || busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await submitStudentDocument({
        handoffId: handoff.handoffId,
        slotIndex: 0,
        idempotencyKey:
          typeof crypto !== "undefined" && "randomUUID" in crypto
            ? crypto.randomUUID()
            : `submit-${Date.now()}`,
      });
      remember(req.id, doc, result);
      router.push(successHref(req.id, result));
    } catch (err) {
      const apiError = err as ApiError;
      if (apiError.code === "document_already_submitted") {
        setError("This requirement was already submitted. Return to the overview to continue.");
      } else {
        setError(apiError.message || "Submit failed.");
      }
      setBusy(false);
    }
  }

  return (
    <StudentShell title="Preview Document" backHref={uploadHref}>
      {mockBanner ? <p className="mock-banner">{mockBanner}</p> : null}
      {error ? (
        <p className="form-error" role="alert">
          {error}{" "}
          <button type="button" className="text-button" onClick={() => void onSubmit()} disabled={busy || !previewReady}>
            Retry
          </button>
        </p>
      ) : null}
      {loading ? <p className="screen-lead">Loading the retrieved document…</p> : null}
      {!handoffId && !loading ? (
        <div className="preview-frame">
          <p className="preview-placeholder">No document to preview. Upload a file or share one from DigiLocker.</p>
        </div>
      ) : null}
      {previewReady ? (
        <>
          <div className="preview-meta">
            <strong>{handoff?.fileName}</strong>
            <span>
              {doc.name} · {handoff?.mimeType} · {formatBytes(handoff?.sizeBytes || 0)}
            </span>
            <span>Type code {doc.typeCode}</span>
          </div>
          {handoff?.mimeType === "application/pdf" ? (
            <iframe
              className="preview-pdf"
              title={handoff.fileName}
              src={handoffFileUrl(handoff.handoffId)}
            />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element -- short-lived same-origin preview
            <img
              className="preview-image"
              alt={handoff?.fileName || doc.name}
              src={handoff ? handoffFileUrl(handoff.handoffId) : ""}
            />
          )}
        </>
      ) : null}
      <button
        type="button"
        className="button button-primary"
        disabled={!previewReady || busy}
        onClick={() => void onSubmit()}
      >
        {busy ? "Submitting…" : "Submit Document"}
      </button>
      <Link href={uploadHref} className="text-link">
        Upload a Different File
      </Link>
      <p className="demo-footnote">
        Submit runs the FLOW-07 sequence in mock mode: upload session, byte store, then status PENDING_REVIEW. This is not a live Pramaanit submission.
      </p>
    </StudentShell>
  );
}

function remember(
  requestId: string,
  doc: { id: string; name: string; typeCode: string },
  result: SubmissionView,
) {
  saveSubmission({
    requestId,
    requirementId: doc.id,
    documentName: doc.name,
    documentTypeCode: doc.typeCode,
    fileName: result.fileName,
    mimeType: result.mimeType,
    sizeBytes: result.sizeBytes,
    status: "PENDING_REVIEW",
    integration: result.integration,
    pramaanitLiveSubmission: result.pramaanitLiveSubmission,
    label: result.label,
    submissionId: result.submissionId,
    source: result.source,
  });
}

function successHref(requestId: string, result: SubmissionView): string {
  const query = new URLSearchParams({
    requirementId: result.requirementId,
    submissionId: result.submissionId,
    status: result.status,
    integration: result.integration,
    fileName: result.fileName,
  });
  return `/student/requests/${encodeURIComponent(requestId)}/submitted?${query.toString()}`;
}

function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}
