"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { StudentShell } from "@/components/StudentShell";
import { getRequest } from "@/lib/demo-data";
import { listSubmissions } from "@/lib/student-journey";

const SUBMISSIONS_KEY = "digilocker_poc_student_submissions";

export function RequestOverview({ requestId }: { requestId: string }) {
  const req = getRequest(requestId);
  const snapshot = useSyncExternalStore(subscribe, readSnapshot, () => "");
  const submissions = snapshot ? listSubmissions(requestId) : [];

  if (!req) {
    return (
      <StudentShell title="Request Overview" backHref="/student/requests">
        <p>Request not found.</p>
      </StudentShell>
    );
  }

  const doneIds = new Set(submissions.map((row) => row.requirementId));
  const completed = req.documents.filter(
    (doc) => doc.status !== "pending" || doneIds.has(doc.id),
  ).length;

  return (
    <StudentShell title="Request Overview" backHref="/student/requests">
      <div className="overview-head">
        <h2>{req.university}</h2>
        <p>{req.office}</p>
        <p>{req.cycleLabel}</p>
      </div>
      <div className="progress-row">
        <span>Submission Progress</span>
        <span>
          {completed} of {req.total} submitted
        </span>
      </div>
      <div className="progress-bar" aria-hidden>
        <span style={{ width: `${(completed / Math.max(req.total, 1)) * 100}%` }} />
      </div>
      <ul className="doc-list">
        {req.documents.map((doc) => {
          const submission = submissions.find((row) => row.requirementId === doc.id);
          const pending = doc.status === "pending" && !submission;
          const href = submission
            ? `/student/requests/${encodeURIComponent(requestId)}/submitted?requirementId=${encodeURIComponent(doc.id)}`
            : `/student/requests/${encodeURIComponent(requestId)}/upload/${encodeURIComponent(doc.id)}`;
          const statusLabel = submission
            ? `Submitted · ${submission.status}${submission.pramaanitLiveSubmission ? "" : " · mock"}`
            : pending
              ? "Documents pending"
              : doc.status;
          return (
            <li key={doc.id}>
              {pending || submission ? (
              <Link href={href} className="doc-row">
                <span>
                  <strong>{doc.name}</strong>
                  <em className="doc-status">{statusLabel}</em>
                </span>
                <span className="chevron">›</span>
              </Link>
              ) : (
              <div className="doc-row">
                <span>
                  <strong>{doc.name}</strong>
                  <em className="doc-status">{statusLabel}</em>
                </span>
              </div>
              )}
            </li>
          );
        })}
      </ul>
      <p className="demo-footnote">
        Open a pending requirement to upload a file or share it from DigiLocker. Submitted rows stay on this request.
      </p>
    </StudentShell>
  );
}

function subscribe(onStoreChange: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  const handler = () => onStoreChange();
  window.addEventListener("digilocker-submissions", handler);
  window.addEventListener("storage", handler);
  return () => {
    window.removeEventListener("digilocker-submissions", handler);
    window.removeEventListener("storage", handler);
  };
}

function readSnapshot(): string {
  if (typeof sessionStorage === "undefined") return "";
  return sessionStorage.getItem(SUBMISSIONS_KEY) || "";
}
