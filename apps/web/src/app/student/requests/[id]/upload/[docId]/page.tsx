"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { StudentShell } from "@/components/StudentShell";
import { getRequest } from "@/lib/demo-data";
import { createDocumentHandoff, putDocumentBytes } from "@/lib/pramaanit-client";
import { validateStudentFile } from "@/lib/student-file";
import { listSubmissions, saveJourney } from "@/lib/student-journey";

export default function UploadDocumentPage() {
  const params = useParams<{ id: string; docId: string }>();
  const router = useRouter();
  const req = getRequest(params.id);
  const doc = req?.documents.find((item) => item.id === params.docId);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [fileName, setFileName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [already, setAlready] = useState(false);

  useEffect(() => {
    setAlready(
      listSubmissions(params.id).some((row) => row.requirementId === params.docId),
    );
  }, [params.id, params.docId]);

  const title = doc ? `Upload ${doc.name}` : "Upload Document";

  if (!req || !doc) {
    return (
      <StudentShell title="Upload" backHref="/student/requests">
        <p>Document not found.</p>
      </StudentShell>
    );
  }

  async function stageManual(file: File) {
    if (!doc || !req) return;
    setSheetOpen(false);
    setError(null);
    const check = validateStudentFile({ type: file.type, size: file.size });
    if (!check.ok) {
      setFileName(null);
      setError(check.message);
      return;
    }
    setBusy(true);
    setFileName(file.name);
    try {
      const handoff = await createDocumentHandoff({
        source: "manual",
        requestId: req.id,
        requirementId: doc.id,
        documentTypeCode: doc.typeCode,
        requirementName: doc.name,
        issuedName: file.name,
        issuedDoctype: doc.typeCode,
        fileName: file.name,
        mimeType: check.mimeType,
      });
      await putDocumentBytes(handoff.handoffId, file, check.mimeType);
      router.push(
        `/student/requests/${encodeURIComponent(req.id)}/preview/${encodeURIComponent(doc.id)}?handoff=${encodeURIComponent(handoff.handoffId)}&source=manual`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed.");
      setBusy(false);
    }
  }

  function shareFromDigilocker() {
    if (!doc || !req) return;
    saveJourney({
      requestId: req.id,
      requirementId: doc.id,
      documentName: doc.name,
      documentTypeCode: doc.typeCode,
    });
    router.push("/digilocker?journey=1");
  }

  function openFile(capture: boolean) {
    const input = document.getElementById("manual-file-input") as HTMLInputElement | null;
    if (!input) return;
    if (capture) input.setAttribute("capture", "environment");
    else input.removeAttribute("capture");
    input.click();
  }

  return (
    <StudentShell title={title} backHref={`/student/requests/${params.id}`}>
      <p className="step-label">1. Upload {doc.name.toLowerCase()}.</p>
      <p className="doc-requirement-status">
        Status: {already ? "Submitted (mock)" : "Documents pending"}
      </p>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
      {busy ? <p className="screen-lead">Preparing the document for preview…</p> : null}

      <button
        type="button"
        className="dropzone"
        onClick={() => setSheetOpen(true)}
        disabled={busy}
      >
        <span className="dropzone-icon" aria-hidden>
          ↑
        </span>
        <strong>Tap to choose a file</strong>
        <span>Take a photo or choose from your files</span>
        <span className="dropzone-meta">
          <strong>Accepted:</strong> PDF, JPG, PNG · Max 10 MB
        </span>
        {fileName ? <em className="dropzone-file">{fileName}</em> : null}
      </button>

      <button
        type="button"
        className="button button-outline"
        onClick={shareFromDigilocker}
        disabled={busy}
      >
        Share from DigiLocker
      </button>
      <p className="demo-footnote">
        Manual upload stays available. Share from DigiLocker uses this POC’s
        existing consent and Meri Pehchaan flow, then returns here for preview
        and submission.
      </p>

      {sheetOpen ? (
        <div className="picker-sheet" role="dialog" aria-label="Choose a file">
          <div className="picker-sheet-card">
            <button type="button" className="button button-outline" onClick={() => openFile(true)}>
              Take Photo
            </button>
            <button type="button" className="button button-outline" onClick={() => openFile(false)}>
              Choose from Photos
            </button>
            <button type="button" className="button button-outline" onClick={() => openFile(false)}>
              Browse Files
            </button>
            <button type="button" className="button button-primary" onClick={shareFromDigilocker}>
              Share from DigiLocker
            </button>
            <button type="button" className="button button-outline" onClick={() => setSheetOpen(false)}>
              Cancel
            </button>
          </div>
        </div>
      ) : null}
      <input
        id="manual-file-input"
        type="file"
        accept="application/pdf,image/jpeg,image/png,.pdf,.jpg,.jpeg,.png"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void stageManual(file);
        }}
      />
    </StudentShell>
  );
}
