"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { StudentShell } from "@/components/StudentShell";
import { DEMO_REQUESTS, type RequestFilter } from "@/lib/demo-data";

const FILTERS: { id: RequestFilter | "all"; label: string }[] = [
  { id: "all", label: "All" },
  { id: "action", label: "Action Required" },
  { id: "completed", label: "Completed" },
  { id: "expired", label: "Expired" },
];

export default function MyRequestsPage() {
  const [filter, setFilter] = useState<RequestFilter | "all">("all");
  const rows = useMemo(() => {
    if (filter === "all") return DEMO_REQUESTS;
    return DEMO_REQUESTS.filter((r) => r.filterBucket === filter);
  }, [filter]);

  return (
    <StudentShell title="My Requests">
      <div className="pill-filters" role="tablist" aria-label="Request filters">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            role="tab"
            aria-selected={filter === f.id}
            className={filter === f.id ? "pill is-active" : "pill"}
            onClick={() => setFilter(f.id)}
          >
            {f.label}
          </button>
        ))}
      </div>

      {rows.length === 0 ? (
        <p className="empty-copy">No requests in this filter.</p>
      ) : (
        <ul className="request-list">
          {rows.map((req) => (
            <li key={req.id}>
              <Link
                href={
                  req.status === "Cancelled"
                    ? `/student/requests/${req.id}/cancelled`
                    : req.status === "Expired"
                      ? `/student/requests/${req.id}/expired`
                      : `/student/requests/${req.id}`
                }
                className={
                  req.filterBucket === "action"
                    ? "request-card is-action"
                    : "request-card"
                }
              >
                <div className="request-card-top">
                  <span className="request-avatar">{req.initials}</span>
                  <div>
                    <strong>{req.university}</strong>
                    <p>{req.office}</p>
                    <p>{req.cycleLabel}</p>
                  </div>
                  <span className="chevron">›</span>
                </div>
                <p className="expiry-hint">{req.expiresHint}</p>
                <div className="progress-row">
                  <span>Submission Progress</span>
                  <span>
                    {req.submitted} of {req.total} submitted
                  </span>
                </div>
                <div className="progress-bar" aria-hidden>
                  <span
                    style={{
                      width: `${(req.submitted / Math.max(req.total, 1)) * 100}%`,
                    }}
                  />
                </div>
                <span className={`status-pill status-${slug(req.status)}`}>
                  {req.status}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      <p className="demo-footnote student-footnote">
        FLOW-07 list UX. For live DigiLocker retrieval use{" "}
        <Link href="/digilocker">DigiLocker API</Link> (Decentro POC screens).
      </p>
    </StudentShell>
  );
}

function slug(value: string): string {
  return value.toLowerCase().replace(/\s+/g, "-");
}
