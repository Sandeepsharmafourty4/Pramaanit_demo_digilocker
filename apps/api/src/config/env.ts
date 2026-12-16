import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { z } from "zod";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const apiRoot = path.resolve(__dirname, "../..");
const repoRoot = path.resolve(apiRoot, "../..");

/**
 * `npm test` must not inherit a developer machine's live Decentro flag or a
 * real UIStreams ingress token. Node's test runner sets NODE_TEST_CONTEXT.
 * These assignments happen before dotenv so a local .env cannot turn them back on.
 * The .env files themselves are not modified. The ingress value is a dummy, not a credential.
 */
if (process.env.NODE_TEST_CONTEXT) {
  process.env.DECENTRO_LIVE_CALLS_ENABLED = "false";
  process.env.PRAMAANIT_DOCUMENT_API_ENABLED = "false";
  process.env.DIGILOCKER_UISTREAMS_CALLBACK_INGRESS_TOKEN =
    "test-only-uistreams-ingress-token";
}

dotenv.config({ path: path.join(apiRoot, ".env") });
dotenv.config({ path: path.join(repoRoot, ".env") });

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(3010),
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info"),
  DECENTRO_BASE_URL: z.string().url(),
  DECENTRO_CLIENT_ID: z.string().min(1),
  DECENTRO_CLIENT_SECRET: z.string().min(1),
  DIGILOCKER_REDIRECT_URL: z.string().url(),
  DEFAULT_CONSENT: z
    .string()
    .default("true")
    .transform((value) => value.toLowerCase() === "true"),
  DEFAULT_CONSENT_PURPOSE: z.string().min(20).max(50),
  /**
   * Must remain false until DigiLocker sandbox testing succeeds.
   * UI demos use /api/mock and do not require this flag.
   */
  DECENTRO_LIVE_CALLS_ENABLED: z
    .string()
    .default("false")
    .transform((value) => value.toLowerCase() === "true"),
  /** Max Decentro HTTP response body size (bytes) before JSON parse. Default 10 MiB. */
  DECENTRO_MAX_RESPONSE_BYTES: z.coerce
    .number()
    .int()
    .positive()
    .default(10 * 1024 * 1024),
  /** Max decoded DigiLocker file size (bytes). Default 10 MiB. */
  DECENTRO_MAX_DECODED_FILE_BYTES: z.coerce
    .number()
    .int()
    .positive()
    .default(10 * 1024 * 1024),
  /**
   * Shared secret for DigiLocker POC API auth (Bearer token).
   * Not a Decentro credential. Required for /api/digilocker/* except health.
   */
  POC_API_ACCESS_TOKEN: z
    .string()
    .min(16, "POC_API_ACCESS_TOKEN must be at least 16 characters"),
  /** In-memory DigiLocker flow session TTL (ms). Default 30 minutes. */
  DIGILOCKER_SESSION_TTL_MS: z.coerce
    .number()
    .int()
    .positive()
    .default(30 * 60 * 1000),
  /**
   * Optional verified DigiLocker redirect query parameter name that maps to
   * Decentro digilocker_code. Unset/empty by default — never invent names.
   * Configure only after EXT-3/EXT-4 evidence (Task 5b).
   */
  DIGILOCKER_CALLBACK_CODE_QUERY_PARAM: z
    .string()
    .optional()
    .transform((value) => {
      if (value === undefined) {
        return undefined;
      }
      const trimmed = value.trim();
      return trimmed.length > 0 ? trimmed : undefined;
    }),
  /**
   * Atomic UIStreams feature flag — separate from Classic live gate.
   * Default false until owner enablement (POC-D14 / UIS-W2).
   */
  DECENTRO_UISTREAMS_ENABLED: z
    .string()
    .default("false")
    .transform((value) => value.toLowerCase() === "true"),
  /**
   * Public origin or full URL for Atomic UIStreams callback_url.
   * Host-only values are fine — initiate aligns pathname (+ ingress token) before Decentro.
   * Empty / whitespace → unset.
   */
  DIGILOCKER_UISTREAMS_CALLBACK_URL: z
    .string()
    .optional()
    .transform((value) => {
      if (value === undefined) return undefined;
      const trimmed = value.trim();
      return trimmed.length > 0 ? trimmed : undefined;
    })
    .pipe(z.string().url().optional()),
  /** Browser redirect_url for UIStreams; falls back to DIGILOCKER_REDIRECT_URL when unset. */
  DIGILOCKER_UISTREAMS_REDIRECT_URL: z
    .string()
    .optional()
    .transform((value) => {
      if (value === undefined) return undefined;
      const trimmed = value.trim();
      return trimmed.length > 0 ? trimmed : undefined;
    })
    .pipe(z.string().url().optional()),
  /** Default Atomic `uistream` identifier — catalogue PENDING VENDOR CONFIRMATION. */
  DIGILOCKER_UISTREAMS_ID: z.string().min(1).optional(),
  /** Default `purpose` for UIStreams; falls back to DEFAULT_CONSENT_PURPOSE when unset. */
  DIGILOCKER_UISTREAMS_PURPOSE: z.string().min(1).optional(),
  /**
   * Optional shared secret for vendor UIStreams callbacks.
   * Auth method is not documented by Decentro for Atomic UIStreams — when set,
   * require header x-uistreams-callback-secret. When unset, correlation-only.
   */
  DIGILOCKER_UISTREAMS_CALLBACK_SHARED_SECRET: z
    .string()
    .optional()
    .transform((value) => {
      if (value === undefined) {
        return undefined;
      }
      const trimmed = value.trim();
      return trimmed.length > 0 ? trimmed : undefined;
    }),
  /**
   * High-entropy token embedded in callback_url path Decentro POSTs to.
   * Preferred forge protection when Decentro cannot send custom auth headers.
   * Example path: /api/digilocker/uistreams/callback/<token>
   */
  DIGILOCKER_UISTREAMS_CALLBACK_INGRESS_TOKEN: z
    .string()
    .optional()
    .transform((value) => {
      if (value === undefined) {
        return undefined;
      }
      const trimmed = value.trim();
      return trimmed.length > 0 ? trimmed : undefined;
    }),
  /** Max inbound vendor callback JSON body size (bytes). Default 15 MiB for Base64 docs. */
  DIGILOCKER_UISTREAMS_CALLBACK_MAX_BYTES: z.coerce
    .number()
    .int()
    .positive()
    .default(15 * 1024 * 1024),
  /**
   * When true, vendor callbacks with no matching in-process session are buffered
   * (so an allowlisted public host can later hand them to the initiate process).
   * Enable on the public webhook host (e.g. Render). Keep false on pure local unless testing.
   */
  DIGILOCKER_UISTREAMS_BUFFER_ORPHAN_CALLBACKS: z
    .string()
    .default("false")
    .transform((value) => value.toLowerCase() === "true"),
  /** TTL for orphaned callback payloads (ms). Default 20 minutes. */
  DIGILOCKER_UISTREAMS_ORPHAN_CALLBACK_TTL_MS: z.coerce
    .number()
    .int()
    .positive()
    .default(20 * 60 * 1000),
  /** Cap concurrent orphan buffers (DoS guard). Default 32. */
  DIGILOCKER_UISTREAMS_ORPHAN_CALLBACK_MAX_ENTRIES: z.coerce
    .number()
    .int()
    .positive()
    .default(32),
  /**
   * Local-dev only: origin of the allowlisted public API that buffers Decentro
   * webhooks (e.g. https://pramaanit-demo-digilocker.onrender.com). When set,
   * status polling claims buffered callbacks into the local session store.
   * Empty → disabled. Never put secrets in this URL.
   */
  DIGILOCKER_UISTREAMS_CALLBACK_RELAY_ORIGIN: z
    .string()
    .optional()
    .transform((value) => {
      if (value === undefined) return undefined;
      const trimmed = value.trim();
      return trimmed.length > 0 ? trimmed : undefined;
    })
    .pipe(z.string().url().optional()),
  /**
   * Optional FLOW-07 student document API. Default off.
   * The reference Pramaanit document service is local-test only — this flag
   * does not enable production submission.
   */
  PRAMAANIT_DOCUMENT_API_ENABLED: z
    .string()
    .default("false")
    .transform((value) => value.toLowerCase() === "true"),
  PRAMAANIT_API_BASE_URL: z
    .string()
    .optional()
    .transform((value) => {
      if (value === undefined) return undefined;
      const trimmed = value.trim().replace(/\/$/, "");
      return trimmed.length > 0 ? trimmed : undefined;
    })
    .pipe(z.string().url().optional()),
  /** Server-only student bearer. Never send this to the browser. */
  PRAMAANIT_STUDENT_BEARER: z
    .string()
    .optional()
    .transform((value) => {
      if (value === undefined) return undefined;
      const trimmed = value.trim();
      return trimmed.length > 0 ? trimmed : undefined;
    }),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const details = parsed.error.issues
    .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
    .join("; ");
  throw new Error(`Invalid environment configuration: ${details}`);
}

export const env = parsed.data;

export type AppEnv = typeof env;
