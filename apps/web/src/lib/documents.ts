import type { UiDocument } from "./types";

export function normalizeMockDocuments(
  documents: Array<Record<string, unknown>> | undefined,
): UiDocument[] {
  return (documents || []).map((doc) => ({
    id: String(doc.id || ""),
    name: String(doc.name || "Document"),
    doctype: String(doc.doctype || "—"),
    issuer: String(doc.issuer || "—"),
    uri: typeof doc.uri === "string" ? doc.uri : undefined,
    fileUrn: typeof doc.uri === "string" ? doc.uri : undefined,
    mime: Array.isArray(doc.mime) ? doc.mime.map(String) : [],
    date: typeof doc.date === "string" ? doc.date : "",
    sourceLabel: typeof doc.mockLabel === "string" ? doc.mockLabel : "MOCK",
  }));
}

export function normalizeDigilockerDocuments(
  documents: Array<Record<string, unknown>> | undefined,
): UiDocument[] {
  return (documents || []).map((doc, index) => {
    const uri = typeof doc.uri === "string" ? doc.uri.trim() : "";
    const fileUrn =
      typeof doc.fileUrn === "string" && doc.fileUrn.trim()
        ? doc.fileUrn.trim()
        : uri || undefined;
    return {
      id: fileUrn || `doc-${index}`,
      name: typeof doc.name === "string" ? doc.name : "Issued document",
      doctype: typeof doc.doctype === "string" ? doc.doctype : "—",
      issuer: typeof doc.issuer === "string" ? doc.issuer : "—",
      uri: uri || undefined,
      fileUrn,
      mime: Array.isArray(doc.mime) ? doc.mime.map(String) : [],
      date: typeof doc.date === "string" ? doc.date : "",
      sourceLabel: "DigiLocker",
    };
  });
}

/** UIStreams callback document summaries (no Base64 / identity fields). */
export function normalizeUistreamsDocuments(
  documents: Array<Record<string, unknown>> | undefined,
): UiDocument[] {
  return (documents || []).map((doc, index) => {
    const id =
      (typeof doc.id === "string" && doc.id) ||
      (typeof doc.sourceKey === "string" && doc.sourceKey) ||
      `uis-doc-${index}`;
    return {
      id,
      name: typeof doc.name === "string" ? doc.name : "UIStreams document",
      doctype: typeof doc.doctype === "string" ? doc.doctype : "—",
      issuer: typeof doc.issuer === "string" ? doc.issuer : "—",
      uri: typeof doc.uri === "string" ? doc.uri : undefined,
      fileUrn: typeof doc.uri === "string" ? doc.uri : undefined,
      mime: Array.isArray(doc.mime) ? doc.mime.map(String) : [],
      date: "",
      sourceLabel: "UIStreams",
    };
  });
}
