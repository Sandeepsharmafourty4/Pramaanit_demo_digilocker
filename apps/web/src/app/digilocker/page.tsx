import Link from "next/link";
import { DigiLockerApp } from "@/components/DigiLockerApp";

export default function DigiLockerJourneyPage() {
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
      <DigiLockerApp initialPath="/digilocker" />
    </div>
  );
}
