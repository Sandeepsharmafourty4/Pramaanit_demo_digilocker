# Render Staging — DigiLocker Atomic UIStreams E2E

| Service | URL |
|---------|-----|
| Backend API | https://pramaanit-demo-digilocker.onrender.com |
| Frontend (Next.js) | https://pramaanit-demo-digilocker-1.onrender.com |
| Vendor UIStreams callback (S2S) | https://pramaanit-demo-digilocker.onrender.com/api/digilocker/uistreams/callback |
| Browser redirect | https://pramaanit-demo-digilocker-1.onrender.com/digilocker/callback |
| Decentro staging | https://in.staging.decentro.tech |

Templates (placeholders only — never commit filled secrets):

- `apps/api/.env.render.staging.example`
- `apps/web/.env.render.staging.example`

---

## Target architecture (Render-only E2E)

```text
Browser → Render FE → Render API (initiate + in-memory session)
                → Decentro staging (data.url / Meri Pehchaan)
User shares docs → Decentro POST callback_url → same Render API process
Browser redirect → Render FE /digilocker/callback → status poll → same Render API
```

| Concern | Setting |
|---------|---------|
| Initiate host | Render API |
| Webhook host | Render API (allowlisted `callback_url`) |
| Status / documents | Same Render API in-memory session |
| Orphan buffer | **Off** (`DIGILOCKER_UISTREAMS_BUFFER_ORPHAN_CALLBACKS=false`) |
| Callback relay | **Unset** (not needed when initiate + webhook share Render) |
| ngrok | Not used |

Browser `redirect_url` is **not** the document webhook. Documents arrive only via S2S `callback_url`.

---

## Backend environment (Render API service)

Confirm in dashboard (do not assume values match local `.env`):

| Variable | Required value / note |
|----------|----------------------|
| `NODE_ENV` | `production` |
| `DECENTRO_BASE_URL` | `https://in.staging.decentro.tech` |
| `DECENTRO_CLIENT_ID` | Existing staging credential (dashboard only) |
| `DECENTRO_CLIENT_SECRET` | Existing staging credential (dashboard only) |
| `DECENTRO_LIVE_CALLS_ENABLED` | `true` |
| `DECENTRO_UISTREAMS_ENABLED` | `true` |
| `DIGILOCKER_UISTREAMS_ID` | `DIGILOCKER_AADHAAR` |
| `DEFAULT_CONSENT` | `true` |
| `DEFAULT_CONSENT_PURPOSE` | ≥21 chars (e.g. `for document retrieval poc only`) |
| `DIGILOCKER_REDIRECT_URL` | `https://pramaanit-demo-digilocker-1.onrender.com/digilocker/callback` |
| `DIGILOCKER_UISTREAMS_REDIRECT_URL` | same as above |
| `DIGILOCKER_UISTREAMS_CALLBACK_URL` | `https://pramaanit-demo-digilocker.onrender.com/api/digilocker/uistreams/callback` (allowlisted — do not change without approval) |
| `POC_API_ACCESS_TOKEN` | Strong secret ≥16 chars; **must match** frontend |
| `DIGILOCKER_UISTREAMS_BUFFER_ORPHAN_CALLBACKS` | `false` |
| `DIGILOCKER_UISTREAMS_CALLBACK_RELAY_ORIGIN` | **unset** |
| `DIGILOCKER_UISTREAMS_CALLBACK_INGRESS_TOKEN` | unset unless allowlist includes ingress path |
| `PORT` | Render-injected |

---

## Frontend environment (Render web service)

| Variable | Required value / note |
|----------|----------------------|
| `DIGILOCKER_API_ORIGIN` | `https://pramaanit-demo-digilocker.onrender.com` |
| `POC_API_ACCESS_TOKEN` | **Identical** to backend |

After any change to these keys: **rebuild/redeploy** the frontend (`DIGILOCKER_API_ORIGIN` is used at build for mock rewrites and at runtime by the DigiLocker proxy). Render sets `RENDER=true`, so a hosted build still fails if that origin is missing or is localhost.

Do **not** set `NEXT_PUBLIC_POC_API_ACCESS_TOKEN` or Decentro secrets on the frontend.

---

## Deployment checklist (manual — no auto-deploy)

1. Commit/push the UIStreams + proxy code this guide depends on (see parent agent report for file list).
2. Backend dashboard: align env with table above; **restart/redeploy** API.
3. Frontend dashboard: set `DIGILOCKER_API_ORIGIN` + matching `POC_API_ACCESS_TOKEN`; **rebuild** FE.
4. Verify (no secrets in responses):
   - `GET https://pramaanit-demo-digilocker.onrender.com/api/digilocker/uistreams/health`
   - Confirm `uistreamsEnabled`, `liveApiCallsEnabled`, callback host = Render API, redirect host = Render FE, `orphanCallbackBuffer.enabled` = false, `callbackRelayOriginHost` = null.
   - `GET https://pramaanit-demo-digilocker-1.onrender.com/api/digilocker/uistreams/health` (proxied).
5. Open `https://pramaanit-demo-digilocker-1.onrender.com/digilocker`.
6. Select **Atomic UIStreams** (default), consent, initiate Aadhaar.
7. Complete Meri Pehchaan + share documents.
8. Confirm browser returns to Render FE `/digilocker/callback`.
9. Confirm status leaves `initiated`, `documentCount` > 0, documents list renders.
10. In Render API logs: `POST /api/digilocker/uistreams/callback` then `uistreams_callback_processed` (never log payloads/PII).

### Known risk (not fixed by env alone)

If Render → Decentro initiate returns HTML `403` / `awselb`, that is a vendor/edge egress issue. Local initiate working does not prove Render egress is allowed. Diagnose separately if initiate fails on Render.

---

## Local development (separate)

Use `apps/api/.env` + `apps/web/.env.local` with localhost redirects and local API origin. Local E2E document listing still requires a public HTTPS webhook that terminates on local `:3010` (tunnel) — out of scope for this Render E2E prep.

---

## Git safety

- Never commit filled `.env` / `.env.local` or dashboard exports.
- Only `*.example` templates are committed (placeholders).
