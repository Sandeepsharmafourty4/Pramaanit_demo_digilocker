/**
 * Writes the exact UIStreams callback_url (with ingress token) to a local-only
 * markdown file for Decentro support. Never prints the full URL to stdout.
 */
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { resolve } from "node:path";

function loadEnv(path) {
  const vars = {};
  if (!existsSync(path)) return vars;
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq < 0) continue;
    vars[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
  }
  return vars;
}

const api = loadEnv(resolve(process.cwd(), "apps/api/.env"));
const web = loadEnv(resolve(process.cwd(), "apps/web/.env.local"));
const token = api.DIGILOCKER_UISTREAMS_CALLBACK_INGRESS_TOKEN || "";
const base = (api.DIGILOCKER_UISTREAMS_CALLBACK_URL || "").replace(/\/$/, "");
if (!base || !token) {
  console.error(
    JSON.stringify({
      ok: false,
      error: "Missing DIGILOCKER_UISTREAMS_CALLBACK_URL or INGRESS_TOKEN",
    }),
  );
  process.exit(1);
}

const origin = new URL(base).origin;
const full = `${origin}/api/digilocker/uistreams/callback/${token}`;
const outDir = resolve(process.cwd(), "docs/readiness/local");
mkdirSync(outDir, { recursive: true });
const outFile = resolve(outDir, "DECENTRO_UISTREAMS_CALLBACK_ALLOWLIST.md");

const doc = `# Decentro callback allowlist request (LOCAL ONLY — do not commit)

Generated: ${new Date().toISOString()}

## Exact Atomic UIStreams callback_url to allowlist

\`\`\`
${full}
\`\`\`

## Notes for Decentro Support

- Environment: **staging** (\`in.staging.decentro.tech\`)
- Product: Atomic DigiLocker UIStreams (\`POST /v2/kyc/workflows/uistream\`)
- Current rejection: HTTP 422, \`responseKey=error_callback_url\`, \`responseCode=E00009\`
- Please allowlist the exact HTTPS callback URL above so Decentro can POST session results.
- Method: **POST**, \`Content-Type: application/json\`.
- This path includes an unguessable ingress segment for forge protection.
- This is **not** the Classic DigiLocker browser return URL and **not** any legacy \`/api/decentro/callback\` route.

## Separate routes (do not confuse)

| Flow | URL |
|---|---|
| Classic DigiLocker browser return (local POC) | \`http://localhost:3001/digilocker/callback\` |
| Historical Aadhaar-style callback (other product) | \`https://produce-tannery-legume.ngrok-free.dev/api/decentro/callback\` |
| Atomic UIStreams webhook (this request) | exact fenced URL above |

## Suggested email

**Subject:** Staging UIStreams callback_url allowlist — error_callback_url E00009

Hi Decentro Team,

We are integrating Atomic DigiLocker UIStreams against staging
(\`https://in.staging.decentro.tech/v2/kyc/workflows/uistream\`).

Initiate currently returns HTTP 422 with \`responseKey=error_callback_url\` /
\`responseCode=E00009\` asking us to configure the callback URL.

Please allowlist the following staging callback URL for our client credentials:

${full}

Thank you.
`;

writeFileSync(outFile, doc, { encoding: "utf8", mode: 0o600 });

const apiTok = api.POC_API_ACCESS_TOKEN || "";
const webTok = web.POC_API_ACCESS_TOKEN || "";

console.log(
  JSON.stringify(
    {
      ok: true,
      allowlistDoc: "docs/readiness/local/DECENTRO_UISTREAMS_CALLBACK_ALLOWLIST.md",
      callbackHost: origin,
      callbackPathTemplate: "/api/digilocker/uistreams/callback/<ingress-token>",
      fullUrlLength: full.length,
      fullUrlSha256_12: createHash("sha256").update(full).digest("hex").slice(0, 12),
      pocTokensMatch: Boolean(apiTok) && apiTok === webTok,
      note: "Full allowlist URL written to local file only — not printed here.",
    },
    null,
    2,
  ),
);
