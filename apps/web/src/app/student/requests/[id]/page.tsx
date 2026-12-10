import Link from "next/link";
import { notFound } from "next/navigation";
import { StudentShell } from "@/components/StudentShell";
import { getRequest } from "@/lib/demo-data";

type Props = { params: Promise<{ id: string }> };

export default async function RequestOverviewPage({ params }: Props) {
  const { id } = await params;
  const req = getRequest(id);
  if (!req) notFound();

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

      <ul className="doc-list">
        {req.documents.map((doc) => (
          <li key={doc.id}>
            <Link
              href={`/student/requests/${id}/upload/${doc.id}`}
              className="doc-row"
            >
              <span>
                <strong>{doc.name}</strong>
                {doc.status !== "pending" ? (
                  <em className="doc-status">{doc.status}</em>
                ) : null}
              </span>
              <span className="chevron">›</span>
            </Link>
          </li>
        ))}
      </ul>

      <div className="overview-actions">
        <Link href="/digilocker" className="button button-primary">
          Retrieve via DigiLocker (Decentro POC)
        </Link>
        <p className="demo-footnote">
          DigiLocker button opens this POC’s Decentro UIStreams / Classic flow —
          not a Pramaanit ScreenFlow screen.
        </p>
      </div>
    </StudentShell>
  );
}
