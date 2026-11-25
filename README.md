# ReachInbox — Full-Stack Email Scheduler

ReachInbox is a full-stack email scheduling and campaign delivery platform built with **Node.js, Express, TypeScript, Prisma, PostgreSQL, Redis, BullMQ, Elasticsearch, React, Vite, and Tailwind CSS**.

It supports Google OAuth2 authentication, multi-recipient campaign scheduling, CSV/TXT recipient list imports, validated file attachments, distributed Redis rate limiting with automatic next-hour deferral, Ethereal SMTP delivery, Slack rate-limit alerts, Elasticsearch-powered search with failure recovery, and an admin-protected Bull Board queue dashboard.

---

## 1. Key Features

- **Google OAuth2 & Redis Sessions:** Secure Google sign-in with CSRF `state` verification (`crypto.timingSafeEqual`), PostgreSQL user persistence, and Redis-backed `express-session` (`httpOnly` cookies).
- **Email Scheduling & Persistence:** Schedule single or bulk campaigns (`POST /api/emails/schedule`) with custom send times (`Send Later` presets or custom date/time), inter-email delays, hourly limits, and `idempotencyKey` duplicate protection.
- **CSV/TXT Recipient Upload & Attachments:** Import recipient lists from `.csv` / `.txt` files in the compose UI, and attach up to `5` validated files (`5 MB` max each; `.pdf`, `.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.txt`, `.csv`, `.doc`, `.docx`, `.xlsx`) via `multipart/form-data`.
- **BullMQ Delayed Jobs & Restart Reconciliation:** Persistent Redis-backed delayed jobs (`jobId = scheduledEmail.id`) with exponential backoff, atomic `SENDING` claim guards to prevent duplicate sends, and startup reconciliation (`reconcilePendingEmails`).
- **Distributed Redis Rate Limiting:** Atomic Redis Lua script (`ACQUIRE_SEND_SLOT_LUA`) enforcing minimum delay between sends, per-sender hourly limits, per-campaign hourly limits, and global hourly limits across concurrent workers. Anchored 1-hour windows defer excess jobs to the next available hourly window (`RATE_LIMITED` + `moveToDelayed`) without dropping jobs.
- **Ethereal SMTP Delivery (Test Service):** Nodemailer SMTP delivery to [Ethereal Email](https://ethereal.email) — a **test/development SMTP service** that captures messages and generates preview URLs without delivering to real external inboxes.
- **Slack OAuth & Deduplicated Alerts:** Connect/disconnect/reconnect a Slack workspace via OAuth2, store tokens encrypted at rest (AES-256-GCM), and send hourly deduplicated rate-limit notifications (`SET ... EX 3600 NX`).
- **Elasticsearch Search & Recovery:** Index scheduled, sent, failed, cancelled, and rate-limited emails (`reachinbox-emails`), search with per-user tenant isolation (`GET /api/emails/search`), and recover missed indexing via Redis (`reachinbox:es:reindex_pending`) and `POST /api/emails/reindex`.
- **Bull Board Admin Monitoring:** Live BullMQ queue inspection mounted at `/api/admin/queues` behind `requireAuth` + `requireAdmin` (`ADMIN_EMAILS`).
- **Responsive Dashboard & Live Sync:** Figma-aligned UI with automatic 4-second visibility-aware polling (pauses when tab is hidden), `Scheduled` / `Sent` tabs, email detail view, scheduled cancellation (`DELETE /api/emails/:id`), and Sent history deletion (`DELETE /api/emails/sent/:id`).

---

## 2. Tech Stack & Architecture

| Layer | Technology |
| --- | --- |
| **Backend API & Worker** | Node.js `>= 20`, Express 4, TypeScript 5, Zod, Multer, Nodemailer, BullMQ |
| **Database & ORM** | PostgreSQL 16, Prisma 6 (`@prisma/client`) |
| **Queue, Sessions & Rate Limiting** | Redis 7 (`ioredis`, `redis`, `connect-redis`) |
| **Search** | Elasticsearch 8.14 (`@elastic/elasticsearch`) |
| **Frontend** | React 18, Vite 5, TypeScript 5, Tailwind CSS 3, React Router 6, Axios |
| **Testing & Quality** | Vitest 2, Supertest 7, React Testing Library 16, ESLint 9, Prettier 3, `jscpd` 4 |
| **Infrastructure** | Docker Compose (`postgres:16-alpine`, `redis:7-alpine`, `elasticsearch:8.14.0`) |

### Architecture Diagram

```mermaid
flowchart TD
    User["User Browser (React + Vite :5173)"] -->|"Google OAuth2 / REST + FormData"| API["Express API (:5000)"]
    API -->|"Session Store"| Redis["Redis 7 (:6379)"]
    API -->|"Users, Campaigns, Emails, Attachments"| PG["PostgreSQL 16 (:5433 / :5432)"]
    API -->|"Enqueue Delayed Jobs"| Queue["BullMQ Queue (reachinbox-email-delivery)"]
    Queue --> Redis
    API -->|"Search / Reindex"| ES["Elasticsearch 8.14 (:9200)"]
    API -->|"Admin UI (/api/admin/queues)"| BullBoard["Bull Board (requireAuth + requireAdmin)"]
    Disk["Persistent Disk (backend/uploads/attachments)"] -->|"Read & Cleanup"| Worker["BullMQ Email Worker"]
    API -->|"Save Validated Files"| Disk
    Worker -->|"Atomic Lua Slot Check"| Redis
    Worker -->|"Update Status & Logs"| PG
    Worker -->|"Send Email + Attachments"| SMTP["Ethereal SMTP (Test Service)"]
    Worker -->|"Deduplicated Rate-Limit Alert"| Slack["Slack Web API (chat.postMessage)"]
    Worker -->|"Index Updates"| ES
```

---

## 3. Repository Structure

```text
reachinbox/
├── backend/
│   ├── prisma/
│   │   ├── migrations/              # Prisma SQL migrations
│   │   ├── schema.prisma            # User, SenderAccount, Campaign, EmailAttachment, ScheduledEmail, EmailLog, SlackIntegration
│   │   └── seed.ts                  # Database seed script
│   ├── src/
│   │   ├── config/                  # env.ts, database.ts, session.ts
│   │   ├── controllers/             # authController, emailController, healthController, searchController, slackController
│   │   ├── middleware/              # authMiddleware, errorHandler, requestLogger, uploadMiddleware
│   │   ├── queues/                  # emailQueue.ts, bullBoard.ts
│   │   ├── routes/                  # index.ts, auth.ts, emails.ts, health.ts, search.ts, slack.ts
│   │   ├── services/                # attachmentService, authService, elasticsearchService, emailDeliveryService, emailService, rateLimiterService, slackService
│   │   ├── types/                   # api.ts, session.d.ts
│   │   ├── utils/                   # AppError.ts
│   │   ├── validators/              # emailValidators.ts
│   │   ├── workers/                 # emailWorker.ts
│   │   ├── app.ts                   # Express app pipeline
│   │   └── server.ts                # HTTP server + BullMQ worker bootstrap & graceful shutdown
│   ├── tests/
│   │   ├── unit/                    # Unit tests
│   │   └── integration/             # Supertest + Docker integration tests
│   └── .env.example
├── frontend/
│   ├── src/
│   │   ├── components/              # ComposeView, EmailDetailView, EmailListItem, Sidebar, ProtectedRoute, Button, ErrorMessage, Loading
│   │   ├── context/                 # AuthContext.tsx, authContextDef.ts
│   │   ├── hooks/                   # useAuth.ts
│   │   ├── layouts/                 # AppLayout.tsx
│   │   ├── pages/                   # LandingPage, LoginPage, DashboardPage
│   │   ├── services/                # apiClient, authService, emailService, slackService
│   │   ├── types/                   # api.ts, auth.ts, email.ts
│   │   ├── utils/                   # emailHelpers.ts
│   │   └── App.tsx
│   ├── tests/                       # Vitest + React Testing Library tests
│   └── package.json
├── docker-compose.yml               # PostgreSQL, Redis, Elasticsearch services
├── .env.example                     # Root monorepo / Docker Compose env template
├── .gitignore
└── package.json                     # npm workspaces & root scripts
```

---

## 4. Prerequisites, Clone & Install

- **Node.js:** `>= 20.0.0` (verified on `v22.18.0`)
- **npm:** `>= 10.0.0` (verified on `10.9.3`)
- **Docker & Docker Compose:** Required for PostgreSQL, Redis, and Elasticsearch

From the parent directory where you want to clone the project, clone the repository, enter the repository root, and install workspace dependencies:

```powershell
git clone https://github.com/aaryan417/Reachinbox
cd Reachinbox
npm install
```

> **Directory Note:** `cd Reachinbox` assumes you are in the parent directory of the cloned repository. If you are already inside the repository root, skip `cd Reachinbox` and run `npm install` directly.

*(Or install each workspace individually from the repository root via `npm install --workspace=backend` and `npm install --workspace=frontend`.)*

---

## 5. Environment Configuration

Run these commands from the **repository root** in Windows PowerShell to create your local `.env` files (never commit `.env` files or real secrets):

```powershell
Copy-Item .env.example .env
Copy-Item backend\.env.example backend\.env
```

### Configuring `.env` and `backend/.env` for a Fresh Clone
1. **Consistent default host ports:** Docker Compose and the `.env.example` templates are pre-aligned out of the box on **Backend `5000`**, **Frontend `5173`** (`strictPort: true`), **PostgreSQL `5433`**, **Redis `6379`**, and **Elasticsearch `9200`**.
2. **Important port conflict note:** Two local copies of ReachInbox cannot run simultaneously using the same host ports (`5000`, `5173`, `5433`, `6379`, `9200`). Stop any other running copy first, or change its ports.
3. **Database alignment:** By default, root `.env.example` and `backend/.env.example` both use `reachinbox_user` / `change_me_in_env` / `reachinbox_db` on port `5433` so Docker Compose and Prisma match out of the box. If you change `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, or `POSTGRES_PORT` in root `.env`, update `DATABASE_URL` in `backend/.env` to match.
4. **Redis & Elasticsearch alignment:** `REDIS_PORT=6379` and `ELASTICSEARCH_PORT=9200` match `REDIS_PORT=6379` and `ELASTICSEARCH_URL=http://localhost:9200` in `backend/.env`.
5. **OAuth, SMTP & Secrets:** Fill in `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `ETHEREAL_USER`, `ETHEREAL_PASSWORD` (and optionally `SLACK_CLIENT_ID`, `SLACK_CLIENT_SECRET`, `TOKEN_ENCRYPTION_KEY`, `SESSION_SECRET`, `ADMIN_EMAILS`).

### Key Environment Variables

- **Root (`.env`):** `POSTGRES_PORT` (`5433`), `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `DATABASE_URL`, `REDIS_PORT` (`6379`), `ELASTICSEARCH_PORT` (`9200`), `ELASTICSEARCH_URL` (`http://localhost:9200`)
- **Backend (`backend/.env`):**
  - App & URLs: `NODE_ENV`, `PORT` (`5000`), `FRONTEND_URL` (`http://localhost:5173`), `BACKEND_URL` (`http://localhost:5000`)
  - Datastores: `DATABASE_URL` (`...:5433/...`), `REDIS_HOST`, `REDIS_PORT` (`6379`), `REDIS_PASSWORD`, `ELASTICSEARCH_URL` (`http://localhost:9200`)
  - Auth & Security: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_CALLBACK_URL`, `SESSION_SECRET`, `TOKEN_ENCRYPTION_KEY`, `ADMIN_EMAILS`
  - SMTP (Test): `ETHEREAL_HOST`, `ETHEREAL_PORT`, `ETHEREAL_USER`, `ETHEREAL_PASSWORD`, `ETHEREAL_FROM_NAME`
  - Slack: `SLACK_CLIENT_ID`, `SLACK_CLIENT_SECRET`, `SLACK_REDIRECT_URI`
  - Worker & Rate Limits: `WORKER_CONCURRENCY`, `WORKER_MAX_ATTEMPTS`, `WORKER_BACKOFF_DELAY_MS`, `MIN_DELAY_BETWEEN_EMAILS_MS`, `MAX_EMAILS_PER_HOUR_PER_SENDER`, `MAX_EMAILS_PER_HOUR_GLOBAL`
- **Frontend (optional):** No `.env` file is required for local development (`VITE_BACKEND_URL` defaults to `http://localhost:5000`).

### OAuth & SMTP Setup Guides

#### Google OAuth2
1. Create an **OAuth 2.0 Client ID (Web application)** in Google Cloud Console.
2. Add Authorized JavaScript origin: `http://localhost:5173` (and `http://localhost:5000`).
3. Add Authorized redirect URI: `http://localhost:5000/api/auth/google/callback`.
4. Set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `GOOGLE_CALLBACK_URL` in `backend/.env`.

#### Ethereal SMTP (Development Test Inbox)
> **Important:** [Ethereal](https://ethereal.email) is a **fake/test SMTP service** for development and QA. Emails sent through Ethereal are captured in your Ethereal web inbox (with a preview URL logged in `EmailLog`) and are **not delivered to real recipient inboxes**.

1. Create a test account at `https://ethereal.email/create`.
2. Set `ETHEREAL_HOST=smtp.ethereal.email`, `ETHEREAL_PORT=587`, `ETHEREAL_USER`, `ETHEREAL_PASSWORD`, and `ETHEREAL_FROM_NAME` in `backend/.env`.

#### Slack OAuth2 & Rate-Limit Notifications
1. Create a Slack App at `https://api.slack.com/apps`.
2. Under **OAuth & Permissions**, add Redirect URL: `http://localhost:5000/api/slack/callback`.
3. Request Bot Token Scopes: `chat:write` and `incoming-webhook`.
4. Set `SLACK_CLIENT_ID`, `SLACK_CLIENT_SECRET`, `SLACK_REDIRECT_URI`, and a 32+ character `TOKEN_ENCRYPTION_KEY` in `backend/.env`.
5. Connect from the dashboard sidebar user dropdown (`Slack Alerts -> Connect Slack`). When sender, campaign, or global hourly rate limits are reached, ReachInbox sends a notification to the selected Slack channel (deduplicated once per hour per limit scope via Redis).

---

## 6. Start Docker Compose Services

From the **repository root**, start PostgreSQL, Redis, and Elasticsearch in the background using a unique Compose project name (`-p reachinbox-fresh-test`) for isolated fresh-clone testing:

```powershell
docker compose -p reachinbox-fresh-test up -d
docker compose -p reachinbox-fresh-test ps
```

Check logs if any container is still starting:

```powershell
docker compose -p reachinbox-fresh-test logs -f
```

> **Project Isolation Note:** Passing `-p reachinbox-fresh-test` creates separate project-scoped containers, networks, and volumes without touching existing project resources on your machine.

> **Port Note:** `docker-compose.yml` defaults PostgreSQL to port `5433` (`POSTGRES_PORT`), Redis to `6379`, and Elasticsearch to `9200` (`ELASTICSEARCH_PORT`). Make sure `DATABASE_URL`, `REDIS_PORT`, and `ELASTICSEARCH_URL` in `backend/.env` match these ports, and note that two local copies cannot simultaneously bind the same host ports.

> **Security Note:** `docker-compose.yml` sets `xpack.security.enabled=false` on Elasticsearch **for local development only**. Always enable TLS and authentication in production.

---

## 7. Database Migrations & Seed

From the **repository root**, enter `backend/`, apply the committed Prisma migrations, and generate the Prisma client:

```powershell
cd backend
npx prisma migrate deploy
npx prisma generate
```

Optionally run the idempotent development seed script:

```powershell
npm run db:seed
```

Return to the repository root when finished (`cd ..`).

- **`npx prisma migrate deploy`:** Applies already-committed SQL migrations from `backend/prisma/migrations/` without creating new migration files. Use this on a fresh clone, CI, or production.
- **`npx prisma migrate dev`:** Creates and applies new migration files during local development when you modify `backend/prisma/schema.prisma`.

---

## 8. Running Locally

Start the backend (API + BullMQ worker) and frontend (Vite dev server) in separate PowerShell terminals from the **repository root**:

**Terminal 1 — Backend (`http://localhost:5000`):**
```powershell
cd backend
npm run dev
```

**Terminal 2 — Frontend (`http://localhost:5173`):**
```powershell
cd frontend
npm run dev
```

Vite proxies `/api/*` requests to `http://localhost:5000` during development.

---

## 9. Testing, Lint, Typecheck, Build & Code Similarity

Ensure Docker containers (`postgres`, `redis`, `elasticsearch`) are running before running backend integration tests.

### Backend (`backend/`)
```powershell
cd backend
npm run lint
npm run typecheck
npm test
npm run build
npm run similarity
```

### Frontend (`frontend/`)
```powershell
cd frontend
npm run lint
npm run typecheck
npm test
npm run build
npm run similarity
```

---

## 10. API Overview

### Health
- `GET /api/health` — Basic API liveness check
- `GET /api/health/ready` — Readiness check for PostgreSQL, Redis, and Elasticsearch

### Authentication (`/api/auth`)
- `GET /api/auth/google` — Redirects to Google OAuth consent screen with CSRF `state`
- `GET /api/auth/google/callback` — Exchanges code, upserts `User`, sets Redis session cookie, redirects to `/dashboard`
- `GET /api/auth/me` — Returns authenticated user profile (`401` if unauthenticated)
- `POST /api/auth/logout` — Destroys Redis session and clears session cookie

### Emails & Search (`/api/emails`) *(all require authentication)*
- `POST /api/emails/schedule` — Schedule emails (`application/json` or `multipart/form-data` with up to 5 `attachments`)
- `GET /api/emails/scheduled` — List `PENDING`, `QUEUED`, `SENDING`, `RATE_LIMITED` emails (paginated)
- `GET /api/emails/sent` — List `SENT`, `FAILED` emails (paginated)
- `GET /api/emails/search` — Elasticsearch full-text search with `q`, `status`, `campaignId`, `page`, `limit`
- `POST /api/emails/reindex` — Reindex pending or user emails into Elasticsearch
- `GET /api/emails/:id` — Fetch email details, delivery logs, and campaign attachment metadata
- `DELETE /api/emails/:id` — Cancel a `PENDING` / `QUEUED` / `RATE_LIMITED` email and remove its BullMQ job
- `DELETE /api/emails/sent/:id` — Delete a `SENT` / `FAILED` email record from ReachInbox history (and clean up unreferenced attachment files)

### Slack (`/api/slack`)
- `GET /api/slack/connect` — Initiate Slack OAuth2 flow (`requireAuth`)
- `GET /api/slack/callback` — Handle Slack OAuth2 callback and encrypt/store bot token
- `GET /api/slack/status` — Return connection status, workspace name, and channel name (`requireAuth`, never exposes token)
- `POST /api/slack/disconnect` — Remove stored Slack integration (`requireAuth`)
- `POST /api/slack/reconnect` — Disconnect and return OAuth reconnect URL (`requireAuth`)

### Admin Queue Dashboard (`/api/admin/queues`)
- `GET /api/admin/queues` — Bull Board UI protected by `requireAuth` + `requireAdmin` (`ADMIN_EMAILS`)

---

## 11. Security Considerations, Architecture Decisions & Known Limitations

- **Token & Session Security:** Slack bot tokens are encrypted at rest with AES-256-GCM (`TOKEN_ENCRYPTION_KEY`); OAuth states are compared with `crypto.timingSafeEqual`; sessions use Redis-backed `httpOnly` cookies (`sameSite=lax`).
- **Upload & HTML Safety:** Attachments are validated by MIME type and extension, stored with UUID filenames outside user-controlled paths, and never expose `storagePath` over APIs. Email HTML previews are sanitized client-side before rendering.
- **Anchored 1-Hour Rate-Limit Windows:** `RedisRateLimiter` anchors each 1-hour window to the first send in that active window (`count` + `resetAt` in Redis hashes), preventing artificial ~10-minute resets across UTC `:00` boundaries.
- **SMTP Delivery Semantics:** SMTP does not support distributed two-phase commit; if SMTP accepts a message and the subsequent DB write fails, `emailWorker` records an explicit ambiguity error rather than claiming exactly-once delivery.
- **UI-Only Features / Known Limitations:**
  - The `/login` email/password inputs match the Figma layout visually, but authentication is Google OAuth2-only; submitting the email/password form displays an informational notice instead of authenticating.
  - Star toggles in the email list/detail view persist locally in browser `localStorage` (UI-only, not stored in PostgreSQL).
  - Deleting a Sent email removes the record in ReachInbox only; it does not recall delivered messages from a recipient's inbox.
  - `backend/uploads/attachments/` stores attachment files on local disk for single-node/shared-volume deployments; multi-host cloud deployments would require shared object storage (e.g., S3/GCS).
