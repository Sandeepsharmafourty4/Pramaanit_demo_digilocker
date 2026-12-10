"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useMemo, useState } from "react";
import { StudentShell } from "@/components/StudentShell";
import { getRequest } from "@/lib/demo-data";

export default function UploadDocumentPage() {
  const params = useParams<{ id: string; docId: string }>();
  const req = getRequest(params.id);
  const doc = req?.documents.find((d) => d.id === params.docId);
  const [fileName, setFileName] = useState<string | null>(null);

  const title = useMemo(
    () => (doc ? `Upload ${doc.name}` : "Upload Document"),
    [doc],
  );

  if (!req || !doc) {
    return (
      <StudentShell title="Upload" backHref="/student/requests">
        <p>Document not found.</p>
      </StudentShell>
    );
  }

  return (
    <StudentShell title={title} backHref={`/student/requests/${params.id}`}>
      <p className="step-label">1. Upload {doc.name.toLowerCase()}.</p>

      <label className="dropzone">
        <input
          type="file"
          accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/*"
          className="sr-only"
          onChange={(e) => {
            const file = e.target.files?.[0];
            setFileName(file ? file.name : null);
          }}
        />
        <span className="dropzone-icon" aria-hidden>
          ↑
        </span>
        <strong>Tap to choose a file</strong>
        <span>Take a photo or choose from your files</span>
        <span className="dropzone-meta">
          <strong>Accepted:</strong> PDF, JPG, PNG · Max 10 MB
        </span>
        {fileName ? <em className="dropzone-file">{fileName}</em> : null}
      </label>

      <Link
        href={`/student/requests/${params.id}/preview/${params.docId}`}
        className={
          fileName ? "button button-primary" : "button button-primary is-disabled"
        }
        aria-disabled={!fileName}
        onClick={(e) => {
          if (!fileName) e.preventDefault();
        }}
      >
        Upload Document
      </Link>
      <p className="demo-footnote">
        Local staging only — does not call Pramaanit document APIs. Live DigiLocker
        retrieval is under DigiLocker API.
      </p>
    </StudentShell>
  );
}
