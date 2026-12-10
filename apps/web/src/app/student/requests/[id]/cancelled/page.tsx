import Link from "next/link";
import { notFound } from "next/navigation";
import { StudentShell } from "@/components/StudentShell";
import { getRequest } from "@/lib/demo-data";

type Props = { params: Promise<{ id: string }> };

export default async function CancelledPage({ params }: Props) {
  const { id } = await params;
  const req = getRequest(id);
  if (!req) notFound();

  return (
    <StudentShell title="Request Status" backHref="/student/requests">
      <div className="status-hero">
        <span className="status-icon is-cancel" aria-hidden>
          ×
        </span>
        <h2>Request Cancelled</h2>
        <p>
          {req.university} has cancelled this document request. No further
          submission is required for this request.
        </p>
      </div>
      <div className="info-box">
        You successfully uploaded documents before this request was closed by the
        institution.
      </div>
      <div className="success-box">
        ✓ A new request from {req.university} may be available.
      </div>
      <Link href={`/student/requests/${id}`} className="text-link">
        View Request Details
      </Link>
      <Link href="/student/requests" className="button button-outline">
        Back to My Requests
      </Link>
    </StudentShell>
  );
}
