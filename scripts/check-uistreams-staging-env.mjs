/**
 * Summarize UIStreams staging env readiness without printing secret values.
 * Run: node scripts/check-uistreams-staging-env.mjs
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

function loadEnvFile(path) {
  const vars = {};
  if (!existsSync(path)) {
    return { exists: false, vars };
  }
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq < 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1);
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    vars[key] = value;
  }
  return { exists: true, vars };
}

function summarizeValue(key, raw) {
  if (raw === undefined) {
    return { set: false };
  }
  const trimmed = String(raw).trim();
  const info = {
    set: true,
    nonEmpty: trimmed.length > 0,
    length: trimmed.length,
    looksPlaceholder: /PLACEHOLDER|change-me|example\.invalid/i.test(trimmed),
  };
  if (/^(true|1|yes)$/i.test(trimmed)) info.bool = true;
  if (/^(false|0|no)$/i.test(trimmed)) info.bool = false;
  if (
    /URL|REDIRECT|CALLBACK/.test(key) &&
    !key.includes("TOKEN") &&
    !key.includes("SECRET") &&
    trimmed
  ) {
    try {
      const url = new URL(trimmed);
      info.protocol = url.protocol;
      info.host = url.host;
      info.pathname = url.pathname;
      info.isLocalhost = /^(localhost|127\.0\.0\.1)(:|$)/i.test(url.host);
      info.isHttps = url.protocol === "https:";
    } catch {
      info.urlParseError = true;
    }
  }
  if (key === "DECENTRO_BASE_URL") {
    info.isStagingHost = /staging\.decentro\.tech/i.test(trimmed);
    info.isProductionHost = /^https?:\/\/in\.decentro\.tech\/?$/i.test(trimmed);
  }
  if (key.includes("PURPOSE") || key === "DEFAULT_CONSENT_PURPOSE") {
    info.charCount = trimmed.length;
    info.meetsPurposeMin21 = trimmed.length > 20;
  }
  if (key === "DIGILOCKER_UISTREAMS_CALLBACK_INGRESS_TOKEN") {
    info.entropyHintOk = trimmed.length >= 24 && !info.looksPlaceholder;
  }
  return info;
}

const KEYS = [
  "DECENTRO_BASE_URL",
  "DECENTRO_CLIENT_ID",
  "DECENTRO_CLIENT_SECRET",
  "DECENTRO_LIVE_CALLS_ENABLED",
  "DECENTRO_UISTREAMS_ENABLED",
  "DIGILOCKER_UISTREAMS_CALLBACK_URL",
  "DIGILOCKER_UISTREAMS_REDIRECT_URL",
  "DIGILOCKER_REDIRECT_URL",
  "DIGILOCKER_UISTREAMS_ID",
  "DIGILOCKER_UISTREAMS_PURPOSE",
  "DEFAULT_CONSENT_PURPOSE",
  "DIGILOCKER_UISTREAMS_CALLBACK_INGRESS_TOKEN",
  "DIGILOCKER_UISTREAMS_CALLBACK_SHARED_SECRET",
  "POC_API_ACCESS_TOKEN",
  "PORT",
  "POC_API_BASE_URL",
];

const root = process.cwd();
const files = [
  "apps/api/.env",
  ".env",
  "apps/web/.env.local",
  "apps/web/.env",
];

const report = { files: {}, summaries: {} };
for (const rel of files) {
  const loaded = loadEnvFile(resolve(root, rel));
  report.files[rel] = loaded.exists;
  if (!loaded.exists) continue;
  const rows = {};
  for (const key of KEYS) {
    rows[key] = summarizeValue(key, loaded.vars[key]);
  }
  report.summaries[rel] = rows;
}

const blockers = [];
const api = report.summaries["apps/api/.env"];
if (!api) {
  blockers.push("Missing apps/api/.env");
} else {
  if (!api.DECENTRO_BASE_URL?.isStagingHost) {
    blockers.push("DECENTRO_BASE_URL must be https://in.staging.decentro.tech");
  }
  if (api.DECENTRO_BASE_URL?.isProductionHost) {
    blockers.push("DECENTRO_BASE_URL points at production — forbidden for this test");
  }
  if (!api.DECENTRO_CLIENT_ID?.nonEmpty || api.DECENTRO_CLIENT_ID?.looksPlaceholder) {
    blockers.push("DECENTRO_CLIENT_ID missing or placeholder");
  }
  if (
    !api.DECENTRO_CLIENT_SECRET?.nonEmpty ||
    api.DECENTRO_CLIENT_SECRET?.looksPlaceholder
  ) {
    blockers.push("DECENTRO_CLIENT_SECRET missing or placeholder");
  }
  if (api.DECENTRO_UISTREAMS_ENABLED?.bool !== true) {
    blockers.push("DECENTRO_UISTREAMS_ENABLED is not true (leave false until explicit go)");
  }
  if (!api.DIGILOCKER_UISTREAMS_CALLBACK_URL?.set) {
    blockers.push("DIGILOCKER_UISTREAMS_CALLBACK_URL unset");
  } else if (!api.DIGILOCKER_UISTREAMS_CALLBACK_URL.isHttps) {
    blockers.push("DIGILOCKER_UISTREAMS_CALLBACK_URL must be HTTPS for Decentro staging");
  } else if (api.DIGILOCKER_UISTREAMS_CALLBACK_URL.isLocalhost) {
    blockers.push("DIGILOCKER_UISTREAMS_CALLBACK_URL is localhost — Decentro cannot reach it");
  }
  if (!api.DIGILOCKER_UISTREAMS_CALLBACK_INGRESS_TOKEN?.entropyHintOk) {
    blockers.push(
      "DIGILOCKER_UISTREAMS_CALLBACK_INGRESS_TOKEN missing or too short (<24) — required before exposing webhook",
    );
  }
  if (!api.DIGILOCKER_UISTREAMS_ID?.nonEmpty) {
    blockers.push("DIGILOCKER_UISTREAMS_ID unset");
  }
  const purpose =
    api.DIGILOCKER_UISTREAMS_PURPOSE?.nonEmpty
      ? api.DIGILOCKER_UISTREAMS_PURPOSE
      : api.DEFAULT_CONSENT_PURPOSE;
  if (!purpose?.meetsPurposeMin21) {
    blockers.push("purpose must be >20 characters (DIGILOCKER_UISTREAMS_PURPOSE or DEFAULT_CONSENT_PURPOSE)");
  }
  const redirect =
    api.DIGILOCKER_UISTREAMS_REDIRECT_URL?.set
      ? api.DIGILOCKER_UISTREAMS_REDIRECT_URL
      : api.DIGILOCKER_REDIRECT_URL;
  if (!redirect?.nonEmpty) {
    blockers.push("redirect URL unset (DIGILOCKER_UISTREAMS_REDIRECT_URL or DIGILOCKER_REDIRECT_URL)");
  }
  if (!api.POC_API_ACCESS_TOKEN?.nonEmpty || api.POC_API_ACCESS_TOKEN?.looksPlaceholder) {
    blockers.push("POC_API_ACCESS_TOKEN missing or placeholder");
  }
}

report.blockers = blockers;
report.note =
  "Secrets are never printed. DECENTRO_UISTREAMS_ENABLED=false is expected until you explicitly approve the live test.";
console.log(JSON.stringify(report, null, 2));
