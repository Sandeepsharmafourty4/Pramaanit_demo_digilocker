# DigiLocker Document Retrieval POC

Standalone proof of concept that retrieves documents **from** an applicant’s DigiLocker through **Decentro Atomic UIStreams**. That retrieval is implemented in this repository.

The same POC includes a **local mock** of the Pramaanit student document preview and submission screens. **Submit Document** returns `PENDING_REVIEW` from that mock. That status is not a real Pramaanit submission, and this POC is not production-integrated with Pramaanit.

**FLOW-04** is a separate outbound archive: a university success credential sent toward DigiLocker. It is not this retrieval flow. Do not wire UIStreams to that archive.

## Primary documentation

1. [`docs/POC_HANDOVER.md`](./docs/POC_HANDOVER.md) — setup, Decentro retrieval, student handoff, and limitations.
2. [`docs/FLOW04_DIGILOCKER_INTEGRATION_GUIDE.md`](./docs/FLOW04_DIGILOCKER_INTEGRATION_GUIDE.md) — FLOW-04 outbound archive only.

Supporting (retained):

- [`docs/contracts/DIGILOCKER_POC_DECENTRO_PROVIDER_CONTRACT.md`](./docs/contracts/DIGILOCKER_POC_DECENTRO_PROVIDER_CONTRACT.md) — Classic DigiLocker Decentro field notes referenced by API code.
- [`deploy/RENDER_STAGING.md`](./deploy/RENDER_STAGING.md) — Render staging checklist.

## Status

- Node.js + TypeScript API on native `node:http` (no Express / Fastify / Hono)
- Next.js 15 App Router + React 19 + TypeScript frontend (plain CSS, no Tailwind)
- Retrieval UI: Atomic UIStreams (Aadhaar-focused). Mock skips Decentro.
- Student preview and submit: local mock, started from My Requests.
- Classic DigiLocker API routes remain for tests. They are not offered in the UI.
- Secrets via `apps/api/.env` and `apps/web/.env.local` (gitignored). Never sent to the browser.
- No database. Sessions, sealed PDFs, and mock submissions are in memory.

## Prerequisites

- Node.js 20+
- npm 9+

## Setup

```bash
cd digilocker-document-poc
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.local.example apps/web/.env.local
# Edit local env files — do not commit real secrets
npm install
```

| Env | API template | Frontend template | Guide |
|-----|--------------|-------------------|-------|
| Local | `apps/api/.env.example` → `apps/api/.env` | `apps/web/.env.local.example` → `apps/web/.env.local` | `docs/POC_HANDOVER.md` |
| Render staging | `apps/api/.env.render.staging.example` | `apps/web/.env.render.staging.example` | `deploy/RENDER_STAGING.md` |

## Run (local)

```bash
npm run dev:api   # :3010
npm run dev:web   # :3001
npm run typecheck
npm test
npm run build
```

- UI: **http://localhost:3001/**
- DigiLocker: **http://localhost:3001/digilocker**
- Callback: **http://localhost:3001/digilocker/callback**
- API: **http://localhost:3010/api**

**Auth:** DigiLocker browser calls go through the Next.js server proxy, which injects `POC_API_ACCESS_TOKEN`. Do **not** use `NEXT_PUBLIC_POC_API_ACCESS_TOKEN`.

## Retrieval API (Atomic UIStreams)

1. `POST /api/digilocker/uistreams/session` → Decentro → `data.url` (Meri Pehchaan, including OTP, on Decentro’s page).
2. Browser returns to `/digilocker/callback`. Document bytes arrive on the server `callback_url`.
3. `GET /api/digilocker/uistreams/status` → metadata only.
4. `POST /api/digilocker/uistreams/download` → PDF bytes from memory. This is not the end of the demo.
5. **Use this document** sends those bytes to `POST /api/pramaanit/handoff` and `PUT /api/pramaanit/handoff/bytes`, then opens preview.

## Student document journey (local mock after retrieval)

Procedure: [`docs/POC_HANDOVER.md`](./docs/POC_HANDOVER.md). Start at **http://localhost:3001/student/requests**, open ABC University (`req-abc-pending`), then a requirement.

| Name | Id | Type code | Decentro UIStream |
|------|-----|-----------|-------------------|
| 10th Marksheet | `marksheet-10` | `10TH_MARKSHEET` | `DIGILOCKER_CLASS_X_MARKSHEET` |
| Academic Certificate | `cert` | `ACADEMIC_CERTIFICATE` | Unsupported (no invented stream) |
| Aadhaar | `aadhaar` | `GOVERNMENT_ID` | `DIGILOCKER_AADHAAR` |

**Take Photo**, **Choose from Photos**, and **Browse Files** stage a device file and open preview. **Share from DigiLocker** opens `/digilocker?journey=1`. After **Use this document**, **Submit Document** continues to **Upload Next** or **Back to Request Overview**.

Matching:

- A 10th file is attached to **10th Marksheet**.
- An Aadhaar file selected while 10th Marksheet is open is routed to the **Aadhaar** requirement. It is not accepted as the 10th marksheet.
- A file that matches no pending requirement is not attached.

## Modes

| Mode | What it does | Default |
|------|----------------|---------|
| Mock DigiLocker | Local issued-file list and a labelled sample PDF. No Decentro call. | **Mock** in the DigiLocker UI |
| Decentro UIStreams | Live retrieval. Needs your Decentro client id, secret, and both live flags in `apps/api/.env`. | Off until those flags are set |
| Mock submission | Local upload-session, byte store, and `PENDING_REVIEW`. | On |
| Real Pramaanit API | Optional server-only FLOW-07 client (`PRAMAANIT_DOCUMENT_API_ENABLED`, `PRAMAANIT_API_BASE_URL`, `PRAMAANIT_STUDENT_BEARER`). The student UI does not send this mode. | Off |

## Decentro credentials

Edit the env files from Setup. Do not commit them.

1. Set `DECENTRO_CLIENT_ID` and `DECENTRO_CLIENT_SECRET` in `apps/api/.env` to the values Decentro issued to you.
2. Leave `DECENTRO_LIVE_CALLS_ENABLED` and `DECENTRO_UISTREAMS_ENABLED` false until sandbox checks pass. Both must be true for a live UIStreams call.
3. Set `POC_API_ACCESS_TOKEN` to the same value in `apps/api/.env` and `apps/web/.env.local`.
4. Restart `npm run dev:api` and `npm run dev:web`.

`npm test` forces live Decentro calls off and uses a dummy UIStreams ingress token inside the test process only. It does not edit `.env`.

## Build

`npm run build` compiles the API and the Next.js app. A local build may use `http://127.0.0.1:3010` from `.env.local`.

A hosted production build (Render sets `RENDER=true`, or set `DIGILOCKER_HOSTED_PRODUCTION=true`) still fails if `DIGILOCKER_API_ORIGIN` is missing or points at localhost. The DigiLocker runtime proxy keeps the same production check.
