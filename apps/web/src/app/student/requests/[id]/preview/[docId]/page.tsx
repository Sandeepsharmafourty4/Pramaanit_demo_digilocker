import Link from "next/link";
import { notFound } from "next/navigation";
import { StudentShell } from "@/components/StudentShell";
import { getRequest } from "@/lib/demo-data";

type Props = { params: Promise<{ id: string; docId: string }> };

export default async function PreviewDocumentPage({ params }: Props) {
  const { id, docId } = await params;
  const req = getRequest(id);
  const doc = req?.documents.find((d) => d.id === docId);
  if (!req || !doc) notFound();

  return (
    <StudentShell title="Preview Document" backHref={`/student/requests/${id}/upload/${docId}`}>
      <div className="preview-frame">
        <p className="preview-placeholder">
          Preview pane for <strong>{doc.name}</strong>
          <br />
          (demo — no binary stored)
        </p>
      </div>
      <Link
        href={`/student/requests/${id}/submitted?doc=${encodeURIComponent(doc.name)}`}
        className="button button-primary"
      >
        Submit Document
      </Link>
      <Link href={`/student/requests/${id}/upload/${docId}`} className="text-link">
        Upload a Different File
      </Link>
    </StudentShell>
  );
}
