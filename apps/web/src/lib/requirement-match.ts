export type RequirementMatch = "match" | "mismatch" | "unknown";

export type MatchInput = {
  documentTypeCode: string;
  requirementName: string;
  issuedName: string;
  issuedDoctype: string;
};

/**
 * Keep in sync with apps/api/src/services/pramaanit/requirementMatch.ts.
 * The API re-checks before any submission.
 */
export function matchIssuedDocument(input: MatchInput): RequirementMatch {
  const code = normalizeCode(input.documentTypeCode);
  const requirementName = normalizeText(input.requirementName);
  const issuedName = normalizeText(input.issuedName);
  const doctype = normalizeCode(input.issuedDoctype);

  if (!code && !requirementName) return "unknown";

  if (code === "10TH_MARKSHEET" || requirementName.includes("10th marksheet")) {
    return matchTenth(issuedName, doctype);
  }
  if (
    code === "ACADEMIC_CERTIFICATE" ||
    requirementName.includes("academic certificate")
  ) {
    return matchCertificate(issuedName, doctype);
  }
  if (
    code === "ACADEMIC_MARKSHEET" ||
    requirementName.includes("academic marksheet")
  ) {
    if (isTenth(issuedName, doctype) || isTwelfth(issuedName, doctype)) {
      return "match";
    }
    if (isUnrelatedIdentity(issuedName, doctype)) return "mismatch";
    return "unknown";
  }
  if (code === "GOVERNMENT_ID" || requirementName === "aadhaar") {
    return matchAadhaar(issuedName, doctype);
  }
  return "unknown";
}

function matchTenth(issuedName: string, doctype: string): RequirementMatch {
  if (isTwelfth(issuedName, doctype) || isUnrelatedIdentity(issuedName, doctype)) {
    return "mismatch";
  }
  if (isTenth(issuedName, doctype)) return "match";
  if (issuedName.includes("certificate") && !issuedName.includes("marksheet")) {
    return "mismatch";
  }
  return "unknown";
}

function matchCertificate(issuedName: string, doctype: string): RequirementMatch {
  if (isUnrelatedIdentity(issuedName, doctype)) return "mismatch";
  if (
    issuedName.includes("marksheet") ||
    isTenth(issuedName, doctype) ||
    isTwelfth(issuedName, doctype)
  ) {
    return "mismatch";
  }
  if (
    issuedName.includes("certificate") ||
    doctype === "CERT" ||
    doctype.includes("CERTIFICATE")
  ) {
    return "match";
  }
  return "unknown";
}

function isTenth(name: string, doctype: string): boolean {
  if (doctype === "SSCER" || doctype === "SSMR") return true;
  return (
    name.includes("10th") ||
    name.includes("class x") ||
    name.includes("class 10") ||
    name.includes("secondary school marksheet")
  );
}

function isTwelfth(name: string, doctype: string): boolean {
  if (doctype === "HSCER" || doctype === "HSMR" || doctype === "SSCMR") {
    return true;
  }
  return (
    name.includes("12th") ||
    name.includes("class xii") ||
    name.includes("class 12") ||
    name.includes("higher secondary")
  );
}

function matchAadhaar(issuedName: string, doctype: string): RequirementMatch {
  if (isAadhaar(issuedName, doctype)) return "match";
  if (
    isTenth(issuedName, doctype) ||
    isTwelfth(issuedName, doctype) ||
    doctype === "PANCR" ||
    issuedName.includes("pan")
  ) {
    return "mismatch";
  }
  return "unknown";
}

function isAadhaar(name: string, doctype: string): boolean {
  if (name.includes("aadhaar") || name.includes("aadhar")) return true;
  return doctype === "ADHAR" || doctype.includes("AADHAAR");
}

function isUnrelatedIdentity(name: string, doctype: string): boolean {
  if (doctype === "ADHAR" || doctype === "PANCR" || doctype === "DRVLC") {
    return true;
  }
  return name.includes("aadhaar") || name.includes("pan card");
}

function normalizeCode(value: string): string {
  return value
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
}

function normalizeText(value: string): string {
  return value.trim().toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ");
}
