import Link from "next/link";
import { notFound } from "next/navigation";
import { StudentShell } from "@/components/StudentShell";
import { getRequest } from "@/lib/demo-data";

type Props = { params: Promise<{ id: string }> };

export default async function ExpiredPage({ params }: Props) {
  const { id } = await params;
  const req = getRequest(id);
  if (!req) notFound();

  return (
    <StudentShell title="Request Status" backHref="/student/requests">
      <div className="status-hero">
        <span className="status-icon is-warn" aria-hidden>
          !
        </span>
        <h2>Request Expired</h2>
        <p>
          This verification request from {req.university} has expired (
          {req.expiresHint.toLowerCase()}). Submission is blocked.
        </p>
      </div>
      <div className="info-box">
        Contact the admissions office if you need a renewed request for{" "}
        {req.cycleLabel}.
      </div>
      <Link href="/student/requests" className="button button-outline">
        Back to My Requests
      </Link>
    </StudentShell>
  );
}
