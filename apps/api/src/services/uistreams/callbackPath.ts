import { env } from "../../config/env.js";

const CALLBACK_BASE = "/api/digilocker/uistreams/callback";

/**
 * Public vendor webhook path. When DIGILOCKER_UISTREAMS_CALLBACK_INGRESS_TOKEN
 * is set, the token is embedded in the URL Decentro POSTs to (callback_url),
 * so forge protection works without undocumented vendor auth headers.
 */
export function getUistreamsVendorCallbackPath(): string {
  const token = env.DIGILOCKER_UISTREAMS_CALLBACK_INGRESS_TOKEN;
  if (!token) {
    return CALLBACK_BASE;
  }
  return `${CALLBACK_BASE}/${token}`;
}

export function isUistreamsVendorCallbackPath(urlPath: string): boolean {
  return urlPath === getUistreamsVendorCallbackPath();
}

/** Redact ingress token (or any callback path suffix) before logging / 404 text. */
export function redactUistreamsCallbackPathForLogs(urlPath: string): string {
  const prefix = `${CALLBACK_BASE}/`;
  if (urlPath === CALLBACK_BASE) {
    return urlPath;
  }
  if (urlPath.startsWith(prefix)) {
    // Redact whatever follows /callback/ — including wrong/stale tokens.
    const rest = urlPath.slice(prefix.length);
    const slash = rest.indexOf("/");
    const tail = slash >= 0 ? rest.slice(slash) : "";
    return `${prefix}<redacted>${tail}`;
  }
  const token = env.DIGILOCKER_UISTREAMS_CALLBACK_INGRESS_TOKEN;
  if (token && urlPath.includes(token)) {
    return urlPath.split(token).join("<redacted>");
  }
  return urlPath;
}

export function describeUistreamsCallbackForgeProtection(): {
  mode: "none" | "shared_secret" | "ingress_token" | "shared_secret+ingress_token";
  stagingSafe: boolean;
  note: string;
} {
  const secret = Boolean(env.DIGILOCKER_UISTREAMS_CALLBACK_SHARED_SECRET);
  const ingress = Boolean(env.DIGILOCKER_UISTREAMS_CALLBACK_INGRESS_TOKEN);
  if (secret && ingress) {
    return {
      mode: "shared_secret+ingress_token",
      stagingSafe: true,
      note: "Ingress token is effective via callback_url; shared-secret header remains PENDING Decentro confirmation.",
    };
  }
  if (ingress) {
    return {
      mode: "ingress_token",
      stagingSafe: true,
      note: "Forge protection relies on unguessable callback_url path Decentro POSTs to.",
    };
  }
  if (secret) {
    // Header auth is only effective if Decentro actually sends the header — unconfirmed.
    return {
      mode: "shared_secret",
      stagingSafe: false,
      note: "Shared-secret header alone is not staging-safe until Decentro confirms they send x-uistreams-callback-secret.",
    };
  }
  return {
    mode: "none",
    stagingSafe: false,
    note: "Public callback is forgeable by anyone who knows a valid initialDecentroTxnId.",
  };
}

/** True for webhook.site and its subdomains (external inbox — do not rewrite). */
function isWebhookSiteHostname(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === "webhook.site" || host.endsWith(".webhook.site");
}

/**
 * Align an absolute callback_url with the forge-protected webhook path when an
 * ingress token is configured (operators may set host-only or base-path URLs).
 * Always normalizes pathname to the vendor webhook path when a token is set,
 * including when the env value is origin-only (`https://host` → path `/`).
 *
 * Exception: Webhook.site URLs are returned unchanged (path, query, hash kept;
 * ingress token is never appended) so temporary inbox callbacks keep working.
 */
export function alignUistreamsCallbackUrl(callbackUrl: string): string {
  const token = env.DIGILOCKER_UISTREAMS_CALLBACK_INGRESS_TOKEN;
  try {
    const url = new URL(callbackUrl);
    if (isWebhookSiteHostname(url.hostname)) {
      return callbackUrl;
    }
    if (token) {
      url.pathname = getUistreamsVendorCallbackPath();
      url.search = "";
      url.hash = "";
    } else if (
      url.pathname === "/" ||
      url.pathname === "" ||
      url.pathname === CALLBACK_BASE
    ) {
      // Host-only / base path without ingress: still point at the public webhook route.
      url.pathname = CALLBACK_BASE;
      url.search = "";
      url.hash = "";
    }
    return url.toString();
  } catch {
    return callbackUrl;
  }
}
