import Link from "next/link";
import { DigiLockerApp } from "@/components/DigiLockerApp";

type Props = {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

export default async function DigiLockerJourneyPage({ searchParams }: Props) {
  const params = (await searchParams) || {};
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (Array.isArray(value)) {
      for (const item of value) {
        if (item !== undefined) query.append(key, item);
      }
    } else if (value !== undefined) {
      query.set(key, value);
    }
  }
  const search = query.toString() ? `?${query.toString()}` : "";

  return (
    <div className="digilocker-page">
      <div className="digilocker-banner">
        <p>
          <strong>Decentro DigiLocker POC screens</strong> — authorization,
          UIStreams initiate (<code>data.url</code>), callback return, and
          document download. These are <em>not</em> copied from Pramaanit
          ScreenFlow PDFs; styling follows the same lime visual language.
        </p>
        <div className="digilocker-banner-links">
          <Link href="/">Hub</Link>
          <Link href="/student/requests">Student requests</Link>
          <Link href="/admin/cycles">Admin cycles</Link>
        </div>
      </div>
      <DigiLockerApp initialPath="/digilocker" initialSearch={search} />
    </div>
  );
}
