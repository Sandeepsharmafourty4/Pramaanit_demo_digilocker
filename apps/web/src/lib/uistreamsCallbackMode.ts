/**
 * Detect Atomic UIStreams browser return vs Classic DigiLocker callback.
 * Pure helpers — safe to unit-test without React.
 */

export function readCallbackResponseKey(search: string): string {
  const raw = search.startsWith("?") ? search.slice(1) : search;
  if (!raw) {
    return "";
  }
  try {
    const params = new URLSearchParams(raw);
    return (
      params.get("response_key") ||
      params.get("responseKey") ||
      ""
    ).trim();
  } catch {
    return "";
  }
}

/**
 * True when the SPA `/digilocker/callback` return should use UIStreams status
 * (never Classic GET /api/digilocker/callback).
 */
export function isUistreamsCallbackReturn(input: {
  modeStorage: string | null | undefined;
  restoredApiMode?: string | null;
  search?: string;
}): boolean {
  if (input.modeStorage === "uistreams") {
    return true;
  }
  if (input.restoredApiMode === "uistreams") {
    return true;
  }
  const responseKey = readCallbackResponseKey(input.search || "");
  return responseKey.startsWith("success_uistream_");
}
