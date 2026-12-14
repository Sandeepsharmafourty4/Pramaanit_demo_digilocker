# DigiLocker Document Retrieval POC

Standalone **Decentro DigiLocker** document retrieval proof of concept.

This is **not** the Pramaanit production project. Pramaanit DigiLocker today is a cycle success-copy preference + Path B archive stub only; there is no Decentro client in that monorepo.

## Status

- Node.js + TypeScript API on native `node:http` (no Express / Fastify / Hono)
- Next.js 15 App Router + React 19 + TypeScript frontend (plain CSS, no Tailwind)
- DigiLocker services preserved (initiate, callback, access-token, issued list, download)
- Mock retrieval UI + `/api/mock/*` for demo navigation (labelled MOCK data)
- **No live Decentro API calls** (`DECENTRO_LIVE_CALLS_ENABLED=false`; DigiLocker routes return gated `501`)
- Secrets via `apps/api/.env` (gitignored) — never sent to the browser
- No database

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

**Environments**

| Env | API template | Frontend template | Guide |
|-----|--------------|-------------------|-------|
| Local | `apps/api/.env.example` → `apps/api/.env` | `apps/web/.env.local.example` → `apps/web/.env.local` | below |
| Render staging | `apps/api/.env.render.staging.example` (dashboard) | `apps/web/.env.render.staging.example` (dashboard) | [`deploy/RENDER_STAGING.md`](./deploy/RENDER_STAGING.md) |

## Run (local)

```bash
# Terminal 1 — API on port 3010
npm run dev:api

# Terminal 2 — Next.js UI on port 3001 (proxies /api/* to the API)
npm run dev:web

npm run typecheck
npm test
npm run verify:no-express
npm run verify:env-ignore
```

- UI: **http://localhost:3001/**
- DigiLocker SPA callback: **http://localhost:3001/digilocker/callback**
- API catalogue: **http://localhost:3010/api**
- Health: **http://localhost:3010/health** and **http://localhost:3010/api/digilocker/health**

Keep `DECENTRO_LIVE_CALLS_ENABLED=false` until sandbox testing succeeds.
`DIGILOCKER_REDIRECT_URL` should target the Next.js callback (`http://localhost:3001/digilocker/callback`).

**Auth note:** DigiLocker browser calls go through the Next.js server proxy (`apps/web/src/app/api/digilocker/[...path]`), which injects `POC_API_ACCESS_TOKEN` server-side. Do **not** use `NEXT_PUBLIC_POC_API_ACCESS_TOKEN`. Mock routes stay unauthenticated via rewrite.

**Frontend env note:** Changing `DIGILOCKER_API_ORIGIN` requires a web restart locally, and a **rebuild/redeploy** on Render (used in `next.config.ts` rewrites and the DigiLocker proxy).

## Intended API flow

1. `POST /api/digilocker/session` → Decentro initiate session → `authorizationUrl`
2. User completes DigiLocker authorization → Next.js `GET /digilocker/callback` (JSON intake: `GET /api/digilocker/callback`)
3. `POST /api/digilocker/issued-documents` → list issued files
4. `POST /api/digilocker/download` → download selected `file_urn` (Base64 stays server-side)

## Project structure

```text
digilocker-document-poc/
  package.json                 # npm workspaces root
  apps/
    api/                       # native node:http TypeScript API (port 3010)
      .env.example
      src/
        index.ts
        app.ts
        http/                  # router + DigiLocker/mock handlers
        services/              # DigiLocker + mock + Decentro client
    web/                       # Next.js 15 App Router UI (port 3001)
      src/app/
      src/components/
      src/lib/
  tests/                       # node:test suite
  docs/
```

## Screens

1. Welcome / Connect DigiLocker
2. Authorization / Consent
3. Issued Documents
4. Document Preview
5. Download
6. Success / Error

(Plus supporting redirect-pending, callback, and live-gated states.)
