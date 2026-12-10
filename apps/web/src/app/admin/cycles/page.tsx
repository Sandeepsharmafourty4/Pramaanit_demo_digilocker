import Link from "next/link";
import { AdminShell } from "@/components/AdminShell";
import { DEMO_CYCLES } from "@/lib/demo-data";

export default function AdmissionsCyclesPage() {
  return (
    <AdminShell>
      <div className="cycles-head">
        <div>
          <h1 className="page-title">Admissions Cycles</h1>
          <p className="page-sub">
            Manage, monitor, and create operational validity periods for student
            credentials. (FLOW-04 WEB-C01 demo data)
          </p>
        </div>
        <button type="button" className="button button-primary" disabled>
          Create Admissions Cycle
        </button>
      </div>

      <div className="filter-bar">
        <input
          className="search-input"
          placeholder="Search cycle name..."
          aria-label="Search cycles"
        />
        <select aria-label="Admission type" defaultValue="all">
          <option value="all">Admission Type: All</option>
          <option>Undergraduate</option>
          <option>Postgraduate</option>
        </select>
        <select aria-label="Status" defaultValue="Active">
          <option>Status: Active</option>
          <option>Draft</option>
          <option>Completed</option>
        </select>
      </div>

      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>Cycle Name</th>
              <th>Admission Type</th>
              <th>Start &amp; End</th>
              <th>Validity</th>
              <th>Status</th>
              <th>Students</th>
              <th>Verified / Pending</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {DEMO_CYCLES.map((cycle) => (
              <tr key={cycle.id}>
                <td>
                  <strong>{cycle.name}</strong>
                </td>
                <td>{cycle.admissionType}</td>
                <td>
                  <div className="date-stack">
                    <strong>{cycle.start}</strong>
                    <span>{cycle.end}</span>
                  </div>
                </td>
                <td>{cycle.validityDays} Days</td>
                <td>
                  <span
                    className={`badge badge-${cycle.status.toLowerCase()}`}
                  >
                    {cycle.status}
                  </span>
                </td>
                <td>
                  <strong>{cycle.students}</strong>
                </td>
                <td>
                  {cycle.verified} / {cycle.pending}
                </td>
                <td>
                  <Link
                    className="icon-action"
                    href={`/admin/cycles/${cycle.id}/settings`}
                    aria-label={`Open settings for ${cycle.name}`}
                  >
                    →
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="table-footer">
        <span>Showing 1–{DEMO_CYCLES.length} of {DEMO_CYCLES.length} demo cycles</span>
        <div className="pager">
          <button type="button" disabled>
            Previous
          </button>
          <button type="button" className="is-current">
            1
          </button>
          <button type="button" disabled>
            Next
          </button>
        </div>
      </div>

      <p className="demo-footnote">
        Open an Active cycle → Settings for Super Admin DigiLocker preference, or{" "}
        <Link href="/admin/cycles/sep-2026/settings-aa">Admission Admin read-only</Link>.
      </p>
    </AdminShell>
  );
}
