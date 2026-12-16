import Link from "next/link";

export default function HomePage() {
  return (
    <div className="hub-page">
      <header className="hub-hero">
        <p className="hub-eyebrow">Standalone DigiLocker Document POC</p>
        <h1 className="hub-title">Pramaanit-inspired demo surfaces</h1>
        <p className="hub-lead">
          Admin and student screens follow FLOW-04 / FLOW-07 visual language from
          the Pramaanit ScreenFlow PDFs. DigiLocker authorization and document
          retrieval use this POC’s real Decentro API integration — they are{" "}
          <strong>not</strong> a copy of a complete Pramaanit DigiLocker student
          journey (that journey does not exist end-to-end in Pramaanit).
        </p>
      </header>

      <div className="hub-grid">
        <Link href="/admin/cycles" className="hub-card">
          {/* <span className="hub-card-kicker">FLOW-04 inspired</span> */}
          <h2>Admissions Cycles &amp; DigiLocker preference</h2>
          <p>
            Cycles list, Super Admin cohort settings, and Admission Admin
            read-only DigiLocker preference (WEB-C01 / WEB-C12 / WEB-C12-AA).
          </p>
        </Link>
        <Link href="/student/requests" className="hub-card">
          {/* <span className="hub-card-kicker">FLOW-07 inspired</span> */}
          <h2>My Requests &amp; document submission UX</h2>
          <p>
            Request overview, manual upload, Share from DigiLocker, preview,
            mock submission, and the next requirement (MOB-ST08–ST11).
          </p>
        </Link>
        <Link href="/digilocker" className="hub-card hub-card-api">
          <span className="hub-card-kicker">Decentro POC (not Pramaanit copy)</span>
          <h2>DigiLocker Atomic UIStreams retrieval</h2>
          <p>
            Consent, UIStreams initiate, open <code>data.url</code>, callback
            return, Aadhaar document list and PDF download against the POC API.
          </p>
        </Link>
      </div>
    </div>
  );
}
