/**
 * One-shot staging diagnose for UIStreams initiate 422.
 * Uses apps/api/.env; never prints credentials, tokens, or full URLs with secrets.
 * Does perform ONE live Decentro staging POST.
 */
import { createHash, randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

function loadEnv(path) {
  const vars = {};
  if (!existsSync(path)) return vars;
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const i = t.indexOf("=");
    if (i < 0) continue;
    vars[t.slice(0, i).trim()] = t.slice(i + 1).trim();
  }
  return vars;
}

function safeUrl(raw, ingress) {
  try {
    const u = new URL(raw);
    if (ingress) {
      u.pathname = `/api/digilocker/uistreams/callback/${ingress}`;
    }
    return {
      protocol: u.protocol,
      host: u.host,
      pathnameTemplate: u.pathname.includes("/callback/")
        ? "/api/digilocker/uistreams/callback/<ingress-token>"
        : u.pathname,
      isHttps: u.protocol === "https:",
      isLocalhost: /^(localhost|127\.0\.0\.1)/i.test(u.host),
      fullForRequest: u.toString(),
    };
  } catch {
    return null;
  }
}

const env = loadEnv(resolve(process.cwd(), "apps/api/.env"));
const baseUrl = (env.DECENTRO_BASE_URL || "").replace(/\/+$/, "");
const clientId = env.DECENTRO_CLIENT_ID;
const clientSecret = env.DECENTRO_CLIENT_SECRET;
const purpose =
  env.DIGILOCKER_UISTREAMS_PURPOSE || env.DEFAULT_CONSENT_PURPOSE || "";
const uistream = env.DIGILOCKER_UISTREAMS_ID || "";
const ingress = env.DIGILOCKER_UISTREAMS_CALLBACK_INGRESS_TOKEN || "";
const callbackMeta = safeUrl(
  env.DIGILOCKER_UISTREAMS_CALLBACK_URL || "",
  ingress || undefined,
);
const redirectMeta = safeUrl(
  env.DIGILOCKER_UISTREAMS_REDIRECT_URL || env.DIGILOCKER_REDIRECT_URL || "",
);

if (!baseUrl.includes("staging.decentro.tech")) {
  console.error(
    JSON.stringify({
      ok: false,
      error: "Refusing diagnose: DECENTRO_BASE_URL is not staging",
    }),
  );
  process.exit(1);
}

const body = {
  reference_id: randomUUID(),
  consent: true,
  purpose,
  callback_url: callbackMeta?.fullForRequest,
  redirect_url: redirectMeta?.fullForRequest,
  uistream,
  skip_survey: true,
};

console.log(
  JSON.stringify(
    {
      phase: "request_shape",
      endpoint: `${baseUrl}/v2/kyc/workflows/uistream`,
      headersPresent: {
        content_type: true,
        client_id: Boolean(clientId),
        client_secret: Boolean(clientSecret),
        accept: true,
      },
      body: {
        reference_id_length: body.reference_id.length,
        consent: body.consent,
        purposeLength: purpose.length,
        purposeExceeds20: purpose.length > 20,
        uistream,
        skip_survey: true,
        callback: callbackMeta
          ? {
              protocol: callbackMeta.protocol,
              host: callbackMeta.host,
              pathnameTemplate: callbackMeta.pathnameTemplate,
              isHttps: callbackMeta.isHttps,
            }
          : null,
        redirect: redirectMeta
          ? {
              protocol: redirectMeta.protocol,
              host: redirectMeta.host,
              pathnameTemplate: redirectMeta.pathnameTemplate,
              isHttps: redirectMeta.isHttps,
              isLocalhost: redirectMeta.isLocalhost,
            }
          : null,
      },
    },
    null,
    2,
  ),
);

const response = await fetch(`${baseUrl}/v2/kyc/workflows/uistream`, {
  method: "POST",
  headers: {
    accept: "application/json",
    "content-type": "application/json",
    client_id: clientId,
    client_secret: clientSecret,
  },
  body: JSON.stringify(body),
});

const text = await response.text();
let parsed = null;
try {
  parsed = text ? JSON.parse(text) : null;
} catch {
  parsed = null;
}

const safe = {
  phase: "response",
  httpStatus: response.status,
  contentType: response.headers.get("content-type"),
  bodyByteLength: Buffer.byteLength(text, "utf8"),
  message:
    parsed && typeof parsed.message === "string" ? parsed.message : undefined,
  responseKey:
    parsed && typeof parsed.responseKey === "string"
      ? parsed.responseKey
      : undefined,
  response_key:
    parsed && typeof parsed.response_key === "string"
      ? parsed.response_key
      : undefined,
  responseCode:
    parsed && typeof parsed.responseCode === "string"
      ? parsed.responseCode
      : undefined,
  status: parsed && typeof parsed.status === "string" ? parsed.status : undefined,
  topLevelKeys:
    parsed && typeof parsed === "object" && parsed
      ? Object.keys(parsed)
      : [],
  hasDataUrl: Boolean(parsed?.data?.url),
  decentroTxnIdHash:
    typeof parsed?.decentroTxnId === "string"
      ? createHash("sha256")
          .update(parsed.decentroTxnId)
          .digest("hex")
          .slice(0, 12)
      : undefined,
};

console.log(JSON.stringify(safe, null, 2));

// If still failing, try documented HTTPS redirect default shape (no localhost)
if (response.status === 422 && redirectMeta?.isLocalhost) {
  const altBody = {
    ...body,
    reference_id: randomUUID(),
    redirect_url: "https://decentro.tech",
  };
  const alt = await fetch(`${baseUrl}/v2/kyc/workflows/uistream`, {
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/json",
      client_id: clientId,
      client_secret: clientSecret,
    },
    body: JSON.stringify(altBody),
  });
  const altText = await alt.text();
  let altParsed = null;
  try {
    altParsed = altText ? JSON.parse(altText) : null;
  } catch {
    altParsed = null;
  }
  console.log(
    JSON.stringify(
      {
        phase: "response_with_https_redirect_control",
        httpStatus: alt.status,
        message:
          altParsed && typeof altParsed.message === "string"
            ? altParsed.message
            : undefined,
        responseKey:
          altParsed && typeof altParsed.responseKey === "string"
            ? altParsed.responseKey
            : undefined,
        response_key:
          altParsed && typeof altParsed.response_key === "string"
            ? altParsed.response_key
            : undefined,
        responseCode:
          altParsed && typeof altParsed.responseCode === "string"
            ? altParsed.responseCode
            : undefined,
        hasDataUrl: Boolean(altParsed?.data?.url),
      },
      null,
      2,
    ),
  );
}
