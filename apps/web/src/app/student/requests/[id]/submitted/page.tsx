"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense, useMemo } from "react";
import { StudentShell } from "@/components/StudentShell";
import { getRequest } from "@/lib/demo-data";
import { listSubmissions } from "@/lib/student-journey";

export default function SubmittedPage() {
  return (
    <Suspense fallback={<p className="screen-lead">Loading submission…</p>}>
      <SubmittedBody />
    </Suspense>
  );
}

function SubmittedBody() {
  const params = useParams<{ id: string }>();
  const search = useSearchParams();
  const req = getRequest(params.id);
  const requirementId = search.get("requirementId") || "";
  const submissions = useMemo(() => listSubmissions(params.id), [params.id]);
  const current =
    submissions.find((row) => row.requirementId === requirementId) ||
    submissions[submissions.length - 1];

  if (!req) {
    return (
      <StudentShell title="Document submitted" backHref="/student/requests">
        <p>Request not found.</p>
      </StudentShell>
    );
  }

  const doneIds = new Set(submissions.map((row) => row.requirementId));
  const completed = req.documents.filter(
    (doc) => doc.status !== "pending" || doneIds.has(doc.id),
  ).length;
  const next = req.documents.find(
    (doc) => doc.status === "pending" && !doneIds.has(doc.id),
  );
  const docName = current?.documentName || "document";
  const mock = !current || current.integration === "mock" || current.pramaanitLiveSubmission === false;

  return (
    <StudentShell title="Document submitted" backHref={`/student/requests/${params.id}`}>
      <p className={mock ? "mock-banner" : "live-banner"}>
        {current?.label ||
          "Mock submission — not a verified Pramaanit submission"}
      </p>
      <div className="status-hero">
        <span className="status-icon is-ok" aria-hidden>
          ✓
        </span>
        <h2>{next ? "Document submitted" : "All documents submitted"}</h2>
        <p>Your {docName} has been submitted successfully.</p>
      </div>
      <dl className="submit-facts">
        <div>
          <dt>Document</dt>
          <dd>{current?.fileName || docName}</dd>
        </div>
        <div>
          <dt>Type</dt>
          <dd>{current?.documentTypeCode || docName}</dd>
        </div>
        <div>
          <dt>Status</dt>
          <dd>{current?.status || search.get("status") || "PENDING_REVIEW"}</dd>
        </div>
      </dl>
      <div className="progress-card">
        <div className="progress-row">
          <span>Submission Progress</span>
          <span>
            {completed} of {req.total} submitted
          </span>
        </div>
        <div className="progress-bar" aria-hidden>
          <span style={{ width: `${(completed / Math.max(req.total, 1)) * 100}%` }} />
        </div>
      </div>
      {next ? (
        <Link
          href={`/student/requests/${encodeURIComponent(params.id)}/upload/${encodeURIComponent(next.id)}`}
          className="button button-primary"
        >
          Upload Next: {next.name}
        </Link>
      ) : (
        <Link href={`/student/requests/${encodeURIComponent(params.id)}`} className="button button-primary">
          View Verification Status
        </Link>
      )}
      <Link href={`/student/requests/${encodeURIComponent(params.id)}`} className="text-link">
        Back to Request Overview
      </Link>
    </StudentShell>
  );
}
