import { requireExplicitConsent } from "../digilocker/consent.js";

/**
 * Local mock DigiLocker issued-document catalogue.
 * Clearly labelled MOCK — not Decentro live data.
 */

export type MockIssuedDocument = {
  id: string;
  mockLabel: "MOCK";
  name: string;
  doctype: string;
  issuer: string;
  uri: string;
  mime: string[];
  date: string;
  description: string;
};

const MOCK_DOCUMENTS: MockIssuedDocument[] = [
  {
    id: "mock-doc-aadhaar",
    mockLabel: "MOCK",
    name: "Aadhaar Card (mock)",
    doctype: "ADHAR",
    issuer: "Unique Identification Authority of India (mock)",
    uri: "in.gov.uidai-MOCK-URI-0001",
    mime: ["application/pdf"],
    date: "01-01-2024",
    description: "Mock issued Aadhaar reference for UI demo only",
  },
  {
    id: "mock-doc-pan",
    mockLabel: "MOCK",
    name: "PAN Card (mock)",
    doctype: "PANCR",
    issuer: "Income Tax Department (mock)",
    uri: "in.gov.pan-MOCK-URI-0002",
    mime: ["application/pdf"],
    date: "15-06-2023",
    description: "Mock issued PAN reference for UI demo only",
  },
  {
    id: "mock-doc-marksheet",
    mockLabel: "MOCK",
    name: "Class XII Marksheet (mock)",
    doctype: "SSCMR",
    issuer: "Board of Secondary Education (mock)",
    uri: "in.gov.board-MOCK-URI-0003",
    mime: ["application/pdf"],
    date: "20-05-2022",
    description: "Mock academic marksheet for list/preview demo",
  },
];

export function listMockIssuedDocuments(options: {
  consent: unknown;
  forceEmpty?: boolean;
}): MockIssuedDocument[] {
  requireExplicitConsent(options.consent);
  if (options.forceEmpty) {
    return [];
  }
  return MOCK_DOCUMENTS.map((doc) => ({ ...doc }));
}

export function getMockIssuedDocument(
  documentId: string,
): MockIssuedDocument | undefined {
  return MOCK_DOCUMENTS.find((doc) => doc.id === documentId);
}
