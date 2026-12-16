/** Demo journey context and submission metadata. Never store tokens or file bytes. */

import { getRequest } from "./demo-data";
import { matchIssuedDocument } from "./requirement-match";

const DEFAULT_REQUEST_ID = "req-abc-pending";

const JOURNEY_KEY = "digilocker_poc_student_journey";
const SUBMISSIONS_KEY = "digilocker_poc_student_submissions";

export type StudentJourneyContext = {
  requestId: string;
  requirementId: string;
  documentName: string;
  documentTypeCode: string;
};

export type StoredSubmission = {
  requestId: string;
  requirementId: string;
  documentName: string;
  documentTypeCode: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  status: "PENDING_REVIEW";
  integration: "mock" | "pramaanit_local_test";
  pramaanitLiveSubmission: boolean;
  label: string;
  submissionId: string;
  source: string;
};

function canUseStorage(): boolean {
  return typeof sessionStorage !== "undefined";
}

export function saveJourney(context: StudentJourneyContext): void {
  if (!canUseStorage()) return;
  sessionStorage.setItem(JOURNEY_KEY, JSON.stringify(context));
}

export function readJourney(): StudentJourneyContext | null {
  if (!canUseStorage()) return null;
  try {
    const raw = sessionStorage.getItem(JOURNEY_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StudentJourneyContext>;
    if (
      !parsed.requestId ||
      !parsed.requirementId ||
      !parsed.documentName ||
      !parsed.documentTypeCode
    ) {
      return null;
    }
    return {
      requestId: parsed.requestId,
      requirementId: parsed.requirementId,
      documentName: parsed.documentName,
      documentTypeCode: parsed.documentTypeCode,
    };
  } catch {
    return null;
  }
}

/** Prefer the open requirement when it matches. Otherwise use the pending requirement this file actually satisfies. */
export function resolveJourneyForIssuedFile(
  saved: StudentJourneyContext | null,
  issued: { name: string; doctype: string },
): StudentJourneyContext | null {
  const savedRequest = saved ? getRequest(saved.requestId) : undefined;
  const fromSaved = savedRequest
    ? pickRequirement(savedRequest.id, savedRequest.documents, saved, issued)
    : null;
  if (fromSaved) return fromSaved;
  if (saved?.requestId === DEFAULT_REQUEST_ID) return null;
  const fallback = getRequest(DEFAULT_REQUEST_ID);
  if (!fallback) return null;
  return pickRequirement(fallback.id, fallback.documents, null, issued);
}

function pickRequirement(
  requestId: string,
  documents: Array<{ id: string; name: string; status: string; typeCode: string }>,
  saved: StudentJourneyContext | null,
  issued: { name: string; doctype: string },
): StudentJourneyContext | null {
  const pending = documents.filter((doc) => doc.status === "pending");
  const matches = (doc: { typeCode: string; name: string }) =>
    matchIssuedDocument({
      documentTypeCode: doc.typeCode,
      requirementName: doc.name,
      issuedName: issued.name,
      issuedDoctype: issued.doctype,
    }) === "match";
  if (saved) {
    const savedDoc = pending.find((doc) => doc.id === saved.requirementId);
    if (savedDoc && matches(savedDoc)) {
      return {
        requestId,
        requirementId: savedDoc.id,
        documentName: savedDoc.name,
        documentTypeCode: savedDoc.typeCode,
      };
    }
  }
  const hit = pending.find((doc) => matches(doc));
  if (!hit) return null;
  return {
    requestId,
    requirementId: hit.id,
    documentName: hit.name,
    documentTypeCode: hit.typeCode,
  };
}

export function clearJourney(): void {
  if (!canUseStorage()) return;
  sessionStorage.removeItem(JOURNEY_KEY);
}

export function saveSubmission(record: StoredSubmission): void {
  if (!canUseStorage()) return;
  const all = readAllSubmissions().filter(
    (row) =>
      !(
        row.requestId === record.requestId &&
        row.requirementId === record.requirementId
      ),
  );
  all.push(record);
  sessionStorage.setItem(SUBMISSIONS_KEY, JSON.stringify(all));
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("digilocker-submissions"));
  }
}

export function listSubmissions(requestId: string): StoredSubmission[] {
  return readAllSubmissions().filter((row) => row.requestId === requestId);
}

function readAllSubmissions(): StoredSubmission[] {
  if (!canUseStorage()) return [];
  try {
    const raw = sessionStorage.getItem(SUBMISSIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as StoredSubmission[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
