/** Static demo fixtures mirroring Pramaanit FLOW-04 / FLOW-07 UX (not live Pramaanit APIs). */

export type CycleStatus = "Active" | "Draft" | "Completed" | "Cancelled";

export type DemoCycle = {
  id: string;
  name: string;
  admissionType: string;
  start: string;
  end: string;
  validityDays: number;
  status: CycleStatus;
  students: number;
  verified: number;
  pending: number;
};

export type RequestFilter = "all" | "action" | "completed" | "expired";

export type DemoRequestStatus =
  | "Documents Pending"
  | "Action Required"
  | "Under Verification"
  | "Completed"
  | "Expired"
  | "Cancelled";

export type DemoDocStatus =
  | "pending"
  | "submitted"
  | "rejected"
  | "verified";

export type DemoDocument = {
  id: string;
  name: string;
  status: DemoDocStatus;
  /** Opaque requirement code. Not a government identifier. */
  typeCode: string;
};

export type DemoRequest = {
  id: string;
  university: string;
  office: string;
  cycleLabel: string;
  initials: string;
  expiresHint: string;
  submitted: number;
  total: number;
  status: DemoRequestStatus;
  filterBucket: RequestFilter;
  documents: DemoDocument[];
};

export const DEMO_CYCLES: DemoCycle[] = [
  {
    id: "sep-2026",
    name: "September 2026 Admissions",
    admissionType: "Undergraduate",
    start: "1 Sep 2026",
    end: "30 Sep 2026",
    validityDays: 7,
    status: "Active",
    students: 128,
    verified: 64,
    pending: 22,
  },
  {
    id: "pg-autumn",
    name: "PG Autumn Intake",
    admissionType: "Postgraduate",
    start: "15 Oct 2026",
    end: "15 Nov 2026",
    validityDays: 10,
    status: "Draft",
    students: 0,
    verified: 0,
    pending: 0,
  },
  {
    id: "spring-2026",
    name: "Spring 2026 Admissions",
    admissionType: "Undergraduate",
    start: "1 Feb 2026",
    end: "28 Feb 2026",
    validityDays: 7,
    status: "Completed",
    students: 210,
    verified: 198,
    pending: 0,
  },
];

export const DEMO_REQUESTS: DemoRequest[] = [
  {
    id: "req-abc-pending",
    university: "ABC University",
    office: "Office of Admissions",
    cycleLabel: "September 2026 Admissions",
    initials: "AU",
    expiresHint: "Expires in 2 days",
    submitted: 0,
    total: 3,
    status: "Documents Pending",
    filterBucket: "action",
    documents: [
      {
        id: "marksheet-10",
        name: "10th Marksheet",
        status: "pending",
        typeCode: "10TH_MARKSHEET",
      },
      {
        id: "cert",
        name: "Academic Certificate",
        status: "pending",
        typeCode: "ACADEMIC_CERTIFICATE",
      },
      {
        id: "aadhaar",
        name: "Aadhaar",
        status: "pending",
        typeCode: "GOVERNMENT_ID",
      },
    ],
  },
  {
    id: "req-abc-expired",
    university: "ABC University",
    office: "Office of Admissions",
    cycleLabel: "Spring 2026 Admissions",
    initials: "AU",
    expiresHint: "Expired 5 days ago",
    submitted: 1,
    total: 2,
    status: "Expired",
    filterBucket: "expired",
    documents: [
      {
        id: "cert",
        name: "Academic Certificate",
        status: "submitted",
        typeCode: "ACADEMIC_CERTIFICATE",
      },
      {
        id: "mark",
        name: "Academic Marksheet",
        status: "pending",
        typeCode: "ACADEMIC_MARKSHEET",
      },
    ],
  },
  {
    id: "req-abc-cancelled",
    university: "ABC University",
    office: "Office of Admissions",
    cycleLabel: "September 2026 Admissions",
    initials: "AU",
    expiresHint: "Closed by institution",
    submitted: 2,
    total: 2,
    status: "Cancelled",
    filterBucket: "completed",
    documents: [
      {
        id: "cert",
        name: "Academic Certificate",
        status: "submitted",
        typeCode: "ACADEMIC_CERTIFICATE",
      },
      {
        id: "mark",
        name: "Academic Marksheet",
        status: "submitted",
        typeCode: "ACADEMIC_MARKSHEET",
      },
    ],
  },
];

export function getCycle(id: string): DemoCycle | undefined {
  return DEMO_CYCLES.find((c) => c.id === id);
}

export function getRequest(id: string): DemoRequest | undefined {
  return DEMO_REQUESTS.find((r) => r.id === id);
}
