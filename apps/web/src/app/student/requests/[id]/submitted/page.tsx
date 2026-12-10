import Link from "next/link";
import { notFound } from "next/navigation";
import { StudentShell } from "@/components/StudentShell";
import { getRequest } from "@/lib/demo-data";

type Props = {
  params: Promise<{ id: string }>;
  searchParams?: Promise<{ doc?: string }>;
};

export default async function SubmittedPage({ params, searchParams }: Props) {
  const { id } = await params;
  const query = (await searchParams) || {};
  const req = getRequest(id);
  if (!req) notFound();
  const docName = query.doc || req.documents[0]?.name || "document";

  return (
    <StudentShell title="Document Submitted" backHref={`/student/requests/${id}`}>
      <div className="status-hero">
        <span className="status-icon is-ok" aria-hidden>
          ✓
        </span>
        <h2>Document submitted</h2>
        <p>Your {docName} has been submitted successfully.</p>
      </div>

      <div className="progress-card">
        <div className="progress-row">
          <span>Submission Progress</span>
          <span>
            {Math.min(req.submitted + 1, req.total)} of {req.total} submitted
          </span>
        </div>
        <div className="progress-bar" aria-hidden>
          <span
            style={{
              width: `${(Math.min(req.submitted + 1, req.total) / req.total) * 100}%`,
            }}
          />
        </div>
      </div>

      <Link href={`/student/requests/${id}`} className="button button-primary">
        Back to Request Overview
      </Link>
    </StudentShell>
  );
}
