import { notFound } from "next/navigation";
import { RequestOverview } from "@/components/RequestOverview";
import { getRequest } from "@/lib/demo-data";

type Props = { params: Promise<{ id: string }> };

export default async function RequestOverviewPage({ params }: Props) {
  const { id } = await params;
  if (!getRequest(id)) notFound();
  return <RequestOverview requestId={id} />;
}
