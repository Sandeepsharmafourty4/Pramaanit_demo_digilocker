/**
 * Generate a secure POC_API_ACCESS_TOKEN and set the same value in
 * apps/api/.env and apps/web/.env.local. Never prints the token.
 *
 * Usage: node scripts/set-poc-api-access-token.mjs
 */
import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { mkdirSync } from "node:fs";

const API_ENV = resolve(process.cwd(), "apps/api/.env");
const WEB_ENV = resolve(process.cwd(), "apps/web/.env.local");
const TOKEN_KEY = "POC_API_ACCESS_TOKEN";
const FLAG_KEY = "DECENTRO_UISTREAMS_ENABLED";

function readEnv(path) {
  if (!existsSync(path)) {
    return "";
  }
  let text = readFileSync(path, "utf8");
  if (text.length > 0 && !text.endsWith("\n")) {
    text += "\n";
  }
  return text;
}

function upsertLine(source, key, value) {
  const re = new RegExp(`^${key}=.*$`, "m");
  const line = `${key}=${value}`;
  if (re.test(source)) {
    return source.replace(re, line);
  }
  return `${source}${source.endsWith("\n") || source.length === 0 ? "" : "\n"}${line}\n`;
}

function readKey(path, key) {
  if (!existsSync(path)) {
    return null;
  }
  const m = readFileSync(path, "utf8").match(new RegExp(`^${key}=(.*)$`, "m"));
  return m ? m[1].trim() : null;
}

function summarize(value) {
  if (value === null) {
    return { set: false };
  }
  return {
    set: true,
    nonEmpty: value.length > 0,
    length: value.length,
    looksPlaceholder: /PLACEHOLDER|change-me|example/i.test(value),
    sha256_12: createHash("sha256").update(value, "utf8").digest("hex").slice(0, 12),
    meetsMinLength: value.length >= 16,
  };
}

if (!existsSync(API_ENV)) {
  console.error(
    JSON.stringify({
      ok: false,
      error: "apps/api/.env missing",
    }),
  );
  process.exit(1);
}

const token = randomBytes(32).toString("base64url");

let apiText = readEnv(API_ENV);
apiText = upsertLine(apiText, TOKEN_KEY, token);
apiText = upsertLine(apiText, FLAG_KEY, "false");
writeFileSync(API_ENV, apiText, { encoding: "utf8", mode: 0o600 });

mkdirSync(dirname(WEB_ENV), { recursive: true });
let webText = readEnv(WEB_ENV);
if (!webText.trim()) {
  webText =
    "# Local Next.js DigiLocker proxy env — never commit secrets.\n" +
    "# Must match apps/api POC_API_ACCESS_TOKEN.\n";
}
webText = upsertLine(webText, TOKEN_KEY, token);
writeFileSync(WEB_ENV, webText, { encoding: "utf8", mode: 0o600 });

const apiToken = readKey(API_ENV, TOKEN_KEY);
const webToken = readKey(WEB_ENV, TOKEN_KEY);
const flag = readKey(API_ENV, FLAG_KEY);
const apiSummary = summarize(apiToken);
const webSummary = summarize(webToken);

console.log(
  JSON.stringify(
    {
      ok: true,
      configured: Boolean(apiSummary.set && webSummary.set),
      match: Boolean(
        apiToken !== null &&
          webToken !== null &&
          apiToken.length > 0 &&
          apiToken === webToken,
      ),
      api: { file: "apps/api/.env", ...apiSummary },
      web: { file: "apps/web/.env.local", ...webSummary },
      featureFlag: {
        key: FLAG_KEY,
        value: flag,
        keptDisabled: String(flag).toLowerCase() === "false",
      },
      note: "Token value intentionally omitted; match verified by direct equality without printing.",
    },
    null,
    2,
  ),
);
