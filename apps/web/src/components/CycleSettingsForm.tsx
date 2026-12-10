"use client";

import { useState } from "react";
import type { DemoCycle } from "@/lib/demo-data";

type Role = "sa" | "aa";

export function CycleSettingsForm({
  cycle,
  role,
}: {
  cycle: DemoCycle;
  role: Role;
}) {
  const readOnly = role === "aa";
  const [digilockerCopy, setDigilockerCopy] = useState(true);
  const [deanNotify, setDeanNotify] = useState(true);
  const [ccOfficer, setCcOfficer] = useState(false);
  const [extendValidity, setExtendValidity] = useState(true);
  const [savedNote, setSavedNote] = useState("");

  return (
    <div className="settings-stack">
      <div className="cycle-page-head">
        <div>
          <h1 className="page-title">{cycle.name}</h1>
          <p className="page-meta">
            <span className="badge badge-active">Active</span>
            <span>
              {cycle.admissionType} · {cycle.start} – {cycle.end}
            </span>
          </p>
        </div>
        <span className={role === "sa" ? "role-pill" : "role-pill role-aa"}>
          {role === "sa" ? "Super Admin View" : "Admission Admin View"}
        </span>
      </div>

      <nav className="cycle-tabs" aria-label="Cycle sections">
        <span className="cycle-tab">Overview</span>
        <span className="cycle-tab">Students</span>
        <span className="cycle-tab">Requests</span>
        <span className="cycle-tab">Documents</span>
        <span className="cycle-tab">Activity</span>
        <span className="cycle-tab is-active">Settings</span>
      </nav>

      <section className="settings-card">
        <div className="settings-card-head">
          <h2>Cohort Configuration Settings</h2>
          <p className="info-banner">
            Changes propagate to subsequent candidates. DigiLocker preference
            below mirrors FLOW-04 WEB-C12 / WEB-C12-AA.
          </p>
        </div>

        <div className="settings-block">
          <h3>1. Verification Request Parameters</h3>
          <div className="field-grid">
            <label className="field">
              <span>Request Validity (Days)</span>
              <input defaultValue={String(cycle.validityDays)} readOnly={readOnly} />
              <small>Default active duration before credential expires.</small>
            </label>
            <label className="field">
              <span>Max Automation Reminders</span>
              <input defaultValue="3" readOnly={readOnly} />
              <small>Total email nudges dispatched per student.</small>
            </label>
            <label className="field">
              <span>Reminder Dispatch Interval</span>
              <input defaultValue="Every 48 Hours" readOnly={readOnly} />
            </label>
            <label className="field">
              <span>Expiry Policy Action</span>
              <input
                defaultValue="Auto-Revoke Access & Flag Account"
                readOnly={readOnly}
              />
            </label>
          </div>
          <ToggleRow
            label="Allow Request Validity Extension"
            hint="Dean’s Office personnel may extend validity."
            on={extendValidity}
            locked={readOnly}
            onChange={setExtendValidity}
          />
        </div>

        <div className="settings-block">
          <h3>2. Required Document Checklist & OCR Engine Rules</h3>
          <p className="field-label">Mandatory Document Types</p>
          <div className="chip-row">
            {["Passport", "High School Transcript", "Degree Certificate", "Government ID"].map(
              (t) => (
                <span key={t} className="chip">
                  {t}
                  {readOnly ? " 🔒" : ""}
                </span>
              ),
            )}
            {!readOnly ? <button type="button" className="chip chip-add">+ Add Type</button> : null}
          </div>
          <p className="field-label">Optional Back-up Documents</p>
          <div className="chip-row">
            <span className="chip">Pan Card</span>
            <span className="chip">Parent Income Certificate</span>
          </div>
          <div className="format-row">
            {["PDF", "JPEG", "PNG"].map((f) => (
              <label key={f} className="check">
                <input type="checkbox" defaultChecked disabled={readOnly} /> {f}
              </label>
            ))}
          </div>
          <label className="field field-inline">
            <span>Maximum Upload File Size</span>
            <input defaultValue="15" readOnly={readOnly} />
            <span className="unit">Megabytes (MB)</span>
            <span className="badge badge-ok">Recommended ✓</span>
          </label>
        </div>

        <div className="settings-block">
          <h3>3. Automated Communication Preferences</h3>
          <ToggleRow
            label="Notify dean immediately on verification failure (photo discrepancy)"
            on={deanNotify}
            locked={readOnly}
            onChange={setDeanNotify}
          />
          <ToggleRow
            label="Send success credential copy directly to applicant’s DigiLocker"
            hint="FLOW-04 DigiLocker preference — demo state only in this POC."
            on={digilockerCopy}
            locked={readOnly}
            onChange={setDigilockerCopy}
            emphasize
          />
          <ToggleRow
            label="CC Admissions Officer on manual timer extension approval"
            on={ccOfficer}
            locked={readOnly}
            onChange={setCcOfficer}
          />
        </div>
      </section>

      <footer className="settings-footer">
        {role === "sa" ? (
          <>
            <button type="button" className="button button-danger-outline">
              Close Cycle Permanently
            </button>
            <div className="settings-footer-right">
              <button
                type="button"
                className="button button-ghost"
                onClick={() => setSavedNote("")}
              >
                Cancel Changes
              </button>
              <button
                type="button"
                className="button button-primary"
                onClick={() =>
                  setSavedNote(
                    `Saved demo config. DigiLocker copy: ${digilockerCopy ? "ON" : "OFF"}.`,
                  )
                }
              >
                Save Configuration
              </button>
            </div>
          </>
        ) : (
          <p className="aa-readonly-note">
            Admission Admin view is GET_ONLY (F4-OD-05). DigiLocker preference is
            visible but not editable.
          </p>
        )}
      </footer>
      {savedNote ? <p className="save-toast">{savedNote}</p> : null}
    </div>
  );
}

function ToggleRow({
  label,
  hint,
  on,
  locked,
  onChange,
  emphasize,
}: {
  label: string;
  hint?: string;
  on: boolean;
  locked: boolean;
  onChange: (v: boolean) => void;
  emphasize?: boolean;
}) {
  return (
    <div className={emphasize ? "toggle-row is-emphasis" : "toggle-row"}>
      <div>
        <p className="toggle-label">{label}</p>
        {hint ? <p className="toggle-hint">{hint}</p> : null}
      </div>
      <button
        type="button"
        className={on ? "toggle is-on" : "toggle"}
        aria-pressed={on}
        disabled={locked}
        onClick={() => onChange(!on)}
      >
        <span className="toggle-knob">{locked ? "🔒" : ""}</span>
      </button>
    </div>
  );
}
