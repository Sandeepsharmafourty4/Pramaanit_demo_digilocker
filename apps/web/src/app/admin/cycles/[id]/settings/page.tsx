import Link from "next/link";
import { notFound } from "next/navigation";
import { AdminShell } from "@/components/AdminShell";
import { CycleSettingsForm } from "@/components/CycleSettingsForm";
import { getCycle } from "@/lib/demo-data";

type Props = { params: Promise<{ id: string }> };

export default async function SuperAdminSettingsPage({ params }: Props) {
  const { id } = await params;
  const cycle = getCycle(id);
  if (!cycle) notFound();

  return (
    <AdminShell>
      <p className="crumb">
        <Link href="/admin/cycles">Admissions Cycles</Link> / Settings (SA)
      </p>
      <CycleSettingsForm cycle={cycle} role="sa" />
      <p className="demo-footnote">
        Also view{" "}
        <Link href={`/admin/cycles/${id}/settings-aa`}>
          Admission Admin read-only settings
        </Link>
        .
      </p>
    </AdminShell>
  );
}
