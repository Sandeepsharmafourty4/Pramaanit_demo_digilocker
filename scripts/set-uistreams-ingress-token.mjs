/**
 * Generate a 32-byte ingress token and upsert into apps/api/.env only.
 * Never prints the token value.
 *
 * Usage: node scripts/set-uistreams-ingress-token.mjs
 */
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const ENV_PATH = resolve(process.cwd(), "apps/api/.env");
const TOKEN_KEY = "DIGILOCKER_UISTREAMS_CALLBACK_INGRESS_TOKEN";
/** Optional: pass --keep-flag to avoid forcing DECENTRO_UISTREAMS_ENABLED=false. */
const FLAG_KEY = "DECENTRO_UISTREAMS_ENABLED";
const keepFlag = process.argv.includes("--keep-flag");

if (!existsSync(ENV_PATH)) {
  console.error(
    JSON.stringify({
      ok: false,
      error: "apps/api/.env missing — create it from .env.example first",
    }),
  );
  process.exit(1);
}

const token = randomBytes(32).toString("base64url");
let text = readFileSync(ENV_PATH, "utf8");
if (!text.endsWith("\n") && text.length > 0) {
  text += "\n";
}

function upsertLine(source, key, value) {
  const re = new RegExp(`^${key}=.*$`, "m");
  const line = `${key}=${value}`;
  if (re.test(source)) {
    return source.replace(re, line);
  }
  return `${source}${source.endsWith("\n") ? "" : "\n"}${line}\n`;
}

text = upsertLine(text, TOKEN_KEY, token);
if (!keepFlag) {
  text = upsertLine(text, FLAG_KEY, "false");
}

writeFileSync(ENV_PATH, text, { encoding: "utf8", mode: 0o600 });

// Post-write verification without revealing secrets
const verify = readFileSync(ENV_PATH, "utf8");
const tokenMatch = verify.match(
  new RegExp(`^${TOKEN_KEY}=(.+)$`, "m"),
);
const flagMatch = verify.match(new RegExp(`^${FLAG_KEY}=(.+)$`, "m"));
const storedToken = tokenMatch?.[1]?.trim() ?? "";
const storedFlag = flagMatch?.[1]?.trim() ?? "";

console.log(
  JSON.stringify(
    {
      ok: true,
      envFile: "apps/api/.env",
      token: {
        key: TOKEN_KEY,
        set: storedToken.length > 0,
        byteSource: "crypto.randomBytes(32)",
        encoding: "base64url",
        charLength: storedToken.length,
        entropyHintOk: storedToken.length >= 43,
      },
      featureFlag: {
        key: FLAG_KEY,
        value: storedFlag || "(unset)",
        forcedDisabled: !keepFlag,
        currentlyEnabled: storedFlag.toLowerCase() === "true",
      },
      note: "Token value intentionally omitted from output. Re-register callback_url with Decentro after rotation.",
    },
    null,
    2,
  ),
);
